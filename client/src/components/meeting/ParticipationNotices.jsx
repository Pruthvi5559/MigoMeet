import { useState } from "react";
import { X } from "lucide-react";
import { Icon } from "../UI";
import { time } from "../../utils";
import RequestCard from "./RequestCard";
import "./participation.css";

function Notice({ label, status, title, close, children, ways }) {
  return (
    <div className="askLayer">
      <section className="requestCard" aria-label={label}>
        <div className="row spread">
          <span role="status">{status}</span>
          {close && (
            <Icon label="Dismiss note" onClick={close}>
              <X size={18} />
            </Icon>
          )}
        </div>
        {title && <h2 className="copy">{title}</h2>}
        {children}
        <div className="row flow">{ways}</div>
      </section>
    </div>
  );
}

// Private help for this person. Each answer is their choice, and none is scored.
function Help({ help: h, hostName, act, close }) {
  const [busy, wait] = useState(false);
  async function answer(value) {
    wait(true);
    await act("help", { id: h.id, answer: value });
    wait(false);
  }
  const way = (value, name, blue) => (
    <button key={value} className={blue ? "blue" : ""} disabled={busy} onClick={() => answer(value)}>
      {name}
    </button>
  );
  if (h.kind === "context") {
    const { verdict, old, topic, choice, decidedAt } = h.detail;
    const proposal = verdict === "proposal";
    return (
      <Notice label="Private note" status="Only you can see this" close={close}
        title={proposal ? `${topic} is ${choice} right now.` : `The team switched to ${choice} at ${time(decidedAt)}.`}
        ways={
          proposal
            ? [way("understood", "Keep " + choice), way("suggested", `Suggest ${old} to ${hostName}`, true)]
            : [way("separate", "It’s a separate task"), way("old_data", "I’m moving old data"), way("understood", "Got it", true)]
        }>
        <p>You mentioned {old}. {proposal ? "A change needs the host to confirm it." : "What are you working on? Nothing about this counts against you."}</p>
      </Notice>
    );
  }
  const contact = h.kind === "contact";
  return (
    <Notice label="Private check-in" status={contact ? `${hostName} is checking in, just with you` : "Only you can see this"} close={close}
      title={contact ? "Is everything okay?" : "Still here?"}
      ways={[way("away", contact ? "Stepping away" : "I’m on a break"), contact && way("trouble", "Tech problem"), way("here", "I’m here", true)]}>
      <p>
        {contact
          ? `Only ${hostName} sees what you choose.`
          : `Your camera has not had you in the picture for a while. ${hostName} is not told, and nothing is counted.`}
      </p>
    </Notice>
  );
}

function Permission({ feature, hostName, consent, ai }) {
  const [busy, wait] = useState(false);
  const choose = (choices) => async () => {
    wait(true);
    await consent(choices);
    wait(false);
  };
  if (feature === "camera")
    return (
      <Notice label="Permission" status="Optional camera check-ins" title="Want a private nudge if you drift off camera?"
        ways={[
          <button key="no" disabled={busy} onClick={choose({ camera: false })}>No thanks</button>,
          <button key="yes" className="blue" disabled={busy} onClick={choose({ camera: true })}>Turn on for me</button>,
        ]}>
        <p>
          Your browser checks whether a person is in your picture. Pictures never leave this device, and {hostName} is never
          told. The first time, your browser downloads the detector from Google.
        </p>
      </Notice>
    );
  return (
    <Notice label="Permission" status={`${hostName} would like to use speech pick-up`} title="Is that okay with you?"
      ways={[
        <button key="no" disabled={busy} onClick={choose({ listening: false })}>No</button>,
        <button key="yes" disabled={busy} onClick={choose({ listening: true })}>Yes, that’s okay</button>,
        <button key="both" className="blue" disabled={busy} onClick={choose({ listening: true, microphone: true })}>Yes, and include me</button>,
      ]}>
      <p>
        It notices questions, decisions and tasks said out loud. Each browser’s own speech service turns that person’s voice
        into text. MigoMeet uses the text for up to two minutes and does not save it.
        {ai && " It is also sent to an AI service, which only makes suggestions to the host."} It works only if everyone agrees.
      </p>
    </Notice>
  );
}

function Suggestion({ row, people, participation: p, edit }) {
  const { type, detail: d } = row;
  const [topic, setTopic] = useState(d.topic || "");
  const [busy, wait] = useState(false);
  const targets = row.userId ? [row.userId] : d.targets || [];
  const target = people.find((q) => q.userId === targets[0]);
  const first = target?.userName.split(" ")[0];
  const close = () => p.dismiss(row.id);
  const use = (edits) => async () => {
    wait(true);
    await p.use(row.id, edits);
    wait(false);
  };
  const by = d.by && d.by.userId !== p.userId ? d.by.name.split(" ")[0] : null;
  if (type === "decision")
    return (
      <Notice label="Suggested decision" status={by ? `${by} may have named a decision` : "Record this as a decision?"} title={d.choice} close={close}
        ways={<button className="blue" disabled={busy || !topic.trim()} onClick={use({ topic: topic.trim() })}>Record decision</button>}>
        <label className="cardField">
          What is it about?
          <input maxLength={60} placeholder="Database" value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
      </Notice>
    );
  if (type === "task") {
    const own = targets[0] === p.userId;
    return (
      <Notice label="Suggested task" status={own ? "Keep this as your task?" : `Keep this as ${first ?? "a"}${first ? "’s" : ""} task?`} title={d.task} close={close}
        ways={<button className="blue" disabled={busy} onClick={use({})}>Add task</button>}>
        {d.due && <p>By {d.due}</p>}
      </Notice>
    );
  }
  if (type === "checkpoint")
    return (
      <Notice label="Suggested check" status="Ask everyone a quick check?" title={d.question} close={close}
        ways={<button className="blue" disabled={busy} onClick={use({})}>Ask everyone</button>}>
        <p>Replying is optional. You see how many, not who.</p>
      </Notice>
    );
  const several = targets.length > 1;
  return (
    <Notice label="Suggested question" title={d.question} close={close}
      status={several ? "More than one person has that name" : by ? `${by} asked ${first}. Keep track of the reply?` : d.by ? `Keep track of ${first}’s reply to this?` : `A question for ${first}`}
      ways={
        <>
          <button onClick={() => edit({ targetId: targets[0], targets, question: d.question, kind: d.kind ?? "answer", suggestion: row.id })}>
            {several ? "Choose who" : "Edit first"}
          </button>
          {!several && (
            <button className="blue" disabled={busy} onClick={use({})}>
              Send to {first}
            </button>
          )}
        </>
      } />
  );
}

// Everything that can appear over the meeting, one at a time, most urgent first.
export default function ParticipationNotices({ participation: p, host, hostName, rtc, people, edit, review }) {
  if (p.card && rtc.status === "Connected")
    return (
      <div className="askLayer">
        <RequestCard key={p.card.id} participation={p} {...{ hostName, rtc }} />
      </div>
    );
  if (p.help) return <Help key={p.help.id} help={p.help} hostName={hostName} act={p.act} close={() => p.close("help" + p.help.id)} />;
  if (p.quiz) {
    const answer = async (reply) => (await p.act("checkpoint", { id: p.quiz.id, reply })) && p.close("check" + p.quiz.id);
    return (
      <Notice label="Quick check" status="A quick check for everyone" title={p.quiz.question} close={() => p.close("check" + p.quiz.id)}
        ways={[
          <button key="ask" onClick={() => answer("question")}>I have a question</button>,
          <button key="ok" className="blue" onClick={() => answer("clear")}>All clear</button>,
        ]}>
        <p>Optional. {hostName} sees how many, not who.</p>
      </Notice>
    );
  }
  if (p.catchup)
    return (
      <Notice label="Catch-up" status={`A catch-up from ${hostName}`} close={() => p.close("summary" + p.catchup.id)}
        ways={<button className="blue" onClick={() => p.close("summary" + p.catchup.id)}>Got it</button>}>
        <p className="copy catchupText">{p.catchup.text}</p>
      </Notice>
    );
  if (p.askFor) return <Permission key={p.askFor} feature={p.askFor} hostName={hostName} consent={p.consent} ai={p.policy.ai} />;
  if (!host) return null;
  // Suggestions about someone who has left are skipped.
  const row = p.suggestions.findLast(({ type, userId, detail }) => {
    const who = userId ? [userId] : detail.targets || [];
    return type !== "question" || (who.length && who.every((id) => people.some((q) => q.userId === id)));
  });
  if (row) return <Suggestion key={row.id} participation={p} {...{ row, people, edit }} />;
  if (!p.review) return null;
  const { userId, version, missed } = p.review;
  const seen = () => p.close(`review${userId}:${version}`);
  const name = people.find((q) => q.userId === userId).userName.split(" ")[0];
  return (
    <Notice label="Private review" status="Only you can see this" title={`${name} may need a hand`} close={seen}
      ways={<button className="blue" onClick={() => { seen(); review(userId); }}>See what happened</button>}>
      <p>{missed} delivered questions have no reply, and reminders did not help. The reason is unknown.</p>
    </Notice>
  );
}
