import {randomUUID} from "node:crypto";
import {sql} from "../config/db.js";
import {releaseSeat} from "./roomPresence.js";
import {evict} from "./mediaAdmin.js";
import {forgetOld} from "./privacy/retention.js";

// A short-lived inbox per server keeps Socket.IO fan-out independent of
// sticky sessions. One copy per remote owner, never one copy per recipient.
export function roomCluster(io, rooms) {
    const owner = randomUUID();
    function deliver(room,event,data,exclude) {
        if (event === "moderation") {
            const local = rooms.get(room)?.get(data.peer.socketId);
            if (!local) return;
            Object.assign(local,data.peer);
            const target = io.sockets.sockets.get(local.socketId);
            if (local.removed) {
                target?.emit("participant-removed",{message:"The host removed you from this meeting."});
                target?.disconnect(true);
            } else {
                target?.emit("moderation-applied",{action:data.action});
            }
            return;
        }
        if (event === "private") {
            // Requests, corrections and reminders reach only the people named here.
            for (const peer of rooms.get(room)?.values() || []) {
                if (data.to.includes(peer.userId)) io.to(peer.socketId).emit(data.event,data.data);
            }
            return;
        }
        if (event === "account-deleted") {
            for (const peer of rooms.get(room)?.values() || []) {
                if (peer.hostId !== data.userId && peer.userId !== data.userId) continue;
                const target = io.sockets.sockets.get(peer.socketId);
                target?.emit("meeting-ended",{message:"Account unavailable."});
                target?.disconnect(true);
            }
            return;
        }
        const channel = io.to(room);
        (exclude ? channel.except(exclude) : channel).emit(event,data);
        if (event === "meeting-ended") io.in(room).disconnectSockets(true);
    }

    async function broadcast(room,event,data,exclude) {
        await sql`INSERT INTO meeting_signals(owner,room,event,payload)
            SELECT DISTINCT owner,room,${event}::text,${JSON.stringify(data)}::jsonb
            FROM meeting_seats WHERE room=${room} AND owner<>${owner} AND expires_at>clock_timestamp()`;
        deliver(room,event,data,exclude);
    }

    async function poll() {
        if (!rooms.size) return;
        const rows = await sql`DELETE FROM meeting_signals WHERE id IN
            (SELECT id FROM meeting_signals WHERE owner=${owner} ORDER BY id LIMIT 500)
            RETURNING id,room,event,payload`;
        for (const row of rows.sort((a,b)=>a.id-b.id)) {
            deliver(row.room,row.event,row.payload);
        }
    }

    async function recover() {
        const ids = [...rooms.values()].flatMap(peers=>Array.from(peers.keys()));
        if (ids.length) {
            const renewed = await sql`UPDATE meeting_seats s SET expires_at=clock_timestamp()+interval '45 seconds'
                FROM meetings m,users u WHERE s.owner=${owner} AND s.socket_id=ANY(${ids}::text[])
                AND m.meeting_id=s.room AND m.status='active' AND u.id=s.user_id AND u.deleted_at IS NULL
                AND s.expires_at>clock_timestamp() AND NOT (s.peer ? 'removed') RETURNING s.socket_id`;
            const live = new Set(renewed.map(row=>row.socket_id));
            for (const id of ids) {
                if (live.has(id)) continue;
                const socket = io.sockets.sockets.get(id);
                socket?.emit("meeting-ended",{message:"Your meeting connection expired."});
                socket?.disconnect(true);
            }
        }
        const expired = await sql`SELECT room,socket_id,user_id FROM meeting_seats
            WHERE expires_at<=clock_timestamp() ORDER BY expires_at LIMIT 200`;
        for (const seat of expired) {
            const peer = await releaseSeat(seat.room,seat.socket_id,seat.user_id,true);
            if (!peer) continue;
            await broadcast(seat.room,"user-left",{socketId:peer.socketId,user:peer});
            await evict(seat.room,peer).catch(report);
        }
        await sql`DELETE FROM meeting_requests WHERE expires_at<now()-interval '1 minute' OR EXISTS(SELECT 1 FROM meetings WHERE meeting_id=room AND status<>'active')`;
        await sql`DELETE FROM meeting_signals WHERE created_at < NOW()-interval '2 minutes'`;
        await forgetOld();
    }

    function report(error) {
        console.error("Room coordination failed",error.code);
    }
    function repeat(task,interval) {
        let running;
        const timer = setInterval(()=>{
            if (!running) running = task().catch(report).finally(()=>{running=null});
        },interval);
        timer.unref();
        return () => {clearInterval(timer); return running};
    }
    const stops = [repeat(poll,300),repeat(recover,15000)];
    return {owner,broadcast,recover,
        every:(interval,task)=>{stops.push(repeat(task,interval))},
        stop:()=>Promise.all(stops.map(stop=>stop()))};
}
