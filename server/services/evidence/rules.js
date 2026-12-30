// Pure rules for one person's current situation. Every result carries the
// reason behind it. There is no score, and silence alone never changes anything.

export const missedLimit = 3;

// Only a fairly delivered question with no reply counts, and only until it is
// answered, corrected by the person or dismissed by the host.
export const counts = (r) => r.state === "no_response" && r.counted && !r.note && r.kind !== "device";

// `requests` holds the newest entry of each question, oldest first. Asking the
// same thing again adds to its thread, so a retry never counts twice.
export function assess({ requests = [], away = false, trouble = false, observer = false, helped = false }) {
  const missed = requests.filter(counts).length;
  const asked = requests.filter((r) => r.kind !== "device" && r.state !== "withdrawn");
  const last = asked.at(-1);
  const result = (status, reason) => ({ status, reason, missed });
  if (away) return result("away", "break");
  if (trouble || last?.label === "technical") return result("uncertain", "trouble");
  if (last?.state === "no_response" && last.note) return result("uncertain", "disputed");
  if (["uncertain", "unreachable"].includes(last?.state)) return result("uncertain", "delivery");
  if (last?.state === "open") return result("waiting", "open");
  if (last?.state === "assistant") return result("delegate", "assistant");
  if (last?.label === "clarification") return result("clarify", "asked");
  if (last?.state === "responded") return result("responsive", "replied");
  if (missed >= missedLimit) return helped ? result("review", "exhausted") : result("unresponsive", "missed");
  if (missed) return result("helped", missed === 1 ? "reminder" : "recap");
  return result("listening", observer ? "observer" : "quiet");
}
