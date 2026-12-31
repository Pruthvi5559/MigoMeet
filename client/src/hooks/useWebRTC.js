import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeRoster } from "./roomRoster";
import { socket } from "../config/socket";
import { clearResume, saveResume } from "../lib/meetingResume";
import toast from "react-hot-toast";

function stopRoom(room) {
  for (const publication of room.localParticipant.trackPublications.values()) {
    publication.track?.stop();
  }
  room.disconnect(true).catch(() => toast.error("Could not disconnect media cleanly."));
}

function setDevice(room, kind, enabled) {
  return kind === "audio"
    ? room.localParticipant.setMicrophoneEnabled(enabled)
    : room.localParticipant.setCameraEnabled(enabled);
}

export const useWebRTC = (roomId, user, onMeetingEnded, initial, getToken, preferences) => {
  const [localVideoTrack, setLocalVideoTrack] = useState(null);
  const [localAudioTrack, setLocalAudioTrack] = useState(null);
  const [localScreenShareTrack, setLocalScreenShareTrack] = useState(null);
  const [remoteUsers, setRemoteUsers] = useState([]);
  const [audioEnabled, setAudioEnabled] = useState(initial.audio);
  const [videoEnabled, setVideoEnabled] = useState(initial.video);
  const [screenShareEnabled, setScreenShareEnabled] = useState(false);
  const [audioLocked, setAudioLocked] = useState(false);
  const [videoLocked, setVideoLocked] = useState(false);
  const [raisedHands, setRaisedHands] = useState([]);

  const roomRef = useRef(null);
  const peers = useRef(new Map());
  const desired = useRef({ ...initial });
  const settings = useRef(preferences);
  const [status, statusSet] = useState(initial.resuming ? "Reconnecting to meeting" : "Connecting");
  const [quality, setQuality] = useState("unknown");
  const [speaking, speak] = useState(false);
  const [blocked, block] = useState(false);
  const [pending, setPending] = useState({});
  const [localSocketId, setId] = useState(null);
  const switchDevice = async (patch) => {
    const [kind] = Object.keys(patch);
    const room = roomRef.current;
    if (!room || !ready.current) return false;
    try {
      const value = patch[kind];
      const success = await room.switchActiveDevice(
        { audio: "audioinput", video: "videoinput", speaker: "audiooutput" }[kind],
        value || "",
        !!value,
      );
      if (!success || room !== roomRef.current) throw new Error();
      settings.current = { ...settings.current, ...patch };
      refreshLocalTracks();
      return true;
    } catch {
      toast.error("Could not switch device. Check access or select another device.");
      return false;
    }
  };
  const resume = () => roomRef.current?.startAudio().catch(() => toast.error("Could not start audio."));

  const ready = useRef(false);
  const [admitted, setAdmitted] = useState(false);

  const media = useRef(null);
  const refreshRemoteUsers = useCallback(() => {
    const roster = peers.current.values();
    setRemoteUsers(media.current?.remoteTracks(roomRef.current, roster) ?? Array.from(roster));
  }, []);

  const refreshLocalTracks = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;

    const cameraPublication = room.localParticipant.getTrackPublication(media.current.sources.Camera);
    const microphonePublication = room.localParticipant.getTrackPublication(
      media.current.sources.Microphone,
    );
    const screenPublication = room.localParticipant.getTrackPublication(media.current.sources.ScreenShare);

    setLocalVideoTrack(cameraPublication?.track || null);
    setLocalAudioTrack(microphonePublication?.track || null);
    setLocalScreenShareTrack(screenPublication?.track || null);
    setScreenShareEnabled(Boolean(screenPublication));
    setAudioEnabled(room.localParticipant.isMicrophoneEnabled);
    setVideoEnabled(room.localParticipant.isCameraEnabled);
  }, []);

  useEffect(() => {
    if (!roomId || !user?.id || !initial) return;

    let isMounted = true;
    const handlers = {};
    let attempt=initial.attempt;
    let resumeKey, leavingPage = false;
    const rememberForReload = () => {
      if (initial.attempt && resumeKey) saveResume(roomId, user.id, resumeKey);
    };
    handlers.key = key => {
      attempt = resumeKey = key;
      rememberForReload();
    };
    // Keep the tab's copy current even when the browser skips pagehide.
    // This never extends the server's 30-second disconnect window.
    const refreshKey = initial.attempt ? setInterval(rememberForReload, 15000) : undefined;
    const onPageHide = () => {
      leavingPage = true;
      rememberForReload();
      // Release tracks without treating SDK teardown as an intentional Leave.
      const room = roomRef.current;
      roomRef.current = null;
      room?.removeAllListeners();
      if (room) stopRoom(room);
      // Close the transport, not the namespace. Only transport loss can
      // issue a one-time recovery grant on the server.
      socket.io.engine?.close();
    };
    window.addEventListener("pagehide", onPageHide);
 socket.on("resume-key",handlers.key);

    const release = () => {
      const room = roomRef.current;
      roomRef.current = null;
      ready.current = false;
      setAdmitted(false);
      statusSet("Reconnecting");
      speak(false);
      setQuality("unknown");
      block(false);
      setPending({});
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
      if (!isMounted || leavingPage || !url || !token || roomRef.current) return;
      const connection = socket.id;
      let room;
      const active = () => isMounted && socket.id === connection && room === roomRef.current;
      try {
        const adapter = await import("./meetingMedia");
        if (!isMounted || leavingPage || !socket.connected || connection !== socket.id || roomRef.current) return;
        media.current = adapter;
        room = adapter.createMediaRoom(refreshRemoteUsers, refreshLocalTracks, () => {
          if (!active()) return;
          release();

          onMeetingEnded?.("Media connection failed.");
        });
        roomRef.current = room;
        const updateStats = () => {
          if (active()) {
            setQuality(room.localParticipant.connectionQuality || "unknown");
            speak(!!room.localParticipant.isSpeaking);
            block(room.canPlaybackAudio === false);
            refreshRemoteUsers();
          }
        };
        adapter.monitor(room, updateStats, (value) => {
          if (active()) statusSet(value);
        });

        await room.connect(url, token);
        if (!active()) return;
        const permitted = await socket.timeout(15000).emitWithAck("media-ready", { roomId });
        if (!permitted) throw new Error("Media authorization failed");
        if (active()) await adapter.waitForPermissions(room);
        if (!active()) return;
        for (const [kind, device] of Object.entries({
          audioinput: "audio",
          videoinput: "video",
          audiooutput: "speaker",
        })) {
          const id = settings.current[device];
          if (!active()) return;
          if (id)
            try {
              if (!(await room.switchActiveDevice(kind, id))) throw new Error();
            } catch {
              if (device !== "speaker") desired.current[device] = false;
              toast.error("Saved " + device + " is unavailable. Check device settings.");
            }
        }
        if (!active()) return;
        await Promise.all(
          ["audio", "video"].map(async (kind) => {
            if (!desired.current[kind]) return;
            try {
              await setDevice(room, kind, true);
              if (active() && !desired.current[kind]) await setDevice(room, kind, false);
            } catch {
              if (!active()) return;
              desired.current[kind] = false;
              toast.error(kind === "audio" ? "Microphone unavailable." : "Camera unavailable.");
            }
          }),
        );
        if (!active()) return;
        ready.current = true;
        setId(connection);
        statusSet("Connected");
        updateStats();
        refreshLocalTracks();
        refreshRemoteUsers();
        socket.emit("toggle-audio", { roomId, audioEnabled: room.localParticipant.isMicrophoneEnabled });
        socket.emit("toggle-video", { roomId, videoEnabled: room.localParticipant.isCameraEnabled });
      } catch {
        if (!leavingPage && (active() || (!room && isMounted && connection === socket.id))) {
          release();

          onMeetingEnded?.("Media connection failed.");
        }
      } finally {
        if (room && !active()) stopRoom(room);
      }
    };

    handlers.livekitToken = (payload) => {
      connectToLiveKit(payload);
    };
    socket.on("livekit-token", handlers.livekitToken);

    const unsubscribeRoster = subscribeRoster(
      socket,
      peers,
      refreshRemoteUsers,
      setRaisedHands,
      setAdmitted,
      settings.current,
    );

    let announced;
    handlers.handRaised = ({ socketId, userId, userName, raised,handOrder }) => {
      if(!raised&&announced===socketId)toast.dismiss("hand");
 if (raised && settings.current.hands !== false && socketId!==socket.id) {
 announced=socketId;
        toast((userName || "A participant") + " raised their hand", {
          id: "hand",
          icon: "✋",
          className: "handToast",
          duration: 4500,
        });
      }
      setRaisedHands((current) =>
        raised
          ? current.some((hand) => hand.socketId === socketId)
            ? current
            : [...current, { socketId, userId, userName,handOrder }].sort((a,b)=>a.handOrder-b.handOrder)
          : current.filter((hand) => hand.socketId !== socketId),
      );
    };
    socket.on("hand-raised", handlers.handRaised);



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
    handlers.moderationApplied = (payload) =>
      applyModeration(payload).catch(() => {
        release();
        toast.error("Media control failed. Leaving meeting.");
        onMeetingEnded?.("Media connection failed.");
      });
    socket.on("moderation-applied", handlers.moderationApplied);

    handlers.participantRemoved = ({ message }) => {
      onMeetingEnded?.(message);
    };
    socket.on("participant-removed", handlers.participantRemoved);

    handlers.meetingEnded = ({ message }) => {
      onMeetingEnded?.(message);
    };
    socket.on("meeting-ended", handlers.meetingEnded);

    handlers.meetingActionError = ({ message }) => {
      toast.error(message || "This meeting action could not be completed.");
    };
    socket.on("meeting-action-error", handlers.meetingActionError);

    handlers.connectError = (error) => {
      if (!socket.active) onMeetingEnded?.("Session expired. Sign in again.");
      toast.error(
        error.message === "Authentication failed" || error.message === "Authentication required"
          ? "Your session could not be verified. Please sign in again."
          : "Could not connect to the meeting. Please try again.",
      );
    };
    socket.on("connect_error", handlers.connectError);

    let retryTimer, retries;
    const sendJoin = () => {
      if (!isMounted || leavingPage || !socket.connected) return;
      const resuming = Boolean(initial.resuming || (initial.attempt && resumeKey));
      if (resuming) {
        desired.current.audio = desired.current.video = false;
        statusSet("Reconnecting to meeting");
      }
      socket.emit("join-room", { attempt, roomId, resuming,
        audioEnabled: desired.current.audio, videoEnabled: desired.current.video });
    };
    handlers.joinRoom = () => {
      clearTimeout(retryTimer);
      retries = 0;
      sendJoin();
    };
    handlers.pending = () => {
      // The old socket may still occupy the seat. Don't make a new request.
      if (retries >= 8) return onMeetingEnded?.("Could not confirm admission. Please try again.");
      retryTimer = setTimeout(sendJoin, Math.min(250 * 2 ** retries++, 3000));
    };
    socket.on("resume-pending", handlers.pending);
    handlers.refreshSession = (reply) => {
      getToken({ skipCache: true })
        .then((token) => reply(token))
        .catch(() => reply(null));
    };
    socket.on("refresh-session", handlers.refreshSession);
    socket.on("disconnect", release);
    socket.on("connect", handlers.joinRoom);
    socket.auth = (callback) => {
      getToken()
        .then((token) => {
          if (isMounted) callback({ token });
        })
        .catch(() => {
          if (isMounted) callback({});
        });
    };

    if (socket.connected) {
      handlers.joinRoom();
    } else {
      socket.connect();
    }

    return () => {
      isMounted = false;
      clearTimeout(retryTimer);
      socket.off("resume-pending", handlers.pending);
      window.removeEventListener("pagehide", onPageHide);
      clearInterval(refreshKey);
      if (!leavingPage) clearResume(roomId, user.id);
      socket.off("refresh-session", handlers.refreshSession);
      socket.off("disconnect", release);
      release();
      socket.off("resume-key",handlers.key);setRaisedHands([]);

      socket.off("livekit-token", handlers.livekitToken);
      unsubscribeRoster();
      socket.off("hand-raised", handlers.handRaised);

      socket.off("moderation-applied", handlers.moderationApplied);
      socket.off("participant-removed", handlers.participantRemoved);
      socket.off("meeting-ended", handlers.meetingEnded);
      socket.off("meeting-action-error", handlers.meetingActionError);
      socket.off("connect_error", handlers.connectError);
      socket.off("connect", handlers.joinRoom);
      socket.disconnect();
      socket.auth = {};
    };
  }, [roomId, user?.id, initial, getToken, onMeetingEnded, refreshLocalTracks, refreshRemoteUsers]);

  const toggle = async (kind, locked, next) => {
    const room = roomRef.current;
    if (locked || !ready.current || !room) return;
    desired.current[kind] = next;
    try {
      await setDevice(room, kind, next);
      if (room !== roomRef.current) return;
      if (!desired.current[kind] && next) await setDevice(room, kind, false);
      if (room !== roomRef.current) return;
      refreshLocalTracks();
      const enabled =
        kind === "audio"
          ? room.localParticipant.isMicrophoneEnabled
          : room.localParticipant.isCameraEnabled;
      socket.emit("toggle-" + kind, { roomId, [kind + "Enabled"]: enabled });
    } catch {
      if (room !== roomRef.current) return;
      desired.current[kind] = false;
      toast.error("Could not change " + kind + ".");
      refreshLocalTracks();
    } finally {
      if (room !== roomRef.current) stopRoom(room);
    }
  };
  const toggleAudio = () => run("mic", () => toggle("audio", audioLocked, !audioEnabled));
  const toggleVideo = () => run("cam", () => toggle("video", videoLocked, !videoEnabled));

  async function run(key, fn) {
    if (pending[key]) return;
    setPending((p) => ({ ...p, [key]: true }));
    try {
      await fn();
    } finally {
      setPending((p) => ({ ...p, [key]: false }));
    }
  }
  const toggleScreenShare = () =>
    run("share", async () => {
      const room = roomRef.current;
      if (!room || !ready.current) {
        toast.error("Meeting media is not ready yet.");
        return;
      }

      try {
        await room.localParticipant.setScreenShareEnabled(!screenShareEnabled);
        refreshLocalTracks();
      } catch (error) {
        if (error?.name === "NotAllowedError") toast("Screen sharing was canceled or blocked.");
        else {
          toast.error("Could not start screen sharing.");
        }
      } finally {
        if (room !== roomRef.current) stopRoom(room);
      }
    });

  const toggleRaisedHand = () => {
    if (!socket.connected) return;
    signal("raise-hand", {
      roomId,
      raised: !raisedHands.some((hand) => hand.socketId === socket.id),
    });
  };

  async function signal(event,data){
 if(!socket.connected||!await socket.timeout(5000).emitWithAck(event,{roomId,...data}).catch(()=>false))
 toast.error("Action not confirmed. Try again shortly.",{id:"signal"});
 else if(event==="lower-hands")toast.success("Hand queue updated.",{id:"hand"});
 }
 const sendReaction=emoji=>signal("send-reaction",{emoji});
  const moderateParticipant = (targetSocketId, action) => {
    if (!socket.connected) return;
    return socket
      .timeout(15000)
      .emitWithAck("moderate-participant", { roomId, targetSocketId, action })
      .catch(() => false);
  };

  const endMeeting = useCallback(() => {
    if (roomId && socket.connected && admitted) socket.emit("end-meeting", { roomId });
    else toast.error("Wait for the meeting connection.");
  }, [roomId, admitted]);

  return {
    admitted,
    localSocketId,
    status,
    quality,
    speaking,
    switchDevice,
    blocked,
    resume,
    pending,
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
    lower:orders=>signal("lower-hands",{orders}),
    toggleRaisedHand,
    sendReaction,
    moderateParticipant,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    endMeeting,
  };
};
