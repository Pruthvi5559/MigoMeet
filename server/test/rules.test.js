import test from "node:test";
import assert from "node:assert/strict";
import { decide } from "../services/participationRules.js";
import { assess } from "../services/evidence/rules.js";
import { blocked, opportunities } from "../services/automation/rules.js";
import { spotCommitment, spotDecision, spotOpenQuestion, spotQuestion } from "../services/intelligence/questions.js";
import { draftSummary, readStatement } from "../services/intelligence/statements.js";
import { forget, recent, remember, validate } from "../services/intelligence/worker.js";

const people = [
  { userId: "r", userName: "Rahul Sharma" },
  { userId: "p", userName: "Priya N" },
  { userId: "p2", userName: "Priya K" },
  { userId: "w", userName: "Will Smith" },
];
const spot = (text) => spotQuestion(text, people);

test("speaking while a question was open is neither an answer nor a miss", () => {
  const evidence = { ack: "t", shown: "t", spoke: "t" };
  assert.deepEqual(decide({ evidence }), { state: "uncertain", reason: "spoke" });
});

test("direct questions are picked up from typed and unpunctuated speech", () => {
  assert.deepEqual(spot("Rahul, which database should we use and why?"), { targets: ["r"], question: "Which database should we use and why?" });
  assert.deepEqual(spot("okay lets move on rahul which database should we use"), { targets: ["r"], question: "Which database should we use?" });
  assert.deepEqual(spot("What do you think, Rahul?"), { targets: ["r"], question: "What do you think?" });
  assert.equal(spot("Rahul can you share your update").question, "Can you share your update?");
  assert.deepEqual(spot("rahull what is left").targets, ["r"], "one letter off in a transcript");
  assert.deepEqual(spot("Priya, are the slides ready?").targets, ["p", "p2"], "a shared name is left for the host");
  for (const text of ["Rahul finished the login page.", "I spoke to Rahul yesterday", "Will you all be here tomorrow?", "Which database should we use?", "Thanks Rahul!", ""])
    assert.equal(spot(text), null, text);
  assert.equal(spotOpenQuestion("Thanks. What was the hardest part of that project?"), "What was the hardest part of that project?");
  assert.equal(spotOpenQuestion("That sounds hard."), null);
});

test("decisions and commitments are only suggested when the words are clear", () => {
  assert.deepEqual(spotDecision("Okay, let's go with PostgreSQL for the database."), { choice: "PostgreSQL", topic: "database" });
  assert.deepEqual(spotDecision("We’ve decided on Render"), { choice: "Render", topic: "" });
  for (const text of ["Should we go with PostgreSQL?", "I like PostgreSQL", "Let's use the next hour to talk through every one of the open tickets"])
    assert.equal(spotDecision(text), null, text);
  assert.deepEqual(spotCommitment("I'll fix the login bug by Friday."), { task: "Fix the login bug", due: "Friday" });
  assert.equal(spotCommitment("I'll fix the login bug"), null);
});

const decisions = [
  { id: "1", topicId: "1", topic: "Database", choice: "MongoDB", at: "2026-01-01T10:00:00Z" },
  { id: "2", topicId: "2", topic: "Hosting", choice: "Render", at: "2026-01-01T10:05:00Z" },
  { id: "3", topicId: "1", topic: "Database", choice: "PostgreSQL", at: "2026-01-01T10:20:00Z" },
];
test("a migration is told apart from an outdated plan", () => {
  const verdict = (text, list = decisions) => readStatement(text, list).verdict;
  for (const [text, expected] of Object.entries({
    "I will implement MongoDB next": "outdated",
    "I'll start setting up MongoDB.": "outdated",
    "Moving everything to MongoDB today": "outdated",
    "I'm exporting the old MongoDB data": "consistent",
    "Migrating our users out of MongoDB": "consistent",
    "Moving data from MongoDB to PostgreSQL": "consistent",
    "Should we go back to MongoDB?": "proposal",
    "MongoDB was fine": "unclear",
    "Render is slow today": "consistent",
    "I like mongodbish names": "consistent",
  })) assert.equal(verdict(text), expected, text);
  assert.equal(readStatement("I will implement MongoDB next", decisions).current.choice, "PostgreSQL");
  const back = [...decisions, { id: "4", topicId: "1", topic: "Database", choice: "MongoDB", at: "2026-01-01T10:30:00Z" }];
  assert.equal(verdict("I'll set up MongoDB", back), "consistent", "the team switched back");
});

test("a catch-up is written from confirmed records only", () => {
  const actions = [{ task: "Move the users table", assignee: "r", due: "Friday", state: "open" }, { task: "Old", assignee: "r", state: "done" }];
  assert.equal(draftSummary({ decisions, actions, names: { r: "Rahul" } }),
    "Database: PostgreSQL (was MongoDB).\nHosting: Render.\nRahul: Move the users table, by Friday.");
});

const miss = (extra) => ({ kind: "answer", state: "no_response", counted: true, ...extra });
test("each status names its reason and silence is only ever listening", () => {
  const status = (facts) => { const { status, reason, missed } = assess(facts); return [status, reason, missed]; };
  assert.deepEqual(status({}), ["listening", "quiet", 0]);
  assert.deepEqual(status({ observer: true }), ["listening", "observer", 0]);
  assert.deepEqual(status({ requests: [miss()] }), ["helped", "reminder", 1]);
  assert.deepEqual(status({ requests: [miss(), miss()] }), ["helped", "recap", 2]);
  const three = [miss(), miss(), miss()];
  assert.deepEqual(status({ requests: three }), ["unresponsive", "missed", 3]);
  assert.deepEqual(status({ requests: three, helped: true }), ["review", "exhausted", 3]);
  assert.deepEqual(status({ requests: three, helped: true, away: true }), ["away", "break", 3], "a break pauses everything");
  assert.deepEqual(status({ requests: three, helped: true, trouble: true }), ["uncertain", "trouble", 3]);
  assert.deepEqual(status({ requests: [miss(), miss(), miss({ note: "I answered" })] }), ["uncertain", "disputed", 2]);
  assert.deepEqual(status({ requests: [...three, { state: "uncertain" }], helped: true }), ["uncertain", "delivery", 3]);
  assert.deepEqual(status({ requests: [...three, { state: "responded", label: "answered" }], helped: true }), ["responsive", "replied", 3]);
  assert.deepEqual(status({ requests: [{ state: "assistant" }] }), ["delegate", "assistant", 0]);
  assert.deepEqual(status({ requests: [{ state: "responded", label: "clarification" }] }), ["clarify", "asked", 0]);
  assert.deepEqual(status({ requests: [miss({ counted: false })] }), ["listening", "quiet", 0], "the host dismissed it");
  assert.deepEqual(status({ requests: [miss({ kind: "device" })] }), ["listening", "quiet", 0]);
});

test("nobody is prompted on a break, while presenting, in trouble or twice in a row", () => {
  const now = Date.parse("2026-01-01T10:00:00Z");
  const why = (person) => blocked(person, { now, gapMinutes: 10 });
  assert.equal(why({}), null);
  assert.equal(why({ lastPrompt: "2026-01-01T09:51:00Z" }), "recent");
  assert.equal(why({ lastPrompt: "2026-01-01T09:49:00Z" }), null);
  for (const [person, reason] of [[{ away: true }, "break"], [{ presenting: true }, "presenting"], [{ trouble: true }, "trouble"],
    [{ open: true }, "open"], [{ contributed: true }, "contributed"], [{ role: "observer" }, "observer"], [{ delegate: "notes" }, "assistant"], [{ isHost: true }, "host"]])
    assert.equal(why(person), reason);
});

test("the meeting type decides who is asked, and when", () => {
  const team = [{ userId: "shreya", role: "owner", responsibility: "Database migration" }, { userId: "omar", responsibility: "API" }, { userId: "eve", role: "observer", responsibility: "" }];
  const actions = [{ id: "7", assignee: "shreya", task: "Move the users table", state: "open", topicId: "1" }];
  const run = (trigger, mode, topic, decision) => opportunities(trigger, { mode, people: team, actions, topic, decision });
  const database = { id: "1", name: "Database", startedAt: "t" };
  const [asked, ...rest] = run("decision", "discussion", database, { id: "3", choice: "PostgreSQL" });
  assert.deepEqual([asked.userId, asked.clear, rest.length], ["shreya", true, 0]);
  assert.match(asked.question, /Database is now PostgreSQL\. Does that change anything for “Move the users table”\?/);
  const deployment = { id: "2", name: "Deployment", startedAt: "t" };
  const unclear = run("topic-started", "review", deployment);
  assert.deepEqual(unclear.map((o) => [o.userId, o.clear]), [["shreya", false]], "an unclear link is left to the host");
  assert.equal(run("topic-started", "discussion", deployment).length, 0);
  assert.equal(run("tick", "review")[0].question, "How is “Move the users table” going? Is anything blocking it?");
  assert.deepEqual(run("topic-ended", "lecture", database).map((o) => [o.userId, o.kind]), [[null, "checkpoint"]]);
  assert.equal(run("topic-started", "lecture", database).length, 0);
  assert.equal(run("topic-started", "brainstorm", database)[0].userId, null);
  assert.equal(run("topic-ended", "workshop", database)[0].userId, "shreya");
  for (const trigger of ["decision", "topic-started", "topic-ended", "tick"])
    assert.deepEqual(run(trigger, "webinar", database, { id: "3", choice: "x" }), []);
});

test("the AI service can only suggest things about words that were said", () => {
  const segments = [{ id: "seg_37", userId: "h" }];
  const here = [{ userId: "h", isHost: true }, { userId: "r" }];
  const run = (event) => validate(event, { segments, people: here });
  const good = { eventType: "direct_question", sourceSegmentId: "seg_37", targetId: "r", topic: "Database migration", question: "Will the migration affect our APIs?", expectedResponse: "technical_explanation" };
  assert.deepEqual(run(good), { type: "question", segment: "seg_37", detail: { question: good.question, targets: ["r"], topic: "Database migration" } });
  for (const bad of [{ sourceSegmentId: "seg_1" }, { targetId: "gone" }, { targetId: "h" }, { question: "" }, { question: "x".repeat(301) }, { eventType: "remove_participant" }])
    assert.equal(run({ ...good, ...bad }), null, JSON.stringify(bad));
  assert.equal(run(null), null);
  assert.equal(run({ eventType: "decision", sourceSegmentId: "seg_37", choice: "PostgreSQL" }).type, "decision");
  // The buffer is short, ignores repeats and empties when permission ends.
  assert.equal(remember(1, { id: "a", userId: "r" }, 0), true);
  assert.equal(remember(1, { id: "a", userId: "r" }, 1), false);
  remember(1, { id: "b", userId: "h" }, 100_000);
  assert.deepEqual(recent(1, 130_000).map((s) => s.id), ["b"]);
  forget(1, "h");
  assert.deepEqual(recent(1, 130_000), []);
});
