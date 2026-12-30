import { useState } from "react";
import toast from "react-hot-toast";
import { Modal } from "../UI";
import { situation, timeline } from "../../lib/participation";
import { time } from "../../utils";

// The host sees everything that happened before choosing. Nothing here is
// chosen for them, and removal is always a separate, confirmed step.
export default function HostReviewDialog({ userId, participation: p, rtc, close }) {
  const [busy, wait] = useState(false);
  const [removing, remove] = useState(false);
  const peer = rtc.remoteUsers.find((q) => q.userId === userId);
  const state = p.states.find((s) => s.userId === userId);
  const events = timeline(userId, p.requests, p.helps);
  const name = peer?.userName ?? p.requests.find((r) => r.targetId === userId)?.targetName ?? "This person";
  const first = name.split(" ")[0];
  const { title } = situation(state);
  const waiting = p.requests.some((r) => r.targetId === userId && r.state === "open");
  async function choose(action, done) {
    wait(true);
    const ok = await p.rest("/review", "POST", { userId, action, op: crypto.randomUUID() });
    wait(false);
    if (ok) {
      toast.success(done);
      close();
    }
  }
  async function confirm() {
    wait(true);
    const ok = await rtc.moderateParticipant(peer.socketId, "remove-participant");
    wait(false);
    if (ok) close();
    else toast.error("Removal not confirmed. Check the participant list.");
  }
  return (
    <Modal title={name} onClose={close}>
      <div className="review">
        <p>
          <strong>{title}.</strong> {state?.missed ? `${state.missed} delivered ${state.missed === 1 ? "question has" : "questions have"} no reply. ` : ""}
          The reason is unknown, so check in before you decide anything.
        </p>
        <ol className="timeline">
          {events.map((e) => (
            <li key={e.id}>
              <time>{time(e.at)}</time>
              <div>
                <span className="copy">{e.title}</span>
                {e.detail && <small className="copy">{e.detail}</small>}
              </div>
            </li>
          ))}
        </ol>
        {removing ? (
          <>
            <p>{first} will leave the meeting on every device. Their record stays as it is.</p>
            <div className="row">
              <button onClick={() => remove(false)}>Keep {first}</button>
              <button className="red" disabled={busy} onClick={confirm}>
                Confirm removal
              </button>
            </div>
          </>
        ) : (
          <div className="reviewWays">
            <button className="blue" disabled={busy || !peer} onClick={() => choose("contact", `${first} will see a private check-in`)}>
              Check in privately
            </button>
            <button disabled={busy || !peer || waiting} onClick={() => choose("extend", "More time given")}>
              Give more time
            </button>
            <button disabled={busy || !state?.missed} onClick={() => choose("dismiss", "Concern dismissed")}>
              Dismiss concern
            </button>
            {peer && (
              <button className="plain danger" disabled={busy} onClick={() => remove(true)}>
                Remove from meeting…
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
