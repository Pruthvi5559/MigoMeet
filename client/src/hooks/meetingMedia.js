import "webrtc-adapter";
import { createRoom, video, RoomEvent, Track } from "livekit-client/core";

export const sources = Track.Source;

export function createMediaRoom(refreshRemote, refreshLocal, disconnected) {
  // LiveKit's beforeunload disconnect can end the React call before pagehide,
  // producing a deliberate Socket.IO leave. useWebRTC owns page teardown.
  const room = createRoom({ adaptiveStream: true, dynacast: true, disconnectOnPageLeave: false }, [video]);
  for (const name of [
    "TrackSubscribed",
    "TrackUnsubscribed",
    "TrackPublished",
    "TrackUnpublished",
    "ParticipantConnected",
    "ParticipantDisconnected",
    "TrackMuted",
    "TrackUnmuted",
    "Reconnected",
  ]) {
    room.on(RoomEvent[name], refreshRemote);
  }
  room.on(RoomEvent.LocalTrackPublished, refreshLocal);
  room.on(RoomEvent.LocalTrackUnpublished, refreshLocal);
  room.on(RoomEvent.Disconnected, disconnected);
  return room;
}

export function remoteTracks(room, peers) {
  return Array.from(peers, (peer) => {
    const participant = room?.remoteParticipants.get(`${peer.userId}:${peer.socketId}`);
    const track = (source) => {
      const publication = participant?.getTrackPublication(source);
      return publication?.isMuted ? null : publication?.track;
    };
    return {
      ...peer,
      speaking: participant?.isSpeaking,
      quality: participant?.connectionQuality,
      videoTrack: track(sources.Camera),
      audioTrack: track(sources.Microphone),
      screenShareTrack: track(sources.ScreenShare),
    };
  });
}

// RoomService's HTTP response may arrive before the signaling channel
// delivers the corresponding update to the local participant.
export async function waitForPermissions(room) {
  const enabled = () => room.localParticipant.permissions?.canPublish;
  if (enabled()) return;
  await new Promise((resolve, reject) => {
    const event = RoomEvent.ParticipantPermissionsChanged;
    const finish = (error) => {
      clearTimeout(timer);
      room.off(event, check);
      room.off(RoomEvent.Disconnected, disconnected);
      if (error) reject(error);
      else resolve();
    };
    const check = () => {
      if (enabled()) finish();
    };
    const disconnected = () => finish(new Error("Disconnected"));
    const timer = setTimeout(() => finish(new Error("Permission timeout")), 8000);
    room.on(event, check);
    room.on(RoomEvent.Disconnected, disconnected);
  });
}

export function monitor(room, update, status) {
  for (const key of ["ActiveSpeakersChanged", "ConnectionQualityChanged", "AudioPlaybackStatusChanged"])
    room.on(RoomEvent[key], update);
  for (const key of ["Reconnecting", "SignalReconnecting"])
    room.on(RoomEvent[key], () => status("Reconnecting"));
  room.on(RoomEvent.Reconnected, () => {
    status("Connected");
    update();
  });
}
