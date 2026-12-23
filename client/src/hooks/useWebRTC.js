import { createElement, useCallback, useEffect, useRef, useState } from "react";
import { subscribeRoster } from "./roomRoster";
import { socket } from "../config/socket";
import toast from "react-hot-toast";

function stopRoom(room) {
    for (const publication of room.localParticipant.trackPublications.values()) {
        publication.track?.stop();
    }
    room.disconnect(true).catch(() => toast.error("Could not disconnect media cleanly."));
}

function setDevice(room, kind, enabled) {
    return kind === "audio" ? room.localParticipant.setMicrophoneEnabled(enabled)
        : room.localParticipant.setCameraEnabled(enabled);
}

export const useWebRTC = (roomId, user, onMeetingEnded, enabled = true, getToken) => {
    const [localVideoTrack, setLocalVideoTrack] = useState(null);
    const [localAudioTrack, setLocalAudioTrack] = useState(null);
    const [localScreenShareTrack, setLocalScreenShareTrack] = useState(null);
    const [remoteUsers, setRemoteUsers] = useState([]);
    const [audioEnabled, setAudioEnabled] = useState(true);
    const [videoEnabled, setVideoEnabled] = useState(true);
    const [screenShareEnabled, setScreenShareEnabled] = useState(false);
    const [audioLocked, setAudioLocked] = useState(false);
    const [videoLocked, setVideoLocked] = useState(false);
    const [raisedHands, setRaisedHands] = useState([]);
    const [reactions, setReactions] = useState([]);

    const roomRef = useRef(null);
    const peers = useRef(new Map());
    const desired = useRef({audio:true, video:true});
    const ready = useRef(false);
    const [admitted,setAdmitted] = useState(false);

    const media = useRef(null);
    const refreshRemoteUsers = useCallback(() => {
        const roster = peers.current.values();
        setRemoteUsers(media.current?.remoteTracks(roomRef.current, roster) ?? Array.from(roster));
    }, []);

    const refreshLocalTracks = useCallback(() => {
        const room = roomRef.current;
        if (!room) return;

        const cameraPublication = room.localParticipant.getTrackPublication(media.current.sources.Camera);
        const microphonePublication = room.localParticipant.getTrackPublication(media.current.sources.Microphone);
        const screenPublication = room.localParticipant.getTrackPublication(media.current.sources.ScreenShare);

        setLocalVideoTrack(cameraPublication?.track || null);
        setLocalAudioTrack(microphonePublication?.track || null);
        setLocalScreenShareTrack(screenPublication?.track || null);
        setScreenShareEnabled(Boolean(screenPublication));
        setAudioEnabled(room.localParticipant.isMicrophoneEnabled);
        setVideoEnabled(room.localParticipant.isCameraEnabled);
    }, []);

    useEffect(() => {
        if (!roomId || !user?.id || !enabled) return;

        let isMounted = true;
        const handlers = {};
        const reactionTimers = new Set();

        const release = () => {
            const room = roomRef.current;
            roomRef.current = null;
            ready.current = false;
            setAdmitted(false);
            room?.removeAllListeners();
            if (room) stopRoom(room);
            peers.current.clear();
            setRemoteUsers([]);
            setAudioLocked(false);
            setVideoLocked(false);
            setAudioEnabled(false);
            setVideoEnabled(false);
            setLocalAudioTrack(null);
            setLocalVideoTrack(null);
            setLocalScreenShareTrack(null);
            setScreenShareEnabled(false);
            setRaisedHands([]);
        };
        const connectToLiveKit = async ({ url, token }) => {
            if (!isMounted || !url || !token || roomRef.current) return;
            const connection = socket.id;
            let room;
            const active = () => isMounted && socket.id === connection && room === roomRef.current;
            try {
                const adapter = await import("./meetingMedia");
                if (!isMounted || !socket.connected || connection !== socket.id || roomRef.current) return;
                media.current = adapter;
                room = adapter.createMediaRoom(refreshRemoteUsers, refreshLocalTracks, () => {
                    if (!active()) return;
                    release();
                    toast.error("Media disconnected. Rejoin to reconnect.");
                    onMeetingEnded?.();
                });
                roomRef.current = room;
                await room.connect(url, token);
                if (!active()) return;
                const permitted = await socket.timeout(15000).emitWithAck("media-ready",{roomId});
                if (!permitted) throw new Error("Media authorization failed");
                if (active()) await adapter.waitForPermissions(room);
                if (!active()) return;
                await Promise.all(["audio","video"].map(async kind => {
                    if (!desired.current[kind]) return;
                    try {
                        await setDevice(room, kind, true);
                        if (active() && !desired.current[kind]) await setDevice(room, kind, false);
                    } catch {
                        if (!active()) return;
                        desired.current[kind] = false;
                        toast.error(kind === "audio" ? "Microphone unavailable." : "Camera unavailable.");
                    }
                }));
                if (!active()) return;
                ready.current = true;
                refreshLocalTracks();
                refreshRemoteUsers();
                socket.emit("toggle-audio",{roomId,audioEnabled:room.localParticipant.isMicrophoneEnabled});
                socket.emit("toggle-video",{roomId,videoEnabled:room.localParticipant.isCameraEnabled});
            } catch {
                if (active() || (!room && isMounted && connection === socket.id)) {
                    release();
                    toast.error("Could not connect to meeting media.");
                    onMeetingEnded?.();
                }
            } finally {
                if (room && !active()) stopRoom(room);
            }
        };

        handlers.livekitToken = (payload) => {
            connectToLiveKit(payload);
        };
        socket.on("livekit-token", handlers.livekitToken);

        const unsubscribeRoster = subscribeRoster(socket, peers, refreshRemoteUsers, setRaisedHands, setAdmitted);

        handlers.handRaised = ({ socketId, userId, userName, raised }) => {
            if (raised) {
                toast.custom((toastItem) => createElement(
                    "div",
                    {
                        role: "status",
                        "aria-live": "polite",
                        className: `flex min-w-72 items-center gap-3 rounded-xl border border-white/10 bg-slate-900/95 px-4 py-3 text-white shadow-2xl ${toastItem.visible ? "animate-in fade-in slide-in-from-top-2" : "opacity-0"}`,
                    },
                    createElement("span", { className: "text-xl", "aria-hidden": true }, String.fromCodePoint(0x1f44b)),
                    createElement("div", { className: "min-w-0 flex-1" },
                        createElement("p", { className: "truncate text-sm font-semibold" }, userName || "A participant"),
                        createElement("p", { className: "text-xs text-slate-300" }, "raised their hand")),
                    createElement("button", {
                        type: "button",
                        onClick: () => toast.dismiss(toastItem.id),
                        "aria-label": "Dismiss hand raise notification",
                        className: "rounded-md px-2 py-1 text-slate-300 hover:bg-white/10 hover:text-white",
                    }, String.fromCodePoint(0x00d7)),
                ), { duration: 5000, position: "top-center" });
            }
            setRaisedHands((current) => raised
                ? (current.some((hand) => hand.socketId === socketId)
                    ? current
                    : [...current, { socketId, userId, userName }])
                : current.filter((hand) => hand.socketId !== socketId));
        };
        socket.on("hand-raised", handlers.handRaised);

        handlers.meetingReaction = (reaction) => {
            const id = `${reaction.socketId}-${reaction.createdAt}`;
            setReactions((current) => [...current, { ...reaction, id }]);
            const timer = setTimeout(() => {
                setReactions((current) => current.filter((item) => item.id !== id));
                reactionTimers.delete(timer);
            }, 4000);
            reactionTimers.add(timer);
        };
        socket.on("meeting-reaction", handlers.meetingReaction);

        const applyModeration = async ({ action }) => {
            if (action === "mute-audio") {
                setAudioLocked(true);
                desired.current.audio = false;
                await roomRef.current?.localParticipant.setMicrophoneEnabled(false);
                setAudioEnabled(false);
                toast("The host muted your microphone.");
            } else if (action === "disable-video") {
                setVideoLocked(true);
                desired.current.video = false;
                await roomRef.current?.localParticipant.setCameraEnabled(false);
                setVideoEnabled(false);
                toast("The host turned off your camera.");
            } else if (action === "allow-audio") {
                setAudioLocked(false);
                toast("The host allowed you to turn on your microphone.");
            } else if (action === "allow-video") {
                setVideoLocked(false);
                toast("The host allowed you to turn on your camera.");
            }
        };
        handlers.moderationApplied = payload => applyModeration(payload).catch(() => {
            release();
            toast.error("Media control failed. Leaving meeting.");
            onMeetingEnded?.();
        });
        socket.on("moderation-applied", handlers.moderationApplied);

        handlers.participantRemoved = ({ message }) => {
            toast.error(message || "You were removed from this meeting.");
            onMeetingEnded?.(message);
        };
        socket.on("participant-removed", handlers.participantRemoved);

        handlers.meetingEnded = ({ message }) => {
            toast.error(message || "This meeting has ended");
            onMeetingEnded?.(message);
        };
        socket.on("meeting-ended", handlers.meetingEnded);

        handlers.meetingActionError = ({ message }) => {
            toast.error(message || "This meeting action could not be completed.");
        };
        socket.on("meeting-action-error", handlers.meetingActionError);

        handlers.connectError = (error) => {
            if (!socket.active) onMeetingEnded?.();
            toast.error(error.message === "Authentication failed" || error.message === "Authentication required"
                ? "Your session could not be verified. Please sign in again."
                : "Could not connect to the meeting. Please try again.");
        };
        socket.on("connect_error", handlers.connectError);

        handlers.joinRoom = () => socket.emit("join-room", {
            roomId,
            audioEnabled: desired.current.audio,
            videoEnabled: desired.current.video,
        });
        handlers.refreshSession = reply => {
            getToken({skipCache:true}).then(token => reply(token)).catch(() => reply(null));
        };
        socket.on("refresh-session", handlers.refreshSession);
        socket.on("disconnect", release);
        socket.on("connect", handlers.joinRoom);
        socket.auth = (callback) => {
            getToken()
                .then(token => { if (isMounted) callback({token}); })
                .catch(() => { if (isMounted) callback({}); });
        };

        if (socket.connected) {
            handlers.joinRoom();
        } else {
            socket.connect();
        }

        return () => {
            isMounted = false;
            socket.off("refresh-session", handlers.refreshSession);
            socket.off("disconnect", release);
            release();
            reactionTimers.forEach(clearTimeout);
            reactionTimers.clear();
            setRaisedHands([]);
            setReactions([]);

            socket.off("livekit-token", handlers.livekitToken);
            unsubscribeRoster();
            socket.off("hand-raised", handlers.handRaised);
            socket.off("meeting-reaction", handlers.meetingReaction);
            socket.off("moderation-applied", handlers.moderationApplied);
            socket.off("participant-removed", handlers.participantRemoved);
            socket.off("meeting-ended", handlers.meetingEnded);
            socket.off("meeting-action-error", handlers.meetingActionError);
            socket.off("connect_error", handlers.connectError);
            socket.off("connect", handlers.joinRoom);
            socket.disconnect();
            socket.auth = {};
        };
    }, [roomId, user?.id, enabled, getToken, onMeetingEnded, refreshLocalTracks, refreshRemoteUsers]);

    const toggle = async (kind, locked, next) => {
        const room = roomRef.current;
        if (locked || !ready.current || !room) return;
        desired.current[kind] = next;
        try {
            await setDevice(room,kind,next);
            if (room !== roomRef.current) return;
            if (!desired.current[kind] && next) await setDevice(room,kind,false);
            if (room !== roomRef.current) return;
            refreshLocalTracks();
            const enabled = kind === "audio" ? room.localParticipant.isMicrophoneEnabled : room.localParticipant.isCameraEnabled;
            socket.emit("toggle-" + kind,{roomId,[kind+"Enabled"]:enabled});
        } catch {
            if (room !== roomRef.current) return;
            desired.current[kind] = false;
            toast.error("Could not change " + kind + ".");
            refreshLocalTracks();
        } finally {
            if (room !== roomRef.current) stopRoom(room);
        }
    };
    const toggleAudio = () => toggle("audio", audioLocked, !audioEnabled);
    const toggleVideo = () => toggle("video", videoLocked, !videoEnabled);

    const toggleScreenShare = async () => {
        const room = roomRef.current;
        if (!room || !ready.current) {
            toast.error("Meeting media is not ready yet.");
            return;
        }

        try {
            await room.localParticipant.setScreenShareEnabled(!screenShareEnabled);
            refreshLocalTracks();
        } catch (error) {

            if (error?.name !== "NotAllowedError") {
                toast.error("Could not start screen sharing.");
            }
        } finally {
            if (room !== roomRef.current) stopRoom(room);
        }
    };

    const toggleRaisedHand = () => {
        if (!socket.connected) return;
        socket.emit("raise-hand", {
            roomId,
            raised: !raisedHands.some((hand) => hand.socketId === socket.id),
        });
    };

    const sendReaction = (emoji) => socket.connected && socket.emit("send-reaction", { roomId, emoji });
    const moderateParticipant = (targetSocketId, action) => {
        if (!socket.connected) return;
        socket.emit("moderate-participant", { roomId, targetSocketId, action });
    };

    const endMeeting = useCallback(() => {
        if (roomId && socket.connected && admitted) socket.emit("end-meeting", { roomId });
        else toast.error("Wait for the meeting connection.");
    }, [roomId,admitted]);

    return {
        admitted,
        localSocketId: socket.id,
        localVideoTrack,
        localAudioTrack,
        localScreenShareTrack,
        remoteUsers,
        audioEnabled,
        videoEnabled,
        screenShareEnabled,
        audioLocked,
        videoLocked,
        raisedHands,
        reactions,
        toggleRaisedHand,
        sendReaction,
        moderateParticipant,
        toggleAudio,
        toggleVideo,
        toggleScreenShare,
        endMeeting,
    };
};
