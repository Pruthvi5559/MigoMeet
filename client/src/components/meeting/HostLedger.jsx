import { useState } from "react";
import RecordEntry from "./RecordEntry";
import Limits from "./Limits";
import { describe } from "../../lib/participation";

const labels = {
  answered: "Answered",
  reasoned: "Suggestion with a reason",
  acknowledged: "Acknowledged only",
  clarification: "Asked for clarification",
};

function AskForm({ draft, people, participation: p, close }) {
  const [form, set] = useState({ kind: "answer", question: "", spoken: false, seconds: 120, ...draft });
  const [busy, wait] = useState(false);
  const [paused, pause] = useState(null);
  // One key for this form, so pressing Send twice can never ask twice.
  const [op] = useState(() => crypto.randomUUID());
  const change = (patch) => set((old) => ({ ...old, ...patch }));
  const present = people.some((p) => p.userId === form.targetId);
  const several = draft.targets?.length > 1;
  return (
    <form
      className="askForm"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        const { targetId, kind, question, spoken, seconds, spokenAt, retryOf, suggestion } = form;
        const sent = await p.ask({ op, targetId, kind, question, spoken, seconds, spokenAt, retryOf, suggestion, override: paused === targetId });
        if (sent === true) close();
        else {
          if (sent === "away") pause(targetId);
          wait(false);
        }
      }}
    >
      <label>
        Who
        <select required value={present ? form.targetId : ""} onChange={(e) => change({ targetId: e.target.value })}>
          <option value="" disabled>
            Choose someone
          </option>
          {people.map((p) => (
            <option key={p.userId} value={p.userId}>
              {p.userName}
            </option>
          ))}
        </select>
      </label>
      {several && <small>More than one person has this first name. Check who you mean.</small>}
      <div className="segments" role="group" aria-label="Type of request">
        {[["answer", "Question"], ["update", "Update"], ["task", "Task"]].map(([kind, name]) => (
          <button type="button" key={kind} aria-pressed={form.kind === kind} onClick={() => change({ kind })}>
            {name}
          </button>
        ))}
      </div>
      <label>
        {form.kind === "task" ? "What are they taking on?" : form.kind === "update" ? "Update on what?" : "Your question"}
        <textarea rows={3} maxLength={300} required={!form.spoken} value={form.question}
          placeholder={{ answer: "Which database should we use, and why?", update: "Where is the login page?", task: "Fix the login bug by Friday" }[form.kind]}
          onChange={(e) => change({ question: e.target.value })} />
      </label>
      {form.kind === "task" && <small>They say it back in their own words, and you confirm it.</small>}
      <label className="check">
        <input type="checkbox" checked={form.spoken} onChange={(e) => change({ spoken: e.target.checked, spokenAt: e.target.checked ? p.lastSpoken() : null })} />
        I already asked this out loud
      </label>
      <label>
        Time to reply
        <select value={form.seconds} onChange={(e) => change({ seconds: Number(e.target.value) })}>
          <option value={60}>1 minute</option>
          <option value={120}>2 minutes</option>
          <option value={300}>5 minutes</option>
        </select>
      </label>
      {paused === form.targetId && <p role="status">They are on a break. You can wait until they are back.</p>}
      <div className="row">
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="blue" disabled={busy || !present}>
          {paused === form.targetId ? "Send anyway" : "Send"}
        </button>
      </div>
    </form>
  );
}

function Actions({ request: r, act, again }) {
  const [busy, wait] = useState(false);
  async function run(data) {
    wait(true);
    await act("review", { id: r.id, version: r.version, ...data });
    wait(false);
  }
  if (r.state === "open")
    return (
      <button className="quietAction" disabled={busy} onClick={() => run({ action: "withdraw" })}>
        Withdraw
      </button>
    );
  if (r.state === "withdrawn" || r.kind === "device") return null;
  const label = r.response?.label;
  return (
    <div className="row flow entryActions">
      {r.kind === "task" && label !== "confirmed" && r.response && (
        <button className="blue" disabled={busy} onClick={() => run({ action: "label", label: "confirmed" })}>
          Confirm they have it
        </button>
      )}
      {(label !== "answered" && label !== "confirmed" && label !== "reasoned") && (
        <button className="quietAction" onClick={() => again(r)}>
          Ask again
        </button>
      )}
      <select aria-label={"Change label for " + r.targetName} disabled={busy} value=""
        onChange={(e) => run({ action: "label", label: e.target.value })}>
        <option value="" disabled>
          Change label
        </option>
        {Object.entries(labels).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}

function tally(requests) {
  const counts = new Map();
  for (const r of requests) {
    const { title } = describe(r);
    counts.set(title, (counts.get(title) || 0) + 1);
  }
  return [...counts].map(([title, n]) => `${n} ${title[0].toLowerCase()}${title.slice(1)}`).join(" · ");
}

export default function HostLedger({ participation: p, people, draft, setDraft, review }) {
  const [person, filter] = useState("");
  const asked = [...new Map(p.requests.map((r) => [r.targetId, r.targetName]))];
  const list = p.requests.filter((r) => !person || r.targetId === person);
  const concerns = p.states
    .filter((s) => ["unresponsive", "review"].includes(s.status) && people.some((q) => q.userId === s.userId))
    .map((s) => ({
      targetId: s.userId,
      name: people.find((q) => q.userId === s.userId).userName,
      missed: s.missed,
      check: s.status === "unresponsive" && p.policy?.device,
      open: p.requests.some((r) => r.targetId === s.userId && r.state === "open"),
    }));
  return (
    <>
      {draft ? (
        <AskForm key={draft.key} draft={draft} people={people} participation={p} close={() => setDraft(null)} />
      ) : (
        <button className="blue wideAction" disabled={!people.length} onClick={() => setDraft({ key: "new" })}>
          Ask someone
        </button>
      )}
      {!people.length && !p.requests.length && <p>When someone joins, you can ask them a question here.</p>}
      {concerns.map((c) => (
        <section key={c.targetId} className="concern">
          <strong>
            {c.missed} delivered questions to {c.name} have no recorded reply.
          </strong>
          <span>The reason is unknown. Reminders have already been shown to them.</span>
          <div className="row flow">
            <button onClick={() => review(c.targetId)}>See what happened</button>
            {c.check && (
              <button disabled={c.open} onClick={() => p.ask({ targetId: c.targetId, kind: "device", seconds: 300 })}>
                Offer a device check
              </button>
            )}
          </div>
        </section>
      ))}
      {!!p.requests.length && (
        <>
          <div className="tally">
            <span>{tally(list)}</span>
            {asked.length > 1 && (
              <select aria-label="Show one person" value={person} onChange={(e) => filter(e.target.value)}>
                <option value="">Everyone</option>
                {asked.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {list.toReversed().map((r) => (
            <RecordEntry key={r.id} request={r} offset={p.offset}>
              <Actions request={r} act={p.act}
                again={(q) => setDraft({ key: q.id, targetId: q.targetId, kind: q.kind, question: q.question, spoken: false, retryOf: q.id })} />
            </RecordEntry>
          ))}
        </>
      )}
      <Limits />
    </>
  );
}
