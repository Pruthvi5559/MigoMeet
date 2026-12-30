import { useState } from "react";
import { X } from "lucide-react";
import { Icon } from "../UI";
import HostLedger from "./HostLedger";
import MyRecord from "./MyRecord";
import PeoplePanel from "./PeoplePanel";
import PlanPanel from "./PlanPanel";
import PrivacyPanel from "./PrivacyPanel";
import SettingsPanel from "./SettingsPanel";
import "./participation.css";

export default function QuestionsPanel({ participation: p, host, hostName, people, rtc, draft, setDraft, review, onClose }) {
  const [tab, show] = useState("Questions");
  const views = host
    ? {
        Questions: () => <HostLedger participation={p} {...{ people, draft, setDraft, review }} />,
        Plan: () => <PlanPanel participation={p} host people={people} />,
        People: () => <PeoplePanel participation={p} {...{ people, review }} ask={(targetId) => { setDraft({ key: targetId, targetId }); show("Questions"); }} />,
        Settings: () => <SettingsPanel participation={p} />,
      }
    : {
        Questions: () => <MyRecord participation={p} hostName={hostName} />,
        Plan: () => <PlanPanel participation={p} />,
        Privacy: () => <PrivacyPanel participation={p} {...{ hostName, rtc }} />,
      };
  // Asking from somewhere else always lands on the form.
  const [asked, setAsked] = useState(draft?.key);
  if (draft?.key !== asked) {
    setAsked(draft?.key);
    if (draft) show("Questions");
  }
  return (
    <aside className="chat questions" aria-label="Questions and decisions">
      <div className="row spread">
        <h3>{host ? "Questions" : "Your record"}</h3>
        <Icon label="Close questions" onClick={onClose}>
          <X />
        </Icon>
      </div>
      <div className="segments" role="group" aria-label="Show">
        {Object.keys(views).map((name) => (
          <button key={name} aria-pressed={tab === name} onClick={() => show(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="msgs">
        {p.failed && <p role="alert">Reconnecting to the record…</p>}
        {views[tab]()}
      </div>
    </aside>
  );
}
