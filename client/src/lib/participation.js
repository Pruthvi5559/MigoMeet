const words = (text) => [...text.matchAll(/[\p{L}\p{N}']+/gu)];
const plain = (text) => words(text.toLowerCase()).map(([word]) => word).join(" ");

export function byTopic(decisions) {
  const topics = new Map();
  for (const decision of decisions) {
    const key = plain(decision.topic);
    topics.set(key, [...(topics.get(key) || []), decision]);
  }
  return [...topics.values()].map((history) => ({ current: history.at(-1), earlier: history.slice(0, -1).reverse() }));
}

export const kinds = { answer: "Question", update: "Update", task: "Task", device: "Device check" };

const replies = {
  acknowledged: ["Acknowledged", "The question is still open."],
  reasoned: ["Answered", "A suggestion with a reason."],
  clarification: ["Asked for clarification", "Asking for help counts as a reply."],
  answered: ["Answered", ""],
  readback: ["Said it back", "Confirm it if they have it right."],
  confirmed: ["Confirmed", "The task was said back correctly."],
  spoke: ["Answered out loud", "What they said is not recorded or judged."],
  device: ["Device unlock confirmed", "Someone unlocked their device at that moment. It does not show who."],
  declined: ["Chose not to confirm", "The device check is optional and this is not held against anyone."],
  unavailable: ["Device check not available", "Their device or browser could not do it. This is not held against anyone."],
  technical: ["Reported a technical problem", "This counts as a reply."],
  away: ["Stepped away", "They said so. This counts as a reply."],
};
const doubts = {
  not_received: "It did not reach their device.",
  not_shown: "It reached their device but may not have been on screen.",
  audio: "The audio may not have been clear on their side.",
  dropped: "Their connection dropped while it was open.",
  spoke: "They spoke while it was open. Only they or you can say if that was the answer.",
};

// The host and the person asked see these same words.
export function describe({ kind, state, evidence, response, targetName }) {
  if (state === "open")
    return { tone: "waiting", title: "Waiting for a reply", detail: evidence.shown ? "" : "The reply time starts once it is on their screen." };
  if (state === "withdrawn") return { tone: "muted", title: "Withdrawn", detail: "Not counted." };
  if (state === "no_response")
    return kind === "device"
      ? { tone: "muted", title: "Not confirmed", detail: "The device check is optional. The reason is unknown." }
      : { tone: "quiet", title: "No response recorded", detail: "The reason is unknown." };
  if (state === "unreachable" || state === "uncertain")
    return {
      tone: "doubt",
      title: "Delivery uncertain",
      detail: (doubts[evidence.reason] || "Delivery could not be confirmed.") + " Not counted as a missed reply.",
    };
  if (state === "assistant")
    return { tone: "doubt", title: "AI assistant replied", detail: `${targetName} has not replied in person.` };
  const [title, detail] = replies[response?.label] || replies.answered;
  if (response?.label === "device" && response.method === "new")
    return { tone: "good", title: "New passkey created", detail: "It was set up just now, so it shows less than one used before." };
  return { tone: response?.label === "acknowledged" ? "waiting" : "good", title, detail };
}

export function stages({ state, spoken, evidence, events, askedAt }) {
  const replied = events.findLast((e) => e.type === "replied")?.at;
  const pending = state === "open" ? "waiting" : "missing";
  const mark = (label, at) => ({ label, at, state: at ? "done" : pending });
  const audio = evidence.audio === undefined ? pending : evidence.audio >= 0.9 ? "done" : "missing";
  return [
    mark("Asked", askedAt),
    mark("Delivered", evidence.ack),
    mark("On screen", evidence.shown),
    ...(spoken ? [{ label: "Clear audio", state: audio }] : []),
    mark("Replied", replied),
  ];
}

// One person's current situation. The host and that person read the same words.
const situations = {
  quiet: ["quiet", "Listening", "Nothing is waiting. Staying quiet is fine."],
  observer: ["quiet", "Observing", "Not expected to speak."],
  open: ["waiting", "Has a question", "Waiting for a reply."],
  break: ["quiet", "On a break", "Questions are paused."],
  assistant: ["doubt", "AI representative", "The latest reply came from an assistant."],
  asked: ["good", "Asked for clarification", "A clearer question would help."],
  replied: ["good", "Replied", ""],
  reminder: ["quiet", "Reminder shown", "One question has no reply yet."],
  recap: ["quiet", "Recap offered", "Two questions have no reply yet."],
  missed: ["doubt", "No recorded replies", "Offer the optional device check, or get in touch."],
  exhausted: ["doubt", "Worth a private check-in", "Reminders did not help. The reason is unknown."],
  trouble: ["doubt", "Connection trouble", "Nothing is counted."],
  disputed: ["doubt", "Record corrected", "They say a reply was missed. That entry is not counted."],
  delivery: ["doubt", "Delivery uncertain", "The latest question may not have reached them."],
};
export function situation(state) {
  const [tone, title, detail] = situations[state?.reason] || situations.quiet;
  return { tone, title, detail };
}

export const delegates = {
  assisted: ["AI-assisted", "I reply, with help from AI"],
  notes: ["AI note taker", "An AI is taking notes for me"],
  representative: ["AI representative", "An AI assistant answers for me"],
};
export const delegateLabel = (value) => delegates[value]?.[0] ?? (value ? delegates.representative[0] : "");

export const modes = {
  discussion: ["Discussion", "People are asked when a decision affects their work."],
  review: ["Project review", "Owners are asked how their open tasks are going."],
  lecture: ["Lecture", "One optional check for everyone after each topic."],
  interview: ["Interview", "The interviewee’s questions are tracked. Nothing else interrupts."],
  workshop: ["Workshop", "People are asked once a topic has been covered."],
  webinar: ["Webinar", "Nobody is asked automatically."],
  brainstorm: ["Brainstorm", "Ideas are invited from everyone, never one person."],
};
export const roles = { contributor: "Contributor", owner: "Owner", presenter: "Presenter", interviewee: "Interviewee", observer: "Observer" };

export function timeLeft(deadline, now) {
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  return { seconds, text: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` };
}

// Everything a host should see before deciding what to do about a concern.
const offered = {
  reminder: "Private reminder shown",
  recap: "Private recap offered",
  contact: "You checked in privately",
  dismissed: "You dismissed the concern",
};
const outcomes = { replied: "They replied", here: "“I’m here”", trouble: "“I have a technical problem”", away: "“I’m stepping away”" };
export function timeline(userId, requests, helps) {
  return [
    ...requests.filter((r) => r.targetId === userId && r.state !== "withdrawn").map((r) => {
      const { title, detail } = describe(r);
      return { id: "r" + r.id, at: r.askedAt, title: r.question || kinds[r.kind], detail: [title, r.note ? `Their correction: ${r.note}` : detail].filter(Boolean).join(". ").replace("..", ".") };
    }),
    ...helps.filter((h) => h.userId === userId && offered[h.kind]).map((h) => ({ id: "h" + h.id, at: h.at, title: offered[h.kind], detail: outcomes[h.resolution] || "" })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
