import { Link } from "react-router-dom";
import { date, time, duration } from "../../utils";
export default function SessionCard({ session: m, onOpenDetails }) {
  return (
    <article className="row flow session">
      <div className="grower">
        <h3>{m.title || "Instant meeting"}</h3>
        <code>{m.meetingId}</code>
        <p className="copy">
          {date(m.createdAt)} · {time(m.createdAt)} · Hosted by {m.host.name || "Deleted account"}
        </p>
      </div>
      <div>
        <strong className={m.status === "active" ? "active" : ""}>
          {m.status === "active" ? "Active" : "Ended · " + duration(m.durationSeconds)}
        </strong>
        <p>
          {m.participantCount} participants · {m.messageCount} messages
        </p>
      </div>
      <div className="row">
        <button onClick={() => onOpenDetails(m.meetingId)}>View Details</button>
        {m.canRejoin && (
          <Link className="btn blue" to={"/meeting/" + m.meetingId}>
            Rejoin
          </Link>
        )}
      </div>
    </article>
  );
}
