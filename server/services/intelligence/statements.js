import { plain } from "./questions.js";

const moving = /\b(export(ing|ed)?|migrat\w*|import(ing|ed)?|mov(e|ing|ed)|convert\w*|cop(y|ying|ied)|archiv\w*|backup|back up|backing up|old|legacy|previous(ly)?|former(ly)?|existing|instead of|no longer|not using|rather than|remov\w*|delet\w*|decommission\w*|retir\w*|replac\w*)\b/;
const proposing = /\b(should we|could we|can we|what about|how about|prefer|propos\w*|suggest\w*|reconsider|go back to|switch back|going back to|think we should|better if we|why not|let's)\b/;
const planning = /\b(i'll|i will|we'll|we will|going to|gonna|let me|start\w*|set up|setting up|setup|implement\w*|us(e|ing)|build\w*|install\w*|work(ing)? on|deploy\w*|connect\w*|writ(e|ing))\b/;

export function byTopic(decisions) {
  const topics = new Map();
  for (const decision of decisions) {
    const key = decision.topicId ?? plain(decision.topic);
    topics.set(key, [...(topics.get(key) || []), decision]);
  }
  return [...topics.values()].map((history) => ({ current: history.at(-1), earlier: history.slice(0, -1).reverse() }));
}

// Compares a message with the history of each decision.
//   consistent  nothing to raise, or they are dealing with the old choice on purpose
//   outdated    they seem to be starting on a choice the team replaced
//   proposal    they would like to change the decision
//   unclear     the old choice came up without saying why, so nobody is prompted
export function readStatement(text, decisions) {
  const lower = String(text).toLowerCase().replace(/[’`]/g, "'");
  const message = ` ${plain(lower)} `;
  const names = (choice) => plain(choice) && message.includes(` ${plain(choice)} `);
  for (const { current, earlier } of byTopic(decisions)) {
    if (names(current.choice)) continue;
    const old = earlier.find((d) => plain(d.choice) !== plain(current.choice) && names(d.choice));
    if (!old) continue;
    // "Moving to MongoDB" heads back to the old choice. "Moving it out" does not.
    const toward = message.includes(` to ${plain(old.choice)} `);
    const verdict =
      moving.test(lower) && !toward ? "consistent" : proposing.test(lower) ? "proposal" : toward || planning.test(lower) ? "outdated" : "unclear";
    return { verdict, old: old.choice, current };
  }
  return { verdict: "consistent" };
}

// A plain catch-up from confirmed records only. The host edits and approves it.
export function draftSummary({ decisions, actions, names = {} }) {
  const topics = byTopic(decisions);
  const lines = topics.map(({ current, earlier }) => `${current.topic}: ${current.choice}${earlier.length ? ` (was ${earlier[0].choice})` : ""}.`);
  for (const a of actions.filter((a) => a.state !== "done"))
    lines.push(`${names[a.assignee] || "Unassigned"}: ${a.task}${a.due ? `, by ${a.due}` : ""}${a.state === "blocked" ? " (blocked)" : ""}.`);
  return lines.join("\n").slice(0, 2000);
}
