import { useState } from "react";
import { Icon } from "../UI";
import { X } from "lucide-react";
import { byTopic } from "../../lib/participation";
import { time } from "../../utils";
import "./participation.css";

export default function DecisionLog({ decisions, host = false, act }) {
  const [topic, setTopic] = useState(""),
    [choice, setChoice] = useState(""),
    [busy, wait] = useState(false);
  const topics = byTopic(decisions);
  async function save(e) {
    e.preventDefault();
    wait(true);
    if (await act("decision", { topic, choice })) {
      setTopic("");
      setChoice("");
    }
    wait(false);
  }
  return (
    <div className="decisions">
      {!topics.length && (
        <p>
          {host
            ? "Note what the team agrees. If it changes, anyone still talking about the old plan gets a private heads-up."
            : "Decisions the host records will appear here."}
        </p>
      )}
      {topics.map(({ current, earlier }) => (
        <section key={current.id} className="decision">
          <div className="row spread">
            <span className="copy">{current.topic}</span>
            <time title={current.author ? "Confirmed by " + current.author : undefined}>{time(current.at)}</time>
          </div>
          <div className="row spread">
            <strong className="copy">{current.choice}</strong>
            {host && (
              <div className="row">
                <button className="quietAction" aria-label={"Change " + current.topic}
                  onClick={(e) => {
                    setTopic(current.topic);
                    setChoice("");
                    e.currentTarget.closest(".decisions").querySelector("[name=choice]").focus();
                  }}>
                  Change
                </button>
                <Icon label={`Delete ${current.choice} from ${current.topic}`} onClick={() => act("decision", { remove: current.id })}>
                  <X size={16} />
                </Icon>
              </div>
            )}
          </div>
          {earlier.length > 0 && (
            <ul>
              {earlier.map((d) => (
                <li key={d.id}>
                  <time>{time(d.at)}</time> <s className="copy">{d.choice}</s>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {host && (
        <form className="askForm" onSubmit={save}>
          <label>
            Topic
            <input name="topic" required maxLength={60} placeholder="Database" value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <label>
            What the team agreed
            <input name="choice" required maxLength={160} placeholder="PostgreSQL" value={choice} onChange={(e) => setChoice(e.target.value)} />
          </label>
          <button className="blue" disabled={busy || !topic.trim() || !choice.trim()}>
            Record decision
          </button>
        </form>
      )}
    </div>
  );
}
