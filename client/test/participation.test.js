import assert from "node:assert/strict";
import test from "node:test";
import { byTopic, describe, situation, stages, timeLeft, timeline } from "../src/lib/participation.js";
import { audioQuality, readSample, samplesAround } from "../src/lib/deliveryStats.js";
import { presenceTracker } from "../src/lib/presence.js";

test("audio quality matches the report and ignores natural silence", () => {
  const start = { total: 0, concealed: 0, silent: 0 };
  assert.equal(audioQuality(start, { total: 240000, concealed: 4800, silent: 0 }), 0.98);
  assert.equal(audioQuality(start, { total: 240000, concealed: 96000, silent: 0 }), 0.6);
  assert.equal(audioQuality(start, { total: 240000, concealed: 100000, silent: 100000 }), 1);
  assert.equal(audioQuality(start, start), null, "no audio arrived in the window");
  assert.equal(audioQuality(null, start), null);
  const report = (extra) =>
    new Map([
      ["a", { type: "candidate-pair" }],
      ["b", { type: "inbound-rtp", kind: "audio", totalSamplesReceived: 9, concealedSamples: 2, ...extra }],
    ]);
  assert.deepEqual(readSample(report({ silentConcealedSamples: 1 })), { total: 9, concealed: 2, silent: 1 });
  assert.equal(readSample(report()), null, "a browser that omits a field gives no reading");
});

const base = { kind: "answer", state: "open", evidence: {}, events: [], targetName: "Rahul", askedAt: "t0" };
test("host wording states facts and never a verdict about the person", () => {
  const text = (patch) => Object.values(describe({ ...base, ...patch })).join(" ");
  assert.match(text({ state: "responded", response: { label: "acknowledged" } }), /Acknowledged.*still open/);
  assert.match(text({ state: "responded", response: { label: "reasoned" } }), /suggestion with a reason/);
  assert.match(text({ state: "no_response" }), /No response recorded.*reason is unknown/);
  assert.match(text({ state: "unreachable", evidence: { reason: "not_received" } }), /Delivery uncertain/);
  assert.match(text({ state: "uncertain", evidence: { reason: "dropped" } }), /Delivery uncertain.*not counted/i);
  for (const state of ["no_response", "unreachable", "uncertain", "declared", "assistant"])
    assert.doesNotMatch(text({ state, response: { label: "away" } }), /absent|asleep|ignored|fake|inattentive/i);
});

test("the delivery trail shows how far a question got", () => {
  const trail = (patch) => stages({ ...base, ...patch }).map((s) => [s.label, s.state]);
  assert.deepEqual(trail({ state: "uncertain", evidence: { ack: "t1" } }), [
    ["Asked", "done"],
    ["Delivered", "done"],
    ["On screen", "missing"],
    ["Replied", "missing"],
  ]);
  assert.deepEqual(trail({ spoken: true, evidence: { ack: "t1", shown: "t2", audio: 0.6 } })[3], ["Clear audio", "missing"]);
  assert.deepEqual(trail({ evidence: { ack: "t1" } })[2], ["On screen", "waiting"]);
});

test("a spoken question is matched to the seconds it was spoken in", () => {
  const samples = [0, 2, 4, 6, 8].map((n) => ({ at: n * 1000, total: n * 48000, concealed: n >= 6 ? 48000 : 0, silent: 0 }));
  const clear = (from, to) => audioQuality(...samplesAround(samples, from, to));
  assert.equal(clear(500, 3500), 1, "trouble after the question does not matter");
  assert.equal(clear(4100, 5900), 0.5, "trouble during it does");
  assert.equal(clear(-500, 3000), null, "asked before measuring began");
  assert.equal(clear(5000, 9000), null, "not measured to the end");
  assert.equal(clear(NaN, NaN), null);
});

test("camera check-ins are slow, cautious and reset when unsure", () => {
  const run = (steps) => {
    const see = presenceTracker();
    return steps.map(([seen, at]) => see(seen, at * 1000)?.status).filter(Boolean);
  };
  const every = (seen, from, to) => Array.from({ length: (to - from) / 2 }, (_, i) => [seen, from + i * 2]);
  assert.deepEqual(run(every("person", 0, 200)), ["seen"], "only changes are sent");
  assert.deepEqual(run([...every("person", 0, 10), ...every("no_person", 10, 38)]), ["seen"]);
  assert.deepEqual(run([...every("person", 0, 10), ...every("no_person", 10, 110), ["person", 110]]), ["seen", "away_short", "away_long", "seen"]);
  assert.deepEqual(run([...every("no_person", 0, 60), ...every("camera_off", 60, 100), ...every("no_person", 100, 128)]), ["away_short", "unknown"], "a camera turned off is never absence");
  assert.deepEqual(run([["no_person", 0], ["no_person", 95]]), [], "a sleeping laptop proves nothing");
});

test("every situation has a reason and staying quiet is never a problem", () => {
  assert.equal(situation(undefined).title, "Listening");
  for (const reason of ["quiet", "observer", "open", "break", "assistant", "asked", "replied", "reminder", "recap", "missed", "exhausted", "trouble", "disputed", "delivery"])
    assert.doesNotMatch(Object.values(situation({ reason })).join(" "), /absent|asleep|ignor|fake|inattentive|undefined/i, reason);
  assert.match(situation({ reason: "exhausted" }).detail, /reason is unknown/);
});

test("the clock follows the server and never goes below zero", () => {
  const deadline = "2026-01-01T10:02:00Z";
  assert.deepEqual(timeLeft(deadline, Date.parse("2026-01-01T10:00:55Z")), { seconds: 65, text: "1:05" });
  assert.equal(timeLeft(deadline, Date.parse("2026-01-01T11:00:00Z")).text, "0:00");
});

test("a review shows questions and offered help in order, for one person", () => {
  const asked = (id, targetId, at, patch) => ({ ...base, id, targetId, askedAt: at, question: "Q" + id, ...patch });
  const list = timeline("r", [
    asked(1, "r", "2026-01-01T10:00:00Z", { state: "no_response" }),
    asked(2, "x", "2026-01-01T10:01:00Z", { state: "no_response" }),
    asked(3, "r", "2026-01-01T10:09:00Z", { state: "no_response", note: "I answered in chat" }),
  ], [
    { id: 5, userId: "r", kind: "reminder", at: "2026-01-01T10:03:00Z" },
    { id: 6, userId: "r", kind: "context", at: "2026-01-01T10:04:00Z" },
  ]);
  assert.deepEqual(list.map((e) => e.title), ["Q1", "Private reminder shown", "Q3"]);
  assert.match(list[2].detail, /I answered in chat/);
});

test("decisions are grouped by topic, however it is written", () => {
  const [group] = byTopic([{ id: 1, topic: "Database", choice: "MongoDB" }, { id: 2, topic: "database ", choice: "PostgreSQL" }]);
  assert.deepEqual([group.current.choice, group.earlier.map((d) => d.choice)], ["PostgreSQL", ["MongoDB"]]);
});
