import { significant } from "../intelligence/questions.js";

export const modes = ["discussion", "review", "lecture", "interview", "workshop", "webinar", "brainstorm"];
export const roles = ["contributor", "owner", "presenter", "interviewee", "observer"];

// Why someone should be left alone right now, or null when asking is fine.
export function blocked(person, { now = Date.now(), gapMinutes = 10 } = {}) {
  if (person.isHost) return "host";
  if (person.role === "observer") return "observer";
  if (person.delegate === "notes") return "assistant";
  if (person.away) return "break";
  if (person.presenting || person.role === "presenter") return "presenting";
  if (person.trouble) return "trouble";
  if (person.open) return "open";
  if (person.contributed) return "contributed";
  if (person.lastPrompt && now - new Date(person.lastPrompt) < gapMinutes * 60_000) return "recent";
  return null;
}

const shares = (a, b) => {
  const words = new Set(significant(a));
  return significant(b).some((word) => words.has(word));
};

// Moments when somebody's input would help. `clear` means the link between the
// person and the topic is on record, so the host does not have to check it.
export function opportunities(trigger, { mode, people = [], actions = [], topic, decision }) {
  const open = actions.filter((a) => a.state === "open");
  const owned = (person) => open.filter((a) => a.assignee === person.userId);
  const found = [];
  const add = (person, key, question, clear, kind = "answer") =>
    found.push({ userId: person?.userId ?? null, key: `${key}:${person?.userId ?? "all"}`, question, clear, kind, topicId: topic?.id ?? null });

  if (mode === "webinar" || mode === "interview") return found;
  if (mode === "lecture") {
    if (trigger === "topic-ended") add(null, `ended:${topic.id}:${topic.startedAt}`, `Anything unclear about ${topic.name}?`, true, "checkpoint");
    return found;
  }
  if (mode === "brainstorm") {
    if (trigger === "topic-started") add(null, `started:${topic.id}:${topic.startedAt}`, `Any ideas on ${topic.name}? Chat works too.`, true, "checkpoint");
    return found;
  }
  if (mode === "workshop") {
    if (trigger !== "topic-ended") return found;
    for (const person of people) {
      const action = owned(person).find((a) => a.topicId === topic.id);
      if (action) add(person, `ended:${topic.id}:${topic.startedAt}`, `What did you end up with for “${action.task}”?`, true);
    }
    return found;
  }
  for (const person of people) {
    if (trigger === "decision") {
      const action = owned(person).find((a) => a.topicId === topic.id || shares(a.task, topic.name));
      const related = person.responsibility && (shares(person.responsibility, topic.name) || shares(person.responsibility, decision.choice));
      const work = action ? `“${action.task}”` : person.responsibility;
      if (action || related) add(person, `decision:${decision.id}`, `${topic.name} is now ${decision.choice}. Does that change anything for ${work}?`, true);
    }
    if (trigger === "topic-started" && person.responsibility) {
      const clear = shares(person.responsibility, topic.name);
      if (clear || (mode === "review" && person.role === "owner"))
        add(person, `started:${topic.id}:${topic.startedAt}`, `Is anything in ${person.responsibility} blocking ${topic.name}?`, clear);
    }
    if (trigger === "tick" && mode === "review") {
      const [action] = owned(person);
      if (action) add(person, `action:${action.id}`, `How is “${action.task}” going? Is anything blocking it?`, true, "update");
    }
  }
  return found;
}
