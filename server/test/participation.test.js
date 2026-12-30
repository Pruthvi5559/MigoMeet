import test from "node:test";
import assert from "node:assert/strict";
import { classify, decide } from "../services/participationRules.js";

const asked = { spoken: false, evidence: { ack: "t", shown: "t" } };

test("silence counts only after confirmed delivery", () => {
  assert.deepEqual(decide(asked), { state: "no_response" });
  assert.deepEqual(decide({ evidence: {} }), { state: "unreachable", reason: "not_received" });
  assert.deepEqual(decide({ evidence: { ack: "t" } }), { state: "uncertain", reason: "not_shown" });
  assert.deepEqual(decide({ evidence: { ...asked.evidence, dropped: "t" } }), {
    state: "uncertain",
    reason: "dropped",
  });
});

test("a spoken question also needs clear audio", () => {
  const spoken = (audio) => decide({ spoken: true, evidence: { ...asked.evidence, ...audio } });
  // The report's worked examples: 0.98 on a good network, 0.60 on a lossy one.
  assert.equal(spoken({ audio: 0.98 }).state, "no_response");
  assert.deepEqual(spoken({ audio: 0.6 }), { state: "uncertain", reason: "audio" });
  assert.deepEqual(spoken({ audio: null }), { state: "uncertain", reason: "audio" });
  assert.deepEqual(spoken({}), { state: "uncertain", reason: "audio" });
});

test("replies are described without judging the person", () => {
  const question = "which database should we use and why?";
  const cases = {
    "Yes, sure.": "acknowledged",
    "ok 👍": "acknowledged",
    "PostgreSQL, because our tables are linked.": "reasoned",
    "Can you repeat the requirements?": "clarification",
    "sorry, didn't catch that": "clarification",
    PostgreSQL: "answered",
  };
  for (const [text, label] of Object.entries(cases)) assert.equal(classify(text, { question }), label, text);
});

test("yes answers a yes/no question but not a request", () => {
  assert.equal(classify("Yes", { question: "did you finish the login page?" }), "answered");
  assert.equal(classify("Yes", { question: "is the build green" }), "answered");
  assert.equal(classify("Yes", { question: "can you pick a database?" }), "acknowledged");
});

test("a task needs a read-back, not just okay", () => {
  const task = { kind: "task", question: "Login bug, due Friday" };
  assert.equal(classify("Okay", task), "acknowledged");
  assert.equal(classify("Login bug, Friday", task), "readback");
  assert.equal(classify("Which login bug?", task), "clarification");
});
