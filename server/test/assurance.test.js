import { test } from "node:test";
import assert from "node:assert/strict";
import { event, lifecycle, questionRoom, secondServer, sql } from "./harness.js";

const key = () => crypto.randomUUID();
const last = async (room, client = room.host) => (await room.mine(client)).at(-1);
const question = (targetId, extra) => ({ targetId, kind: "answer", question: "Any update?", ...extra });
const statusOf = async (room, userId, client = room.host) => (await room.rpc(client, "state")).states.find((s) => s.userId === userId);
async function miss(room, client, extra) {
  assert.equal(await room.rpc(room.host, "ask", question(extra.targetId, extra)), true);
  await room.deliver(client);
  await room.expire();
}

test("the reply clock starts when the question is on screen, and more time is real", async (t) => {
  const room = await questionRoom(t, "clockHost", ["asha"]);
  const { host, rpc, mine, deliver } = room;
  const [asha] = room.people;
  const op = key();
  assert.equal(await rpc(host, "ask", question("asha", { op })), true);
  assert.equal(await rpc(host, "ask", question("asha", { op })), true, "a retry is confirmed");
  assert.equal((await mine(host)).length, 1, "and sends nothing twice");
  let record = await last(room);
  assert.deepEqual([record.deadline, record.startedAt], [null, null], "no countdown before it is seen");
  const id = await deliver(asha);
  record = await last(room);
  const left = () => Math.round((Date.parse(record.deadline) - Date.parse(record.startedAt)) / 1000);
  assert.equal(left(), 120);

  // A dropped connection stops the clock. Seeing the card again restarts it in full.
  await rpc(asha, "receipt", { id, type: "dropped" });
  record = await last(room);
  assert.deepEqual([record.deadline, !!record.evidence.dropped, !!record.evidence.shown], [null, true, false]);
  await rpc(asha, "receipt", { id, type: "shown" });
  record = await last(room);
  assert.ok(record.deadline && record.evidence.shown && !record.evidence.dropped);

  // Both people see the same new time. A retried tap adds time once.
  const before = Date.parse(record.deadline);
  const told = event(host, "participation-update");
  const more = key();
  assert.equal(await rpc(asha, "extend", { id, op: more }), true);
  assert.equal(await rpc(asha, "extend", { id, op: more }), true);
  const { deadline, state, extensions } = await told;
  assert.deepEqual([state, extensions, Date.parse(deadline) - before], ["open", 1, 120_000]);
  assert.deepEqual(await last(room, asha), await last(room));
  await rpc(asha, "extend", { id });
  await rpc(asha, "extend", { id });
  assert.equal(await rpc(asha, "extend", { id }), false, "three times at most");

  // Speech is noted, but only the person or the host can call it an answer.
  assert.equal(await rpc(asha, "receipt", { id, type: "spoke" }), true);
  assert.equal((await last(room)).state, "open");
  await room.expire();
  record = await last(room);
  assert.deepEqual([record.state, record.evidence.reason], ["uncertain", "spoke"]);
  assert.equal(await rpc(host, "review", { id, action: "label", label: "answered", version: record.version - 1 }), false, "the host was looking at an old version");
  assert.equal(await rpc(host, "review", { id, action: "label", label: "answered", version: record.version }), true);
  assert.equal((await last(room, asha)).response.byHost, true);
});

test("two servers and a late receipt still give one fair outcome", async (t) => {
  const room = await questionRoom(t, "raceHost", ["bo", "cy"]);
  const { host, rpc, mine } = room;
  const [bo, cy] = room.people;
  const { state } = await secondServer(t);
  const { settle } = await import("../services/participation.js");
  const past = (id) => sql`UPDATE participation_requests SET deadline=now()-interval '1 second' WHERE id=${id}`;

  await rpc(host, "ask", question("bo"));
  const id = await room.deliver(bo);
  await past(id);
  await Promise.all([lifecycle.settle(), state.settle(), lifecycle.settle(), state.settle()]);
  const settled = await last(room);
  assert.equal(settled.events.filter((e) => e.type === "settled").length, 1);
  assert.equal((await rpc(host, "state")).interventions.length, 1, "one reminder");

  // The "dropped" receipt lands after the evidence was read but before it was saved.
  await rpc(host, "ask", question("cy"));
  const second = await room.deliver(cy);
  await past(second);
  let changed = false;
  await settle([room.roomId], {
    judged: async () => {
      if (changed) return;
      changed = true;
      await rpc(cy, "receipt", { id: second, type: "dropped" });
    },
  });
  assert.equal((await mine(cy)).at(-1).state, "open", "the stale judgement was thrown away");
  await sql`UPDATE participation_requests SET deliver_by=now()-interval '1 second' WHERE id=${second}`;
  await lifecycle.settle();
  const [record] = await mine(cy);
  assert.deepEqual([record.state, record.evidence.reason], ["uncertain", "dropped"]);
});

test("help comes before review, and a review can be explained, answered or dismissed", async (t) => {
  const room = await questionRoom(t, "reviewHost", ["dev", "bystander2"]);
  const { host, rpc, mine, rest } = room;
  const [dev, bystander] = room.people;
  const leaked = [];
  for (const name of ["participation-nudge", "participation-status", "host-review-required", "context-reminder", "catchup-ready", "participation-update"])
    bystander.on(name, (data) => leaked.push([name, data]));
  const reviews = [];
  host.on("host-review-required", (state) => reviews.push(state));

  const reminder = event(dev, "participation-nudge");
  await miss(room, dev, { targetId: "dev" });
  assert.deepEqual([(await reminder).kind, (await statusOf(room, "dev")).status], ["reminder", "helped"]);
  const first = (await last(room)).id;
  // Asking the same thing again belongs to the same question.
  await miss(room, dev, { targetId: "dev", retryOf: first });
  assert.equal((await statusOf(room, "dev")).missed, 1);
  await miss(room, dev, { targetId: "dev" });
  await miss(room, dev, { targetId: "dev" });
  assert.deepEqual([(await statusOf(room, "dev")).status, reviews.length], ["unresponsive", 0], "the optional check comes first");
  const check = event(dev, "verification-offer");
  assert.equal(await rpc(host, "ask", { targetId: "dev", kind: "device", seconds: 300 }), true);
  assert.equal(await rpc(dev, "device", { id: (await check).id, action: "unavailable" }), true);
  let status = await statusOf(room, "dev");
  assert.deepEqual([status.status, status.missed, reviews.length], ["review", 3, 1]);
  assert.equal((await last(room)).response.label, "unavailable");
  assert.equal((await rest("insights", "bystander2")).states.length, 0);
  assert.equal((await rest("review", "dev", { userId: "dev", action: "dismiss" })).status, 403);

  // Extra time reopens the same question, so it cannot be counted again.
  const open = (await mine(host)).findLast((r) => r.kind === "answer");
  assert.equal((await rest("review", "reviewHost", { userId: "dev", action: "extend", op: key() })).saved, true);
  assert.equal((await mine(dev)).find((r) => r.id === open.id).state, "open");
  assert.equal(await rpc(dev, "respond", { id: open.id, type: "text", text: "Sorry, it is finished" }), true);
  status = await statusOf(room, "dev", dev);
  assert.deepEqual([status.status, status.missed], ["responsive", 2]);

  const contact = event(dev, "participation-nudge");
  assert.equal((await rest("review", "reviewHost", { userId: "dev", action: "contact", op: key() })).saved, true);
  assert.equal(await rpc(bystander, "help", { id: (await contact).id, answer: "here" }), false);
  assert.equal(await rpc(dev, "help", { id: (await contact).id, answer: "here" }), true);
  assert.equal((await rest("review", "reviewHost", { userId: "dev", action: "dismiss" })).saved, true);
  assert.equal((await statusOf(room, "dev")).missed, 0);
  assert.deepEqual((await rest("insights", "reviewHost")).interventions.map((i) => [i.kind, i.resolution]),
    [["reminder", null], ["recap", null], ["contact", "here"], ["dismissed", null]]);
  assert.deepEqual(leaked, []);
});

test("a reminder about an old decision is private, once, and settled by an explanation", async (t) => {
  const room = await questionRoom(t, "contextHost", ["rahul2", "other2"]);
  const { host, rpc, say } = room;
  const [rahul, other] = room.people;
  const leaked = [];
  for (const client of [host, other]) for (const name of ["context-reminder", "participation-nudge"]) client.on(name, (d) => leaked.push(d));
  await rpc(host, "decision", { topic: "Database", choice: "MongoDB" });
  await rpc(host, "decision", { topic: "Database", choice: "PostgreSQL" });
  const reminder = event(rahul, "context-reminder");
  await say(rahul, "I will implement MongoDB");
  const note = await reminder;
  assert.deepEqual([note.detail.old, note.detail.choice, note.resolution], ["MongoDB", "PostgreSQL", null]);
  await say(rahul, "I will implement MongoDB today");
  const settled = event(rahul, "participation-nudge");
  await say(rahul, "I'm exporting the old MongoDB data");
  assert.equal((await settled).resolution, "old_data");
  assert.equal((await rpc(rahul, "state")).interventions.length, 1);
  assert.equal((await rpc(host, "state")).interventions.length, 0);
  assert.equal(await statusOf(room, "rahul2"), undefined, "a mix-up is never treated as absence");

  // Wanting to change it goes to the host as a proposal, not as a decision.
  const ask = event(rahul, "context-reminder");
  await say(rahul, "Should we go back to MongoDB?");
  const proposal = event(host, "participation-suggestion");
  assert.equal(await rpc(rahul, "help", { id: (await ask).id, answer: "suggested" }), true);
  assert.equal((await proposal).detail.choice, "MongoDB");
  assert.equal((await rpc(other, "state")).decisions.length, 2);
  assert.deepEqual(leaked, []);

  // Tasks, and a catch-up that only exists once the host approves it.
  await rpc(host, "ask", { targetId: "rahul2", kind: "task", question: "Move the users table" });
  const id = await room.deliver(rahul);
  await rpc(rahul, "respond", { id, type: "text", text: "I move the users table" });
  await rpc(host, "review", { id, action: "label", label: "confirmed" });
  const { actions } = await room.rest("context", "other2");
  assert.deepEqual([actions[0].task, actions[0].assignee, actions[0].state], ["Move the users table", "rahul2", "open"]);
  assert.equal(await rpc(other, "action", { id: actions[0].id, state: "done" }), false);
  assert.equal(await rpc(rahul, "action", { id: actions[0].id, state: "done", version: 1 }), true);
  assert.equal((await room.rest("summary", "rahul2", { draft: true })).status, 403);
  const { text } = await room.rest("summary", "contextHost", { draft: true });
  assert.equal(text, "Database: PostgreSQL (was MongoDB).");
  assert.deepEqual((await room.rest("summary", "rahul2")).summaries, []);
  const ready = event(rahul, "catchup-ready");
  assert.equal((await room.rest("summary", "contextHost", { text, audience: "rahul2" })).summary.text, text);
  assert.equal((await ready).text, text);
  assert.deepEqual((await room.rest("summary", "other2")).summaries, []);
});

test("automatic questions follow roles, breaks and the gap between prompts", async (t) => {
  const room = await questionRoom(t, "autoHost", ["shreya", "observer"]);
  const { host, rpc, rest, mine } = room;
  const [shreya, observer] = room.people;
  const flags = (client, patch) => rpc(client, "flags", patch);
  const drafts = async () => (await rpc(host, "state")).suggestions;
  assert.equal((await rest("roles", "shreya", { roles: [{ userId: "shreya", role: "owner" }] }, "PUT")).status, 403);
  const { roles } = await rest("roles", "autoHost", { roles: [
    { userId: "shreya", role: "owner", responsibility: "Database migration" }, { userId: "observer", role: "observer", responsibility: "Database" }] }, "PUT");
  assert.equal(roles.length, 2);
  assert.equal((await rest("roles", "observer")).roles.length, 1, "people see only their own role");
  assert.equal((await rest("roles", "autoHost", { roles: [{ userId: "nobody", role: "owner" }] }, "PUT")).status, 400);

  await rpc(host, "decision", { topic: "Database", choice: "MongoDB" });
  assert.deepEqual([await drafts(), await mine(shreya)], [[], []], "manual by default");
  const { policy } = await rest("policy", "autoHost");
  assert.equal((await rest("policy", "autoHost", { asking: "send", version: policy.version }, "PATCH")).policy.asking, "send");
  assert.equal((await rest("policy", "autoHost", { asking: "off", version: policy.version }, "PATCH")).status, 400, "an old tab cannot undo it");
  assert.equal((await rest("policy", "autoHost", { ai: true }, "PATCH")).status, 400, "no AI service is set up");

  for (const [patch, clear] of [[{ away: true }, { away: false }], [{ presenting: true }, { presenting: false }], [{ trouble: true }, { trouble: false }]]) {
    await flags(shreya, patch);
    await rpc(host, "decision", { topic: "Database", choice: "Choice " + Object.keys(patch) });
    assert.equal((await mine(shreya)).length, 0, "not while " + Object.keys(patch));
    await flags(shreya, clear);
  }
  await rpc(host, "decision", { topic: "Database", choice: "PostgreSQL" });
  assert.match((await mine(shreya))[0].question, /Database is now PostgreSQL/);
  assert.equal((await mine(shreya))[0].source, "auto");
  assert.equal((await mine(observer)).length, 0);
  await rpc(shreya, "respond", { id: (await mine(shreya))[0].id, type: "text", text: "It adds two days" });
  await rpc(host, "decision", { topic: "Database", choice: "SQLite" });
  assert.equal((await mine(shreya)).length, 1, "ten minutes between automatic questions");

  // A break refuses new questions unless the host insists, and stops an open one.
  await rpc(host, "ask", question("observer"));
  await flags(observer, { away: true });
  assert.equal((await last(room)).response.label, "away");
  assert.equal(await rpc(host, "ask", question("observer")), "away");
  assert.equal(await rpc(host, "ask", question("observer", { override: true })), true);

  // A checkpoint is for everyone, voluntary and counted without names.
  await rest("policy", "autoHost", { mode: "lecture" }, "PATCH");
  await rpc(host, "topic", { name: "Indexes" });
  await rpc(host, "action", { task: "List the slow queries", assignee: "shreya" });
  const plan = await rpc(host, "state");
  assert.equal(plan.actions[0].topicId, plan.topics.find((topic) => topic.name === "Indexes").id, "a task belongs to the topic it came up in");
  const prompt = event(shreya, "participation-checkpoint");
  await rpc(host, "topic", { name: null });
  const check = await prompt;
  assert.equal(check.question, "Anything unclear about Indexes?");
  const counts = event(host, "participation-checkpoint");
  assert.equal(await rpc(shreya, "checkpoint", { id: check.id, reply: "question" }), true);
  const { questions, clear, mine: _, ...others } = await counts;
  assert.deepEqual([questions, clear, JSON.stringify(others).includes("shreya")], [1, 0, false]);
});

test("camera check-ins need a yes, stay private and never count", async (t) => {
  const room = await questionRoom(t, "camHost", ["nia"]);
  const { host, rpc, rest, roomId } = room;
  const [nia] = room.people;
  const send = (name, data) => nia.timeout(5000).emitWithAck(name, { roomId, ...data });
  const observe = (status, reason) => send("presence-observation", { status, reason, op: key() });
  const stored = () => sql`SELECT evidence_data FROM participation_evidence WHERE user_id='nia' AND source='camera'`;
  const leaked = [];
  host.on("participation-nudge", (row) => leaked.push(row));
  assert.equal(await observe("away_long", "no_person"), false);
  await rest("policy", "camHost", { camera: true }, "PATCH");
  assert.equal(await observe("away_long", "no_person"), false, "allowed by the host, not yet by Nia");
  assert.equal((await rest("consent", "nia", { feature: "camera", granted: true })).consents.camera, true);
  assert.equal(await observe("unknown", "camera_off"), true);
  assert.equal(await observe("away_short", "no_person"), true);
  assert.equal((await rpc(nia, "state")).interventions.length, 0);
  const asked = event(nia, "participation-nudge");
  assert.equal(await observe("away_long", "no_person"), true);
  assert.equal((await asked).kind, "availability");
  assert.equal(await observe("away_long", "no_person"), true);
  assert.equal((await rpc(nia, "state")).interventions.length, 1);
  assert.equal(await observe("asleep", "no_person"), false);
  assert.equal(await send("presence-observation", { status: "seen", reason: "person_seen", op: key(), frame: "data:image/png" }), true);
  assert.ok((await stored()).every((row) => Object.keys(row.evidence_data).sort().join() === "reason,status"), "no picture is kept");
  assert.deepEqual([leaked, await statusOf(room, "nia")], [[], undefined]);
  await send("consent-update", { feature: "camera", granted: false });
  assert.equal((await stored()).length, 0);
  assert.equal(await observe("seen", "person_seen"), false);

  // Ending the meeting withdraws what was open and ends every permission.
  await rpc(host, "ask", question("nia"));
  const over = event(nia, "meeting-ended");
  host.emit("end-meeting", { roomId });
  await over;
  const [record] = (await rest("insights", "nia")).requests;
  assert.equal(record.state, "withdrawn");
  assert.equal((await sql`SELECT 1 FROM meeting_consents WHERE withdrawn_at IS NULL AND user_id='nia'`).length, 0);
  assert.equal((await rest("consent", "nia", { feature: "camera", granted: true })).status, 409);
});

test("the AI service is optional, limited and only ever suggests", async (t) => {
  const { createServer } = await import("node:http");
  const calls = [];
  let answer = () => ({ events: [] });
  const service = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    calls.push({ path: req.url, token: req.headers.authorization, body: JSON.parse(body) });
    const reply = answer(JSON.parse(body));
    res.writeHead(reply ? 200 : 500, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
  });
  await new Promise((resolve) => service.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, { AI_SERVICE_URL: "http://127.0.0.1:" + service.address().port, AI_SERVICE_TOKEN: "fixture-token" });
  t.after(() => {
    service.close();
    delete process.env.AI_SERVICE_URL;
    delete process.env.AI_SERVICE_TOKEN;
  });
  const room = await questionRoom(t, "aiHost", ["lee"]);
  const { host, rpc, rest, roomId } = room;
  const [lee] = room.people;
  await rest("policy", "aiHost", { speech: true, ai: true }, "PATCH");
  const say = (text) => rpc(host, "segment", { segmentId: key(), text, from: 1000, to: 0 });
  assert.equal(await say("I wonder if lee knows about the migration"), false);
  await lee.timeout(5000).emitWithAck("consent-update", { roomId, feature: "listening", granted: true });
  answer = ({ segments, people }) => ({ events: [
    { eventType: "remove_participant", sourceSegmentId: segments[0].id, targetId: people[1].id },
    { eventType: "direct_question", sourceSegmentId: segments[0].id, targetId: people.find((p) => p.name === "lee").id, topic: "Migration", question: "What do you know about the migration?" },
  ] });
  const suggestion = event(host, "participation-suggestion");
  assert.equal(await say("I wonder if lee knows about the migration"), true);
  const { detail, type } = await suggestion;
  assert.deepEqual([type, detail.targets, detail.question], ["question", ["lee"], "What do you know about the migration?"]);
  assert.equal(calls[0].token, "Bearer fixture-token");
  assert.ok([...calls[0].body.people.map((p) => p.id), calls[0].body.segments[0].speaker].every((id) => /^p\d$/.test(id)), "account ids never leave");
  assert.equal((await room.mine(lee)).length, 0, "nothing is sent without the host");
  // When the service breaks, the built-in rules and everything else carry on.
  answer = () => null;
  const direct = event(host, "participation-suggestion");
  assert.equal(await say("lee, what is left to do"), true);
  assert.equal((await direct).detail.question, "What is left to do?");
  assert.equal(await rpc(host, "ask", question("lee")), true);
});
