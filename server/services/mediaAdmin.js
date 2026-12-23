import {RoomServiceClient, TrackSource} from "livekit-server-sdk";
import {activePeer} from "./roomPresence.js";

function service() {
    const endpoint = process.env.LIVEKIT_URL.replace(/^ws/, "http");
    return new RoomServiceClient(endpoint,process.env.LIVEKIT_API_KEY,process.env.LIVEKIT_API_SECRET,
        {requestTimeout:4});
}

const identity = peer => peer.userId + ":" + peer.socketId;
const missing = error => error.code === "not_found" || error.status === 404;

export async function evict(room,peer) {
    try {
        await service().removeParticipant(room,identity(peer),{
            revokeTokenTs:BigInt(Math.floor(Date.now()/1000)+1),
        });
    } catch (error) {
        if (!missing(error)) throw error;
    }
}

export async function closeMedia(room) {
    try {
        await service().deleteRoom(room);
    } catch (error) {
        if (!missing(error)) throw error;
    }
}

// Join grants initially allow neither publishing nor subscription. Re-read
// policy after the RPC in case a host on another server changed it in flight.
export async function authorizeMedia(room,socketId) {
    let peer = await activePeer(room,socketId);
    if (!peer) return false;
    for (let attempt=0;attempt<3;attempt++) {
        const sources = [TrackSource.SCREEN_SHARE,TrackSource.SCREEN_SHARE_AUDIO];
        if (!peer.audioLocked) sources.push(TrackSource.MICROPHONE);
        if (!peer.videoLocked) sources.push(TrackSource.CAMERA);
        try {
            const client = service();
            const participant = await client.updateParticipant(room,identity(peer),{permission:{
                canPublish:true,canSubscribe:true,canPublishData:false,canPublishSources:sources,
            }});
            for (const track of participant.tracks || []) {
                if (sources.includes(track.source) || track.muted) continue;
                try {
                    await client.mutePublishedTrack(room,identity(peer),track.sid,true);
                } catch (error) {
                    // A newly forbidden track can disappear before the mute RPC.
                    if (!missing(error)) throw error;
                }
            }
        } catch (error) {
            await evict(room,peer);
            throw error;
        }
        const fresh = await activePeer(room,socketId);
        if (!fresh) break;
        if (fresh.audioLocked === peer.audioLocked && fresh.videoLocked === peer.videoLocked) return true;
        peer = fresh;
    }
    await evict(room,peer);
    return false;
}
