import {Queue} from "./Admission";
import { delegateLabel } from "../../lib/participation";
import { useState } from "react";
import { X, Hand, MicOff, VideoOff, Ellipsis, Crown } from "lucide-react";
import { Avatar, Modal, Icon } from "../UI";
import toast from "react-hot-toast";
export default function ParticipantList({ gate,access,rtc: r, user, flags = {}, host, onClose, ask: askPerson }) {
  const [query, search] = useState(""),
    [target, set] = useState(null),
    [busy, wait] = useState(false),
    [confirm, ask] = useState(false);
  const people = [
    {
      userName: user.name,
      image: user.image,
      socketId: r.localSocketId,
      isHost: host,
      audioEnabled: r.audioEnabled,
      videoEnabled: r.videoEnabled,
      local: true,
      ...flags,
    },
    ...r.remoteUsers,
  ];
  const peer = people.find((p) => p.socketId === target && !p.local);
  async function apply(action) {
    wait(true);
    const ok = await r.moderateParticipant(target, action);
    wait(false);
    set(null);
    if (ok) toast.success("Participant controls updated.");
    else toast.error("Change not confirmed. Check the participant list.");
  }
  return (
    <aside className="chat">
      <div className="row spread">
        <h3>People ({people.length})</h3>
        <Icon label="Close participants" onClick={onClose}>
          <X />
        </Icon>
      </div>
      <input
        type="search"
        placeholder="Find people"
        aria-label="Find people"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="msgs"><Queue {...{gate,access,host,query}} rtc={r}/>
        {people
          .filter((p) => p.userName.toLowerCase().includes(query.toLowerCase()))
          .map((p) => (
            <div key={p.socketId || "local"} className="row py-3">
              <Avatar name={p.userName} image={p.image} />
              <span className="grower copy">
                {p.userName}
                {p.local ? " (you)" : ""}
                {p.delegate && <small className="assistantTag">{delegateLabel(p.delegate)}</small>}
                {p.away && <small className="breakTag">On a break</small>}
              </span>
              {p.isHost && <Crown aria-label="Host" size={17} />}
              {r.raisedHands.some((h) => h.socketId === p.socketId) && (
                <Hand aria-label="Hand raised" size={17} />
              )}
              {!p.audioEnabled && <MicOff size={16} aria-label="Muted" />}
              {!p.videoEnabled && <VideoOff size={16} aria-label="Camera off" />}
              {host && !p.isHost && (
                <Icon
                  label={"Manage " + p.userName}
                  onClick={() => {
                    ask(false);
                    set(p.socketId);
                  }}
                >
                  <Ellipsis />
                </Icon>
              )}
            </div>
          ))}
      </div>
      {peer && (
        <Modal title={peer.userName} onClose={() => set(null)}>
          <p>Changes apply to all this participant’s tabs in this meeting.</p>
          {confirm ? (
            <>
              <button onClick={() => ask(false)}>Cancel</button>
              <button className="red" disabled={busy} onClick={() => apply("remove-participant")}>
                Confirm removal
              </button>
            </>
          ) : (
            <>
              {askPerson && (
                <button className="blue" onClick={() => askPerson(peer.userId)}>
                  Ask a question
                </button>
              )}
              <button
                disabled={busy}
                onClick={() => apply(peer.audioLocked ? "allow-audio" : "mute-audio")}
              >
                {peer.audioLocked ? "Allow microphone" : "Mute and lock microphone"}
              </button>
              <button
                disabled={busy}
                onClick={() => apply(peer.videoLocked ? "allow-video" : "disable-video")}
              >
                {peer.videoLocked ? "Allow camera" : "Turn off and lock camera"}
              </button>
              <button className="red" disabled={busy} onClick={() => ask(true)}>
                Remove participant
              </button>
            </>
          )}
        </Modal>
      )}
    </aside>
  );
}
