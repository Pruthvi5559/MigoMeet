import { useState } from "react";
import { X } from "lucide-react";
import { Icon } from "../UI";
import { time } from "../../utils";
import DecisionLog from "./DecisionLog";
import "./participation.css";

const progress = { open: "To do", blocked: "Blocked", done: "Done" };

function Topic({ topics, host, act }) {
  const [name, write] = useState("");
  const [busy, wait] = useState(false);
  const current = topics.findLast((t) => t.startedAt && !t.endedAt);
  async function go(next) {
    wait(true);
    if (await act("topic", { name: next })) write("");
    wait(false);
  }
  if (!host) return current ? <p className="nowTopic">Now discussing <strong className="copy">{current.name}</strong></p> : null;
  return (
    <section className="group">
      <h4>{current ? "Now discussing" : "What are you discussing?"}</h4>
      {current && (
        <div className="row spread">
          <strong className="copy topicName">{current.name}</strong>
          <button className="quietAction" disabled={busy} onClick={() => go(null)}>
            End topic
          </button>
        </div>
      )}
      <form className="inlineForm" onSubmit={(e) => { e.preventDefault(); go(name); }}>
        <input aria-label="Next topic" maxLength={60} placeholder={current ? "Next topic" : "Database"} value={name} onChange={(e) => write(e.target.value)} />
        <button disabled={busy || !name.trim()}>Start</button>
      </form>
    </section>
  );
}

export function Tasks({ actions, host, people = [], userId, act }) {
  const [form, set] = useState(null);
  const [busy, wait] = useState(false);
  async function save(e) {
    e.preventDefault();
    wait(true);
    if (await act("action", { task: form.task, due: form.due, assignee: form.assignee || null })) set(null);
    wait(false);
  }
  return (
    <section className="group">
      <h4>Tasks</h4>
      {!actions.length && <p>{host ? "Tasks people confirm show up here. You can also add one." : "No tasks yet."}</p>}
      <ul className="tasks">
        {actions.map((a) => (
          <li key={a.id} data-state={a.state}>
            <div>
              <span className="copy">{a.task}</span>
              <small>{[a.assigneeName || "Nobody yet", a.due && "by " + a.due].filter(Boolean).join(", ")}</small>
            </div>
            {act && (host || a.assignee === userId) ? (
              <select aria-label={"Progress of " + a.task} value={a.state}
                onChange={(e) => act("action", { id: a.id, state: e.target.value, version: a.version })}>
                {Object.entries(progress).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            ) : (
              <small>{progress[a.state]}</small>
            )}
            {act && host && (
              <Icon label={"Delete task " + a.task} onClick={() => act("action", { id: a.id, remove: true })}>
                <X size={16} />
              </Icon>
            )}
          </li>
        ))}
      </ul>
      {host && (form ? (
        <form className="askForm bare" onSubmit={save}>
          <label>
            Task
            <input autoFocus required maxLength={300} value={form.task} placeholder="Move the users table" onChange={(e) => set({ ...form, task: e.target.value })} />
          </label>
          <div className="pair">
            <label>
              Who
              <select value={form.assignee} onChange={(e) => set({ ...form, assignee: e.target.value })}>
                <option value="">Nobody yet</option>
                {people.map((q) => (
                  <option key={q.userId} value={q.userId}>
                    {q.userName}
                  </option>
                ))}
              </select>
            </label>
            <label>
              By when
              <input maxLength={40} value={form.due} placeholder="Friday" onChange={(e) => set({ ...form, due: e.target.value })} />
            </label>
          </div>
          <div className="row">
            <button type="button" onClick={() => set(null)}>
              Cancel
            </button>
            <button className="blue" disabled={busy || !form.task.trim()}>
              Add task
            </button>
          </div>
        </form>
      ) : (
        <button className="quietAction" onClick={() => set({ task: "", due: "", assignee: "" })}>
          Add a task
        </button>
      ))}
    </section>
  );
}

export function CatchUps({ summaries, people }) {
  return summaries.map((s) => (
    <article key={s.id} className="catchup">
      <small>
        {time(s.at)}, checked by {s.author || "the host"}
        {people && s.audience ? `, for ${people.find((q) => q.userId === s.audience)?.userName ?? "one person"}` : ""}
      </small>
      <p className="copy">{s.text}</p>
    </article>
  ));
}

function CatchUp({ participation: p, host, people }) {
  const [draft, set] = useState(null);
  const [busy, wait] = useState(false);
  if (!host && !p.summaries.length) return null;
  async function write() {
    wait(true);
    const answer = await p.rest("/summary", "POST", { draft: true });
    if (answer) set({ text: answer.text, audience: "" });
    wait(false);
  }
  async function share(e) {
    e.preventDefault();
    wait(true);
    if (await p.rest("/summary", "POST", { text: draft.text, audience: draft.audience || null })) set(null);
    wait(false);
  }
  return (
    <section className="group">
      <h4>Catch-up</h4>
      <CatchUps summaries={p.summaries.slice(-3)} people={host ? people : null} />
      {host && (draft ? (
        <form className="askForm bare" onSubmit={share}>
          <label>
            Check it before sharing
            <textarea autoFocus rows={5} required maxLength={2000} value={draft.text} placeholder="What should people know?"
              onChange={(e) => set({ ...draft, text: e.target.value })} />
          </label>
          <label>
            Share with
            <select value={draft.audience} onChange={(e) => set({ ...draft, audience: e.target.value })}>
              <option value="">Everyone, and people who join later</option>
              {people.map((q) => (
                <option key={q.userId} value={q.userId}>
                  Only {q.userName}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <button type="button" onClick={() => set(null)}>
              Cancel
            </button>
            <button className="blue" disabled={busy || !draft.text.trim()}>
              Share catch-up
            </button>
          </div>
        </form>
      ) : (
        <>
          {!p.summaries.length && <p>A short text made from the decisions and tasks above. Nobody sees it until you share it.</p>}
          <button className="quietAction" disabled={busy} onClick={write}>
            Write a catch-up
          </button>
        </>
      ))}
    </section>
  );
}

function QuickCheck({ checkpoint, act }) {
  const [question, write] = useState("");
  const [busy, wait] = useState(false);
  return (
    <section className="group">
      <h4>Quick check</h4>
      {checkpoint?.clear !== undefined && (
        <p>
          <span className="copy">{checkpoint.question}</span> <strong>{checkpoint.clear} clear</strong>,{" "}
          <strong>{checkpoint.questions} with a question</strong>
        </p>
      )}
      <form className="inlineForm" onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        if (await act("checkpoint", { question })) write("");
        wait(false);
      }}>
        <input aria-label="Quick check for everyone" maxLength={300} placeholder="Is the new plan clear?" value={question} onChange={(e) => write(e.target.value)} />
        <button disabled={busy || !question.trim()}>Ask all</button>
      </form>
      <small>Replying is optional. You see how many, not who.</small>
    </section>
  );
}

export default function PlanPanel({ participation: p, host = false, people = [] }) {
  return (
    <>
      <Topic topics={p.topics} host={host} act={p.act} />
      <DecisionLog decisions={p.decisions} host={host} act={p.act} />
      <Tasks actions={p.actions} userId={p.userId} act={p.act} {...{ host, people }} />
      <CatchUp participation={p} {...{ host, people }} />
      {host && <QuickCheck checkpoint={p.checkpoint} act={p.act} />}
    </>
  );
}
