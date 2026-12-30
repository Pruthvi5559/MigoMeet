import { useState } from "react";
import { delegateLabel, describe, kinds, stages } from "../../lib/participation";
import { time } from "../../utils";
import Countdown from "./Countdown";
import "./participation.css";

const verbs = {
  asked: "Asked",
  ack: "Reached the device",
  shown: "Shown on screen",
  dropped: "Connection dropped, reply time paused",
  resumed: "Back on screen, reply time restarted",
  spoke: "Spoke while it was open",
  extended: "More time added",
  dismissed: "Concern dismissed by the host",
  audio: "Audio checked",
  replied: "Replied",
  settled: "Reply window closed",
  labelled: "Label changed by the host",
  corrected: "Correction added",
  withdrawn: "Withdrawn by the host",
};

function Trail({ request }) {
  return (
    <ol className="trail" aria-label="Delivery">
      {stages(request).map((stage) => (
        <li key={stage.label} data-state={stage.state}>
          <span>{stage.label}</span>
          <small>
            {stage.at ? time(stage.at) : { done: "Yes", waiting: "Waiting", missing: stage.label === "Replied" ? "None recorded" : "Not confirmed" }[stage.state]}
          </small>
        </li>
      ))}
    </ol>
  );
}

// One entry, shown word for word the same to the host and the person asked.
export default function RecordEntry({ request: r, mine, correct, offset = 0, children }) {
  const [text, write] = useState(null);
  const { tone, title, detail } = describe(r);
  async function save(e) {
    e.preventDefault();
    if (await correct(r.id, text)) write(null);
  }
  return (
    <article className="entryRecord" data-tone={tone}>
      <header>
        <strong className="copy">{mine ? "You" : r.targetName}</strong>
        <span>
          {kinds[r.kind]} · {time(r.askedAt)}
        </span>
      </header>
      <p className="asked copy">
        {r.question || (r.kind === "device" ? "Confirm using your device" : "Asked out loud")}
      </p>
      <Trail request={r} />
      <div className="outcome">
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
        {r.response?.text && <q className="copy">{r.response.text}</q>}
        {r.response?.byHost && <small>Label set by the host</small>}
        {r.response?.helper && <small>{delegateLabel(r.response.helper)}, as they declared</small>}
        {r.state === "open" && r.deadline && <Countdown request={r} offset={offset} />}
        {r.source === "auto" && <small>Sent automatically, as the host set up</small>}
        {r.counted === false && <small>Dismissed by the host. Not counted.</small>}
      </div>
      {r.note && (
        <div className="correction copy">
          <strong>{mine ? "Your correction" : `Correction from ${r.targetName}`}</strong>
          {r.note}
        </div>
      )}
      {children}
      {text !== null ? (
        <form className="correct" onSubmit={save}>
          <label>
            What should this say?
            <textarea autoFocus rows={2} maxLength={500} value={text} onChange={(e) => write(e.target.value)} />
          </label>
          <div className="row">
            <button type="button" onClick={() => write(null)}>
              Cancel
            </button>
            <button className="blue" disabled={!text.trim() && !r.note}>
              Save correction
            </button>
          </div>
        </form>
      ) : (
        mine && correct && r.state !== "open" && (
          <button className="quietAction" onClick={() => write(r.note || "")}>
            {r.note ? "Edit your correction" : "Correct this record"}
          </button>
        )
      )}
      <details>
        <summary>What happened</summary>
        <ul>
          {r.events.map((e, i) => (
            <li key={i}>
              <time>{time(e.at)}</time> {verbs[e.type] || e.type}
              {e.type === "audio" && (e.detail.quality == null ? ": no reading" : `: ${Math.round(e.detail.quality * 100)}% clear`)}
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}
