import { useState } from "react";
import { Avatar } from "../UI";
import { delegateLabel, roles, situation } from "../../lib/participation";

function Person({ person, state, role, missed, assign, ask, review }) {
  const [work, write] = useState(role?.responsibility ?? "");
  const { tone, title, detail } = situation(state);
  const save = (change) => assign({ userId: person.userId, role: role?.role ?? "contributor", responsibility: work.trim(), ...change });
  return (
    <article className="person" data-tone={tone}>
      <header>
        <Avatar name={person.userName} image={person.image} />
        <div>
          <strong className="copy">{person.userName}</strong>
          <span className="status">{title}</span>
        </div>
      </header>
      <p>{[detail, person.delegate && `${delegateLabel(person.delegate)}, as they declared.`].filter(Boolean).join(" ")}</p>
      <div className="assign">
        <label>
          Role
          <select aria-label={"Role of " + person.userName} value={role?.role ?? "contributor"} onChange={(e) => save({ role: e.target.value })}>
            {Object.entries(roles).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Working on
          <input aria-label={"What " + person.userName + " works on"} maxLength={80} placeholder="Database migration" value={work}
            onChange={(e) => write(e.target.value)} onBlur={() => work.trim() !== (role?.responsibility ?? "") && save()}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
        </label>
      </div>
      <div className="row flow">
        <button className="quietAction" onClick={ask}>
          Ask a question
        </button>
        {missed > 0 && (
          <button className="quietAction" onClick={review}>
            See what happened
          </button>
        )}
      </div>
    </article>
  );
}

export default function PeoplePanel({ participation: p, people, ask, review }) {
  return (
    <>
      <p>
        {people.length
          ? "Only you see this list. Each person sees their own status. It is not a score, and staying quiet is fine."
          : "People appear here when they join."}
      </p>
      {people.map((person) => {
        const state = p.states.find((s) => s.userId === person.userId);
        const role = p.roles.find((r) => r.userId === person.userId);
        return (
          <Person key={person.userId} {...{ person, state, role }} missed={state?.missed ?? 0} assign={(data) => p.rest("/roles", "PUT", { roles: [data] })}
            ask={() => ask(person.userId)} review={() => review(person.userId)} />
        );
      })}
    </>
  );
}
