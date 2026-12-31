import {snapshot,decide,validKey} from "./services/admission.js";
import {roomCluster} from "./services/roomCluster.js";
import {activePeer, admit, moderate, patchSeat, releaseSeat} from "./services/roomPresence.js";
import {authorizeMedia, closeMedia, evict} from "./services/mediaAdmin.js";
import {cursor, messagePage} from "./services/history.js";
import { clerkClient, verifyToken } from "@clerk/express";
import { sql } from "./config/db.js";
import { upsertUser } from "./services/userSync.js";
import { AccessToken } from "livekit-server-sdk";

import {limits, meetingIdPattern} from "./services/meetingPolicy.js";
import {participationRoom} from "./services/participationRoom.js";
import {summaries} from "./services/intelligence/context.js";
import {consents} from "./services/privacy/policy.js";
import {closeMeeting} from "./services/privacy/retention.js";
import {forget} from "./services/intelligence/worker.js";
import {beginCheck, finishCheck, skipCheck} from "./services/deviceCheck.js";
const messageReactions = new Set(["👍","❤️","😂","👏","🎉","😮","🔥","🙌"]);
const meetingReactions = new Set(["👋",...messageReactions]);

const getClerkUser = async (userId) => {
    const existingUsers = await sql`SELECT id, name, image, deleted_at FROM users WHERE id = ${userId}`;
    if (existingUsers[0]?.deleted_at) throw new Error("Account unavailable");
    if (existingUsers.length > 0) return existingUsers[0];

    // A webhook can arrive after a participant's first meeting request.
    const clerkUser = await clerkClient.users.getUser(userId);
    await upsertUser({
        id: clerkUser.id,
        name: [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") || clerkUser.username || "User",
        email: clerkUser.primaryEmailAddress?.emailAddress,
        image: clerkUser.imageUrl,
    });
    return { id: clerkUser.id, image: clerkUser.imageUrl, name: [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") || clerkUser.username || "User" };
};

export function setupSocketIO(io, { allowedOrigins = [] } = {}) {
    const rooms = new Map();
    const cluster = roomCluster(io,rooms);
    const {broadcast} = cluster;
    const participation = participationRoom(broadcast);
    const settle = async options => rooms.size ? participation.settle([...rooms.keys()],options) : undefined;
    cluster.every(1000,()=>settle());
    cluster.every(30000,async ()=>{if (rooms.size) await participation.tick([...rooms.keys()])});
    // Order async mutations per room. Never retain an idle room's queue.
    const pending = new Map();
    function enqueue(id, task) {
        const next = (pending.get(id) || Promise.resolve()).then(task)
            .catch(error => console.error("Room operation failed", error.code))
            .finally(() => {
                if (pending.get(id) === next) pending.delete(id);
            });
        pending.set(id, next);
    }

    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token;
            if (typeof token !== "string" || !process.env.CLERK_SECRET_KEY) {
                return next(new Error("Authentication required"));
            }

            const options = { secretKey: process.env.CLERK_SECRET_KEY };
            if (allowedOrigins.length > 0) options.authorizedParties = allowedOrigins;
            const claims = await verifyToken(token, options);
            if (typeof claims.sub !== "string" || !claims.sub) {
                return next(new Error("Authentication required"));
            }

            socket.data.userId = claims.sub;
            socket.data.expiresAt = claims.exp * 1000;
            return next();
        } catch {
            return next(new Error("Authentication failed"));
        }
    });

    io.on("connection", (socket) => {
        let currentRoomId = null;
        let currentUser = null;

        let refreshTimer, expiryTimer;
        function expire() {
            socket.emit("meeting-ended", {message:"Session expired. Sign in again."});
            socket.disconnect(true);
        }
        function scheduleRefresh(expiresAt) {
            clearTimeout(expiryTimer);
            clearTimeout(refreshTimer);
            const remaining = expiresAt - Date.now();
            if (!Number.isFinite(remaining) || remaining <= 0) return expire();
            expiryTimer = setTimeout(expire, remaining);
            refreshTimer = setTimeout(() => {
                socket.timeout(Math.min(remaining, 15000)).emit("refresh-session", async (error, token) => {
                    if (error || !socket.connected || !token) return;
                    try {
                        const options = {secretKey:process.env.CLERK_SECRET_KEY};
                        if (allowedOrigins.length) options.authorizedParties = allowedOrigins;
                        const claims = await verifyToken(token, options);
                        if (!socket.connected) return;
                        if (claims.sub !== socket.data.userId) return expire();
                        if (claims.exp * 1000 > expiresAt) scheduleRefresh(claims.exp * 1000);
                    } catch {
                        // The existing expiry deadline remains authoritative.
                    }
                });
            }, Math.max(0, remaining - 15000));
        }
        socket.once("disconnect", () => {
            clearTimeout(refreshTimer);
            clearTimeout(expiryTimer);
        });
        scheduleRefresh(socket.data.expiresAt);

        let joining = null;
        function ordered(event, handler) {
            socket.on(event, (payload, callback) => {
                const reply = typeof callback === "function" ? callback : () => {};
                const roomId = payload?.roomId;
                if (event === "join-room") {
                    if (joining || currentRoomId) return;
                    if (typeof roomId !== "string" || !meetingIdPattern.test(roomId)) {
                        socket.emit("meeting-ended", { message: "Invalid meeting ID." });
                        return;
                    }
                    joining = roomId;
                } else if (!currentRoomId || currentRoomId !== roomId) return reply(false);
                enqueue(roomId, async () => {
                    try {
                        if (!socket.connected) return;
                        if (event !== "join-room") {
                            const seat = await activePeer(roomId,socket.id);
                            if (!seat) return reply(false);
                            Object.assign(currentUser,seat);
                        }
                        reply((await handler(payload)) ?? false);
                    } catch (error) {
                        reply(false);
                        socket.emit("meeting-action-error", {message:"Meeting action failed."});
                        throw error;
                    } finally {
                        if (event === "join-room") joining = null;
                    }
                });
            });
        }
        socket.use(([, payload], next) => {
            if (payload && typeof payload === "object" && !Array.isArray(payload)) next();
        });
        const isJoined = () => Boolean(
            currentRoomId && currentUser && rooms.get(currentRoomId)?.has(socket.id),
        );
        let meetingDbId;
        ordered("media-ready", async ({roomId}) => {
            if (!isJoined()) return false;
            return authorizeMedia(roomId,socket.id);
        });
        ordered("load-older", async ({before}) => {
            if (!isJoined() || !before) return false;
            const page = await messagePage(meetingDbId,cursor(before),true);
            socket.emit("older-messages",page.messages,page.nextBefore);
            return true;
        });

        ordered("admission-list",async ({roomId})=>currentUser.isHost && snapshot(roomId));
 ordered("admission-update",async data=>{
 if(!currentUser.isHost)return false;
 const info=await snapshot(data.roomId);
 if(!info)return false;
 const result=await decide(data.roomId,currentUser.userId,data,info.capacity);
 if(result?.policy)await broadcast(data.roomId,"access-policy",result.policy);
 return result;
 });
 ordered("retry-history",async ()=>{
 const page=await messagePage(meetingDbId,null,true);
 socket.emit("chat-history",page.messages,page.nextBefore);return true;
 });
 ordered("join-room", async ({ roomId,attempt, resuming = false, audioEnabled = true, videoEnabled = true } = {}) => {
            try {
                const resumeOnly = resuming === true;
                const credential = validKey(attempt) ? attempt : "";
                const meetings = await sql`SELECT m.id, m.host_id, m.access_policy, m.status, u.plan,
                    (${resumeOnly}::boolean AND EXISTS (
                        SELECT 1 FROM meeting_seats WHERE room=m.meeting_id AND user_id=${socket.data.userId}
                        AND resume_key=${credential} AND expires_at>clock_timestamp()
                        AND NOT (peer ? 'removed')
                    )) AS pending_release FROM meetings m
                    JOIN users u ON u.id = m.host_id WHERE m.meeting_id = ${roomId}`;
                if (meetings.length === 0) {
                    socket.emit("meeting-ended", { message: "Meeting not found." });
                    return;
                }
                const meeting = meetings[0];
                if (meeting.status === "ended") {
                    socket.emit("meeting-ended", { message: "This meeting has already ended." });
                    return;
                }
                const [attendance] = await sql`SELECT id, removed_at, joined_at FROM meeting_participants
                    WHERE meeting_id = ${meeting.id} AND user_id = ${socket.data.userId}
                    ORDER BY removed_at NULLS LAST, id LIMIT 1`;
                if (attendance?.removed_at) {
                    socket.emit("meeting-ended", { message: "The meeting host removed you from this meeting." });
                    return;
                }

                // Return before retrying so the old disconnect can run in this
                // room's queue. Never evict a live seat on a new tab's claim.
                const isHost = meeting.host_id === socket.data.userId;
                if (meeting.pending_release && (isHost || !meeting.access_policy.locked) && meeting.access_policy.rejoin !== false) {
                    socket.emit("resume-pending");
                    return;
                }
                const authenticatedUser = await getClerkUser(socket.data.userId);
                const roomParticipants = rooms.get(roomId) || new Map();
                const hostPlan = meeting.plan || "free";
                const {maxParticipants} = limits(hostPlan);

                if (!process.env.LIVEKIT_URL || !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) {
                    socket.emit("meeting-ended", {
                        message: "Meeting media is unavailable.",
                    });
                    return;
                }

                if (!socket.connected) return;
                const key=crypto.randomUUID();
                // A choice made earlier in this meeting still stands after a reconnect.
                const {listening} = await consents(meeting.id,socket.data.userId);
 const admission = await admit(cluster.owner,roomId,{
                    hostId: meeting.host_id,
                    image: authenticatedUser.image,
                    socketId: socket.id,
                    userId: socket.data.userId,
                    userName: authenticatedUser.name || "User",
                    isHost,
                    audioEnabled: !resumeOnly && audioEnabled === true,
                    videoEnabled: !resumeOnly && videoEnabled === true,
                    audioLocked: false,
                    videoLocked: false,
                    ...(listening !== undefined && {listen:listening}),
                },maxParticipants,credential,key,resumeOnly);
                if (!admission.peer) {
                    socket.emit("meeting-ended",{message:"Meeting capacity reached or admission closed."});
                    return;
                }
                currentUser = admission.peer;
 socket.emit("resume-key",key);
 socket.emit("access-policy",meeting.access_policy);

                if (socket.connected) socket.join(roomId);
                roomParticipants.set(socket.id, currentUser);
                rooms.set(roomId, roomParticipants);
                currentRoomId = roomId;

                if (!socket.connected) return;
                socket.emit("all-users", admission.others);
                if (currentUser.audioLocked) socket.emit("moderation-applied",{action:"mute-audio"});
                if (currentUser.videoLocked) socket.emit("moderation-applied",{action:"disable-video"});
                await broadcast(roomId,"user-joined",currentUser,socket.id);
                meetingDbId = meeting.id;

                const liveKitToken = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
                    identity: `${socket.data.userId}:${socket.id}`,
                    name: currentUser.userName,
                    metadata: JSON.stringify({ userId: currentUser.userId, socketId: socket.id }),
                    ttl: "2m",
                });
                liveKitToken.addGrant({
                    roomJoin: true,
                    room: roomId,
                    canPublish: false,
                    canSubscribe: false,
                    canPublishData: false,
                });
                socket.emit("livekit-token", { url: process.env.LIVEKIT_URL, token: await liveKitToken.toJwt() });
                // Someone who arrives late is offered the catch-up the host approved.
                const catchup = currentUser.isHost || Date.now()-new Date(attendance?.joined_at ?? Date.now()) > 60000 ? null
                    : (await summaries(meetingDbId,currentUser.userId)).at(-1);
                if (catchup) socket.emit("catchup-ready",catchup);
                // History failures should not tear down a valid media session.
                try {
                    const page = await messagePage(meetingDbId,null,true);
                    if (isJoined()) socket.emit("chat-history",page.messages,page.nextBefore);
                } catch {
                    socket.emit("meeting-action-error",{message:"Could not load chat history."});
                }
            } catch (error) {
                console.error("Error joining room in socket", error.code);
                socket.emit("meeting-ended", { message: "Failed to join room." });
                socket.disconnect(true);
            }
        });

        for (const kind of ["audio","video"]) {
            ordered("toggle-"+kind, async payload => {
                const field = kind+"Enabled";
                const lock = kind+"Locked";
                if (!isJoined() || typeof payload[field] !== "boolean") return;
                const peer = await patchSeat(currentRoomId,socket.id,{[field]:payload[field]});
                if (!peer) {
                    socket.emit("moderation-applied",{action:kind==="audio" ? "mute-audio":"disable-video"});
                    return;
                }
                Object.assign(currentUser,peer);
                await broadcast(currentRoomId,"user-toggled-"+kind,{
                    socketId:socket.id,[field]:peer[field],[lock]:peer[lock],
                },socket.id);
            });
        }

async function hands(room,rows){
 for(const {peer} of rows) await broadcast(room,"hand-raised",{...peer,raised:peer.raisedHand});
 return true;
 }
 ordered("raise-hand",async ({roomId,raised})=>{
 if(typeof raised!=="boolean")return false;
 return hands(roomId,await sql`UPDATE meeting_seats SET peer=peer || jsonb_build_object('raisedHand',${raised}::boolean,'handOrder',CASE WHEN ${raised}::boolean THEN nextval('hand_order') END)
 WHERE room=${roomId} AND socket_id=${socket.id} AND coalesce((peer->>'raisedHand')::boolean,false)<>${raised} RETURNING peer`);
 });
 ordered("lower-hands",async ({roomId,orders})=>{
 if(!currentUser.isHost||!Array.isArray(orders)||orders.length>100||!orders.every(Number.isSafeInteger))return false;
 return hands(roomId,await sql`UPDATE meeting_seats SET peer=peer || '{"raisedHand":false,"handOrder":null}'::jsonb
 WHERE room=${roomId} AND (peer->>'handOrder')::bigint=ANY(${orders}::bigint[]) RETURNING peer`);
 });
         ordered("moderate-participant",async ({roomId,targetSocketId,action})=>{
            if (!isJoined() || !currentUser.isHost) {
                socket.emit("meeting-action-error",{message:"Only the meeting host can moderate participants."});
                return;
            }
            if (typeof targetSocketId !== "string" ||
                !["mute-audio","disable-video","allow-audio","allow-video","remove-participant"].includes(action)) return;
            const target = await activePeer(roomId,targetSocketId);
            if (!target || target.isHost) return;
            const peers = await moderate(roomId,target.userId,action);
            const results = await Promise.allSettled(peers.map(async peer=>{
                await broadcast(roomId,"moderation",{peer,action});
                if (peer.removed) return evict(roomId,peer);
                const kind = action.endsWith("audio") ? "audio":"video";
                const field = kind+"Enabled", lock = kind+"Locked";
                await broadcast(roomId,"user-toggled-"+kind,{
                    socketId:peer.socketId,[field]:peer[field],[lock]:peer[lock],
                });
                if (!await authorizeMedia(roomId,peer.socketId)) throw new Error("Media unavailable");
            }));
            if (results.some(r=>r.status==="rejected")) {
                socket.emit("meeting-action-error",{message:"Media service could not confirm moderation."});
                return false;
            }
            return true;
        });

        participation.register(ordered,{
            socket,
            me:()=>currentUser,
            meeting:()=>({id:meetingDbId,room:currentRoomId,hostId:currentUser.hostId}),
            async checkDevice(user,{id,action,credential,enroll,origin},done) {
                // Same-origin handshakes carry no Origin header. The browser signs its real
                // origin into the credential, so this only has to be one we already allow.
                const site = typeof origin === "string" && (!allowedOrigins.length || allowedOrigins.includes(origin)) &&
                    URL.canParse(origin) ? origin : null;
                if (action === "begin") return beginCheck(id,user,site,enroll);
                const ok = action === "finish" ? await finishCheck(id,user.userId,site,credential)
                    : await skipCheck(id,user.userId,{decline:"declined",unavailable:"unavailable"}[action]);
                return ok && done(id);
            },
        });

        ordered("send-reaction", async ({ roomId, emoji } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || !meetingReactions.has(emoji)) return;
            const now = Date.now();
            if (now - (socket.data.lastReactionAt || 0) < 750) return;
            socket.data.lastReactionAt = now;
            await broadcast(currentRoomId,"meeting-reaction", {
                socketId: socket.id,
                userName: currentUser.userName,
                emoji,
                createdAt: now,
            });
        return true;
});

        ordered("send-message", async ({ roomId, message } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || typeof message?.text !== "string") return;
            const text = message.text.trim();
            if (!text || text.length > 4000) return;

            try {
                const key = typeof message.id === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(message.id) ? message.id : null;
                const [storedMessage] = await sql`
                    INSERT INTO meeting_messages (meeting_id, sender_id, sender_name, text, timestamp, client_id)
                    SELECT id, ${socket.data.userId}, ${currentUser.userName}, ${text}, NOW(), ${key}
                    FROM meetings
                    WHERE meeting_id = ${currentRoomId} AND status = 'active'
                    ON CONFLICT (meeting_id, sender_id, client_id) DO NOTHING
                    RETURNING id, timestamp
                `;
                if (!storedMessage) {
                    const [duplicate] = await sql`SELECT mm.text FROM meeting_messages mm
                        JOIN meetings m ON m.id = mm.meeting_id
                        WHERE m.meeting_id = ${roomId} AND mm.sender_id = ${socket.data.userId}
                        AND mm.client_id = ${key}`;
                    return duplicate?.text === text;
                }

                await broadcast(currentRoomId,"receive-message", {
                    id: storedMessage.id,
                    text,
                    senderName: currentUser.userName,
                    senderId: socket.data.userId,
                    timestamp: storedMessage.timestamp,
                    time: new Date(storedMessage.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                    senderSocketId: socket.id,
                    reactions: [],
                });
                await participation.chat({id:meetingDbId,room:currentRoomId,hostId:currentUser.hostId},currentUser,text,storedMessage)
                    .catch(error=>console.error("Could not match message",error.code));
                return true;
            } catch (error) {
                console.error("Error saving chat message", error.code);
                socket.emit("meeting-action-error", { message: "Message could not be sent." });
            }
        });

        ordered("toggle-message-reaction", async ({ roomId, messageId, emoji } = {}) => {
            if (!isJoined() || roomId !== currentRoomId || !messageReactions.has(emoji)) return;
            const now = Date.now();
            if (now - (socket.data.lastMessageReactionAt || 0) < 200) return;
            socket.data.lastMessageReactionAt = now;
            const parsedMessageId = Number(messageId);
            if (!Number.isSafeInteger(parsedMessageId) || parsedMessageId < 1) return;

            try {
                const matching = await sql`
                    SELECT mm.id
                    FROM meeting_messages mm
                    JOIN meetings m ON m.id = mm.meeting_id
                    WHERE mm.id = ${parsedMessageId}
                        AND m.meeting_id = ${currentRoomId}
                        AND m.status = 'active'
                `;
                if (matching.length === 0) return;

                const inserted = await sql`
                    INSERT INTO meeting_message_reactions (message_id, user_id, emoji)
                    VALUES (${parsedMessageId}, ${socket.data.userId}, ${emoji})
                    ON CONFLICT (message_id, user_id, emoji) DO NOTHING
                    RETURNING id`;
                if (inserted.length === 0) {
                    await sql`
                        DELETE FROM meeting_message_reactions
                        WHERE message_id = ${parsedMessageId}
                            AND user_id = ${socket.data.userId}
                            AND emoji = ${emoji}
                    `;
                }

                const reactions = await sql`
                    SELECT emoji, COUNT(*)::int AS count, ARRAY_AGG(user_id) AS user_ids
                    FROM meeting_message_reactions
                    WHERE message_id = ${parsedMessageId}
                    GROUP BY emoji
                `;
                await broadcast(currentRoomId,"message-reactions-updated", {
                    messageId: String(parsedMessageId),
                    reactions: reactions.map((reaction) => ({
                        emoji: reaction.emoji,
                        count: Number(reaction.count),
                        userIds: reaction.user_ids,
                    })),
                });
            return true;
 } catch (error) {
                console.error("Error updating message reaction", error.code);
                socket.emit("meeting-action-error", { message: "Reaction could not be saved." });
            }
        });

        ordered("end-meeting", async ({ roomId } = {}) => {
            if (!isJoined() || roomId !== currentRoomId) return;

            try {
                const endedMeetings = await sql`WITH ended AS (
                    UPDATE meetings
                    SET status = 'ended', ended_at = NOW()
                    WHERE meeting_id = ${currentRoomId}
                        AND host_id = ${socket.data.userId}
                        AND status = 'active'
                    RETURNING id, ended_at
                ), closed AS (
                    UPDATE meeting_participants p SET left_at = ended.ended_at FROM ended
                    WHERE p.meeting_id = ended.id AND p.left_at IS NULL
                ) SELECT id FROM ended`;
                if (endedMeetings.length === 0) {
                    socket.emit("meeting-action-error", { message: "Only the meeting host can end this meeting." });
                    return;
                }

                forget(meetingDbId);
                await closeMeeting(meetingDbId).catch(error=>console.error("Could not close participation",error.code));
                await Promise.all([
                    closeMedia(roomId),
                    broadcast(roomId,"meeting-ended",{message:"The meeting has been ended by the host."}),
                ]);
            } catch (error) {
                console.error("Error ending meeting", error.code);
                socket.emit("meeting-action-error", { message: "The meeting could not be ended." });
            }
        });

        socket.on("disconnect", reason => {
            const id = currentRoomId || joining;
            if (id) enqueue(id, ()=>leave(["transport close","transport error","ping timeout"].includes(reason)));
        });

        async function leave(reconnect) {
            if (!currentRoomId || !rooms.has(currentRoomId)) return;
            const roomId = currentRoomId;
            const roomParticipants = rooms.get(roomId);
            if (!roomParticipants.has(socket.id)) {
                if (roomParticipants.size === 0) rooms.delete(roomId);
                return;
            }
            roomParticipants.delete(socket.id);
            if (!roomParticipants.size) rooms.delete(roomId);
            const peer = await releaseSeat(roomId,socket.id,currentUser.userId,false,reconnect);
            if (!peer) return;
            await broadcast(roomId,"user-left",{socketId:socket.id,user:peer});
            if (!peer.removed) await evict(roomId,peer);
        }
    });
    return {
        recover:cluster.recover,
        settle,
        participation,
        async drain() {
            await cluster.stop();
            while (pending.size) await Promise.all(pending.values());
        },
        async accountDeleted(userId) {
            const affected = await sql`SELECT DISTINCT s.room,m.host_id FROM meeting_seats s
                JOIN meetings m ON m.meeting_id=s.room WHERE m.host_id=${userId} OR s.user_id=${userId}`;
            for (const row of affected) {
                await broadcast(row.room,"account-deleted",{userId});
                if (row.host_id===userId) await closeMedia(row.room);
            }
        },
    };
}
