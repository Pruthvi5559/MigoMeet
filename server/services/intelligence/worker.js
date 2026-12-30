import { clean } from "../checks.js";

// The AI service is optional and sits outside the call. It only ever returns
// suggestions. When it is off, slow or wrong, the built-in rules still work.
const url = () => process.env.AI_SERVICE_URL || "";
export const aiReady = () => Boolean(url() && process.env.AI_SERVICE_TOKEN);

const timeout = 15_000;
const hourlyBudget = 120;
const lanes = 2;
let running = 0;
const spent = new Map();

function afford(meetingId, now = Date.now()) {
  const recent = (spent.get(meetingId) || []).filter((at) => now - at < 3_600_000);
  if (running >= lanes || recent.length >= hourlyBudget) return false;
  spent.set(meetingId, [...recent, now]);
  return true;
}

export async function callAi(meetingId, path, body) {
  if (!aiReady() || !afford(meetingId)) return null;
  running++;
  try {
    const response = await fetch(new URL(path, url()), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.AI_SERVICE_TOKEN },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(path === "/summary" ? 20_000 : timeout),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    running--;
  }
}

// Recent agreed speech, in memory only and only for two minutes. It gives the
// AI service a little context and lets a suggestion name the words behind it.
const buffers = new Map();
const keepMs = 120_000;
export function remember(meetingId, segment, now = Date.now()) {
  const kept = (buffers.get(meetingId) || []).filter((s) => now - s.at < keepMs);
  if (kept.some((s) => s.id === segment.id)) return false;
  buffers.set(meetingId, [...kept, { ...segment, at: now }].slice(-20));
  return true;
}
export const recent = (meetingId, now = Date.now()) => (buffers.get(meetingId) || []).filter((s) => now - s.at < keepMs);
export function forget(meetingId, user = null) {
  const kept = user ? recent(meetingId).filter((s) => s.userId !== user) : [];
  if (kept.length) buffers.set(meetingId, kept);
  else buffers.delete(meetingId);
  if (!user) spent.delete(meetingId);
}

const types = { direct_question: "question", decision: "decision", action_item: "task" };

// Nothing from the AI service is trusted. An event must have the right shape,
// name words that were really said and still agreed to, and name people who are here.
export function validate(event, { segments, people }) {
  const type = types[event?.eventType];
  const segment = segments.find((s) => s.id === event?.sourceSegmentId);
  if (!type || !segment) return null;
  const topic = clean(event.topic ?? "", 60) ?? "";
  if (type === "decision") {
    const choice = clean(event.choice, 160);
    return choice ? { type, segment: segment.id, detail: { choice, topic } } : null;
  }
  const targets = [event.targetId, ...(Array.isArray(event.targets) ? event.targets : [])]
    .filter((id, i, all) => typeof id === "string" && all.indexOf(id) === i);
  if (!targets.length || targets.length > 5 || !targets.every((id) => people.some((p) => p.userId === id))) return null;
  if (type === "task") {
    const [task, due] = [clean(event.task, 300), clean(event.due ?? "", 40)];
    return task && due !== null && targets.length === 1 ? { type, segment: segment.id, detail: { task, due, targets, topic } } : null;
  }
  const question = clean(event.question, 300);
  const guests = targets.filter((id) => !people.find((p) => p.userId === id).isHost);
  if (!question || guests.length !== targets.length || targets.includes(segment.userId)) return null;
  return { type, segment: segment.id, detail: { question, targets, topic } };
}
