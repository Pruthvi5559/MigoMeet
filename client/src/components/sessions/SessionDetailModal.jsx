import { useState } from "react";
import { Modal, State } from "../UI";
import { useLoad } from "../../hooks/workspace";
import { duration } from "../../utils";
import Participants from "./SessionParticipantsTab";
import Transcript from "./SessionsChatTab";
import ParticipationTab from "./SessionParticipationTab";
export default function SessionDetailModal({ id, onClose }) {
  const path = "/sessions/" + encodeURIComponent(id);
  const { data, error, retry } = useLoad(path),
    m = data?.meeting;
  const [tab, set] = useState("Overview");
  return (
    <Modal title={m?.title || "Meeting details"} wide onClose={onClose}>
      {!m ? (
        <State {...{ error, retry }} />
      ) : (
        <>
          <div className="row flow">
            {["Overview", "Participants", "Questions", "Chat"].map((name) => (
              <button
                key={name}
                className={tab === name ? "blue" : ""}
                aria-pressed={tab === name}
                onClick={() => set(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {tab === "Overview" && (
            <div className="stack copy">
              <code>{m.meetingId}</code>
              <strong>Hosted by {m.host.name || "Deleted account"}</strong>
              <div>Created · {new Date(m.createdAt).toLocaleString()}</div>
              {m.endedAt ? (
                <div>
                  Ended · {new Date(m.endedAt).toLocaleString()} · Duration {duration(m.durationSeconds)}
                </div>
              ) : (
                <div>Active</div>
              )}
              <div>
                {m.participants.length} participants · {m.messageCount} messages
              </div>
            </div>
          )}
          {tab === "Participants" && <Participants participants={m.participants} host={m.host} />}
          {tab === "Questions" && <ParticipationTab path={path + "/participation"} />}
          <div hidden={tab !== "Chat"}>
            <Transcript initial={m} path={path} />
          </div>
        </>
      )}
    </Modal>
  );
}
