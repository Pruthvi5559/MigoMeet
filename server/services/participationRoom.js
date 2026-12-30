import { sql } from "../config/db.js";
import { clean, validId } from "./checks.js";
import * as participation from "./participation.js";
import * as context from "./intelligence/context.js";
import { readStatement, draftSummary } from "./intelligence/statements.js";
import { couldAnswer, spotCommitment, spotDecision, spotOpenQuestion, spotQuestion } from "./intelligence/questions.js";
import { callAi, forget, recent, remember, validate } from "./intelligence/worker.js";
import { observe, reassess, states } from "./evidence/states.js";
import { changePolicy, consents, mayListen, policy, rolesOf, setConsent, setRole } from "./privacy/policy.js";
import { dismiss, interventions, offer, reply, resolve } from "./automation/interventions.js";
import { draft, drafts, schedule, take } from "./automation/schedule.js";
import { missedLimit } from "./evidence/rules.js";

// One place that applies a change and tells exactly the people allowed to see
// it. Socket events and HTTP routes both go through here. A meeting is
// { id, room, hostId }.
export function participationRoom(broadcast) {
  const tell = (m, to, event, data) => broadcast(m.room, "private", { to: [].concat(to), event, data });
  const names = (r) => (r.personal ? r.userId : null);
  const show = (m, row) => row && tell(m, names(row) ? [row.userId] : [m.hostId, row.userId], "participation-nudge", row);

  async function publish(m, id, { settled = false, event = "participation-update" } = {}) {
    const [request] = await participation.records(m.id, { id });
    if (!request) return false;
    await tell(m, [m.hostId, request.targetId], event, request);
    if (settled) await person(m, request.targetId);
    return true;
  }

  // Recalculates one person's situation. The host hears about a review once.
  async function person(m, userId) {
    if (userId === m.hostId) return;
    const state = await reassess(m.room, m.id, userId);
    if (!state) return;
    await tell(m, [m.hostId, userId], "participation-status", state);
    if (state.status === "review") await tell(m, m.hostId, "host-review-required", state);
  }

  // After a fair, unanswered question: a reminder, then a recap with more time,
  // then an optional device check. Each offer is made once and never counts.
  async function assist(m, row) {
    if (row.state !== "no_response" || row.kind === "device") return;
    const kind = row.step === 1 ? "reminder" : row.step === 2 ? "recap" : null;
    if (!kind) return;
    await show(m, await offer(m.id, row.target_user_id, { kind, key: `${kind}:${row.thread ?? row.id}`, requestId: row.id, step: row.step }));
    const summary = kind === "recap" && (await context.summaries(m.id, row.target_user_id)).at(-1);
    if (summary) await tell(m, row.target_user_id, "catchup-ready", summary);
  }

  async function settle(rooms, options) {
    for (const row of await participation.settle(rooms, options)) {
      const m = { id: row.meeting_id, room: row.room, hostId: row.host_id };
      await publish(m, row.id);
      await assist(m, row);
      await person(m, row.target_user_id);
    }
  }

  async function answered(m, userId, id) {
    for (const row of await resolve(m.id, userId, { resolution: "replied", kinds: ["reminder", "recap"], requestId: id })) await show(m, row);
    return publish(m, id, { settled: true });
  }

  async function plan(m) {
    await broadcast(m.room, "participation-decisions", await context.decisions(m.id));
    await broadcast(m.room, "participation-plan", { topics: await context.topics(m.id), actions: await context.actions(m.id) });
    return true;
  }

  const suggest = (m, row) => row && tell(m, m.hostId, "participation-suggestion", row);

  async function automate(m, trigger, about) {
    const { drafts: waiting, ready } = await schedule(m.room, m.id, trigger, about);
    for (const row of waiting) await suggest(m, row);
    for (const row of ready) await use(m, row.id, {}, "auto");
  }

  // Sends or confirms a draft, with the host's edits. A draft works only once.
  async function use(m, id, edits, source = "suggested") {
    const row = await take(m.id, id, "sent");
    if (!row) return false;
    const d = { ...row.detail, ...edits };
    if (row.type === "decision") return decide(m, d);
    if (row.type === "task") {
      const assignee = edits.targetId ?? row.userId ?? (d.targets?.length === 1 ? d.targets[0] : null);
      return (await context.addAction(m.id, { task: d.task, due: d.due, assignee, topicId: row.topicId })) && plan(m);
    }
    if (row.type === "checkpoint") {
      const next = await context.checkpoint(m.id, m.hostId, d.question, row.id);
      if (next) await broadcast(m.room, "participation-checkpoint", shareCounts(next, false));
      return !!next;
    }
    const targetId = edits.targetId ?? row.userId ?? (d.targets?.length === 1 ? d.targets[0] : null);
    const sent = await participation.ask(m.room, m.id, m.hostId, {
      targetId, kind: d.kind ?? "answer", question: d.question, seconds: edits.seconds ?? 120, op: "draft-" + row.id,
      ...(d.spokenAt && { spoken: true, spokenAgo: { from: Date.now() - d.spokenAt.from, to: Date.now() - d.spokenAt.to } }),
      trusted: { source, topicId: row.topicId, opportunityId: row.id },
    });
    if (validId(sent)) return publish(m, sent, { settled: true });
    // Not sent, for example because they just stepped away. The host can still use it.
    await sql`UPDATE participation_opportunities SET state='draft' WHERE id=${id}::bigint AND expires_at>clock_timestamp()`;
    if (source === "auto") await suggest(m, (await drafts(m.id, id))[0]);
    return sent;
  }

  async function decide(m, payload) {
    const saved = await context.decideTopic(m.id, m.hostId, payload);
    if (!saved) return false;
    await plan(m);
    if (saved.decision) await automate(m, "decision", saved);
    return true;
  }

  // Compares what someone wrote with the decision history. Only they see it.
  async function check(m, user, text) {
    const list = await context.decisions(m.id);
    const { verdict, old, current } = readStatement(text, list);
    // Their own explanation settles it: "I'm exporting the old data."
    if (verdict === "consistent" && old)
      for (const row of await resolve(m.id, user.userId, { resolution: "old_data", kinds: ["context"] })) await show(m, row);
    if (verdict !== "outdated" && verdict !== "proposal") return;
    const row = await offer(m.id, user.userId, {
      kind: "context", key: `decision:${current.id}:${verdict}`, personal: true,
      detail: { verdict, old, topic: current.topic, choice: current.choice, decidedAt: current.at },
    });
    if (row) await tell(m, user.userId, "context-reminder", row);
  }

  const present = (m) => sql`SELECT user_id AS "userId",max(peer->>'userName') AS "userName",user_id=${m.hostId} AS "isHost"
    FROM meeting_seats WHERE room=${m.room} AND expires_at>clock_timestamp() AND NOT (peer ? 'removed') GROUP BY user_id`;

  // Suggestions from typed or agreed spoken words. The host decides on each one.
  async function read(m, user, text, source, spokenAt) {
    const people = await present(m);
    const guests = people.filter((p) => !p.isHost && p.userId !== user.userId);
    const by = { userId: user.userId, name: user.userName };
    const found = spotQuestion(text, guests);
    if (found) {
      const key = `${source}:question`;
      return suggest(m, await draft(m.id, { key, type: "question", detail: { ...found, by, ...(user.isHost && spokenAt && { spokenAt }) } }));
    }
    if (user.isHost && (await policy(m.id)).mode === "interview") {
      const [person, second] = (await rolesOf(m.id)).filter((r) => r.role === "interviewee" && guests.some((g) => g.userId === r.userId));
      const question = person && !second && spotOpenQuestion(text);
      if (question) return suggest(m, await draft(m.id, { key: `${source}:question`, type: "question", detail: { question, targets: [person.userId], by, ...(spokenAt && { spokenAt }) } }));
    }
    const decision = spotDecision(text);
    if (decision) return suggest(m, await draft(m.id, { key: `${source}:decision`, type: "decision", detail: { ...decision, by } }));
    const task = spotCommitment(text);
    if (task) return suggest(m, await draft(m.id, { key: `${source}:task`, type: "task", detail: { ...task, targets: [user.userId], by } }));
  }

  // The slow part runs after the caller has its answer, and may simply fail.
  async function readWithAi(m) {
    const segments = recent(m.id);
    const people = await present(m);
    const alias = new Map(people.map((p, i) => [p.userId, "p" + (i + 1)]));
    const real = new Map([...alias].map(([id, short]) => [short, id]));
    const answer = await callAi(m.id, "/extract", {
      people: people.map((p) => ({ id: alias.get(p.userId), name: p.userName.split(" ")[0], host: p.isHost })),
      segments: segments.map((s) => ({ id: s.id, speaker: alias.get(s.userId), text: s.text })),
      decisions: (await context.decisions(m.id)).slice(-20).map((d) => ({ topic: d.topic, choice: d.choice })),
    });
    if (!Array.isArray(answer?.events)) return;
    // Permission may have been withdrawn while the service was thinking.
    const still = recent(m.id);
    for (const raw of answer.events.slice(0, 5)) {
      const targets = Array.isArray(raw?.targets) ? raw.targets.map((id) => real.get(id)) : undefined;
      const event = validate({ ...raw, targetId: real.get(raw?.targetId), targets }, { segments: still, people });
      if (event) await suggest(m, await draft(m.id, { key: `speech:${event.segment}:${event.type}`, type: event.type, detail: event.detail }));
    }
  }

  async function heard(m, user, { segmentId, text, from, to }) {
    const words = clean(text, 1000);
    if (typeof segmentId !== "string" || !/^[\w-]{8,64}$/.test(segmentId) || !words) return false;
    if (!(await mayListen(m.room, m.id, user.userId, m.hostId))) return false;
    if (!remember(m.id, { id: segmentId, userId: user.userId, text: words })) return true;
    const timed = Number.isFinite(from) && Number.isFinite(to) && from >= to && to >= 0 && from < 60_000;
    await read(m, user, words, `speech:${segmentId}`, timed && { from: Date.now() - from, to: Date.now() - to });
    await check(m, user, words);
    if ((await policy(m.id)).ai) readWithAi(m).catch((error) => console.error("AI suggestions failed", error.code));
    return true;
  }

  async function state(m, user) {
    const mine = user.isHost ? null : user.userId;
    const [requests, decisions, topics, actions, settings, roles, agreed, helps, situations, summaries, check, waiting] = await Promise.all([
      participation.records(m.id, { user: mine }), context.decisions(m.id), context.topics(m.id), context.actions(m.id),
      policy(m.id), rolesOf(m.id, mine), consents(m.id, user.userId), interventions(m.id, { user: mine }),
      states(m.id, mine), context.summaries(m.id, mine), context.currentCheckpoint(m.id, user.userId), user.isHost ? drafts(m.id) : [],
    ]);
    return {
      now: Date.now(), requests, decisions, topics, actions, policy: settings, roles, consents: agreed, interventions: helps,
      states: situations, summaries, checkpoint: shareCounts(check, user.isHost), suggestions: waiting,
    };
  }
  const shareCounts = (check, host) => check && (host ? check : { id: check.id, question: check.question, at: check.at, mine: check.mine });

  async function updatePolicy(m, patch, version) {
    const next = await changePolicy(m.id, patch, version);
    if (!next) return null;
    const { ended, ...settings } = next;
    if (ended.includes("listening")) {
      forget(m.id);
      const seats = await sql`UPDATE meeting_seats SET peer=peer-'listen' WHERE room=${m.room} RETURNING socket_id AS "socketId"`;
      for (const { socketId } of seats) await broadcast(m.room, "participation-flags", { socketId, listen: false });
    }
    await broadcast(m.room, "meeting-policy-update", { policy: settings, ended });
    return settings;
  }

  async function consent(m, userId, payload) {
    if (userId === m.hostId && payload.feature === "camera") return false;
    if (!(await setConsent(m.id, userId, payload))) return false;
    if (!payload.granted && payload.feature !== "camera") forget(m.id, userId);
    if (payload.feature === "listening") await mark(m, userId, { listen: payload.granted });
    await tell(m, userId, "consent-changed", await consents(m.id, userId));
    return true;
  }

  // A person's own flags follow them across tabs.
  async function mark(m, userId, patch) {
    const rows = await sql`UPDATE meeting_seats SET peer=peer || ${JSON.stringify(patch)}::jsonb
      WHERE room=${m.room} AND user_id=${userId} AND expires_at>clock_timestamp() RETURNING socket_id AS "socketId"`;
    for (const { socketId } of rows) await broadcast(m.room, "participation-flags", { socketId, ...patch });
    return rows.length > 0;
  }

  async function away(m, userId, value) {
    if (!(await mark(m, userId, { away: value }))) return false;
    const paused = value && (await participation.pauseFor(m.id, userId));
    if (paused) await publish(m, paused);
    await person(m, userId);
    return true;
  }

  async function assign(m, payload) {
    if (!(await setRole(m.id, payload))) return false;
    await tell(m, [m.hostId, payload.userId], "participation-role", (await rolesOf(m.id, payload.userId))[0]);
    await person(m, payload.userId);
    return true;
  }

  // What the host decided about a concern. Removal is a separate, manual step.
  async function resolveConcern(m, { userId, action, seconds = 120, op }) {
    if (typeof userId !== "string" || userId === m.hostId) return false;
    if (action === "contact") {
      const row = await offer(m.id, userId, { kind: "contact", key: `contact:${typeof op === "string" && /^[\w-]{8,64}$/.test(op) ? op : crypto.randomUUID()}` });
      await show(m, row);
      return !!row;
    }
    if (action === "extend") {
      const last = (await participation.records(m.id, { user: userId })).findLast((r) => r.state === "no_response" && r.kind !== "device");
      if (!last || !(await participation.extend(last.id, m.id, { seconds, op }))) return false;
      return publish(m, last.id, { settled: true });
    }
    if (action !== "dismiss") return false;
    const ids = await dismiss(m.id, userId);
    for (const id of ids) await publish(m, id);
    await show(m, await offer(m.id, userId, { kind: "dismissed", key: `dismiss:${ids.at(-1)}`, detail: { count: ids.length } }));
    await person(m, userId);
    return ids.length > 0;
  }

  async function share(m, payload) {
    const saved = await context.approveSummary(m.id, m.hostId, payload, (await policy(m.id)).retentionDays);
    if (!saved) return null;
    if (saved.audience) await tell(m, [m.hostId, saved.audience], "catchup-ready", saved);
    else await broadcast(m.room, "catchup-ready", saved);
    return saved;
  }

  async function write(m, useAi) {
    const [decisions, actions] = [await context.decisions(m.id), await context.actions(m.id)];
    const people = Object.fromEntries(actions.map((a) => [a.assignee, a.assigneeName]));
    const text = draftSummary({ decisions, actions, names: people });
    const better = useAi && text && (await policy(m.id)).ai && (await callAi(m.id, "/summary", { notes: text }));
    return typeof better?.text === "string" && better.text.trim() ? better.text.trim().slice(0, 2000) : text;
  }

  // Someone who opted in has been out of the camera picture for a while. Ask
  // them, quietly. The host is not told and nothing is counted.
  async function presence(m, user, payload) {
    if (!(await policy(m.id)).camera || (await consents(m.id, user.userId)).camera !== true) return false;
    if (!(await observe(m.id, user.userId, payload))) return false;
    if (payload.status !== "away_long") {
      if (payload.status !== "away_short")
        for (const row of await resolve(m.id, user.userId, { resolution: "returned", kinds: ["availability"] })) await show(m, row);
      return true;
    }
    if (user.away || user.presenting || user.trouble) return true;
    const { gapMinutes } = await policy(m.id);
    const slot = Math.floor(Date.now() / (gapMinutes * 60_000));
    await show(m, await offer(m.id, user.userId, { kind: "availability", key: `camera:${slot}`, personal: true }));
    return true;
  }

  // Socket handlers. `me` is the signed-in person's current seat.
  function register(ordered, { socket, me, meeting, checkDevice }) {
    const on = (name, handler) => ordered(name.includes("-") ? name : "participation-" + name, (payload) => handler(meeting(), me(), payload));
    const hostOnly = (handler) => (m, user, payload) => user.isHost && handler(m, user, payload);

    on("state", (m, user) => state(m, user));
    on("ask", hostOnly(async (m, user, payload) => {
      const { trusted: _, ...data } = payload;
      const id = await participation.ask(m.room, m.id, user.userId, data);
      if (!validId(id)) return id;
      return publish(m, id, { settled: true, event: data.kind === "device" ? "verification-offer" : undefined });
    }));
    on("receipt", async (m, user, payload) => (await participation.receipt(payload.id, user.userId, payload)) && publish(m, payload.id));
    on("respond", async (m, user, payload) => {
      if (!(await participation.respond(payload.id, user.userId, payload, user.delegate))) return false;
      if (payload.type === "away") await away(m, user.userId, true);
      if (payload.type === "text") await check(m, user, payload.text);
      return answered(m, user.userId, payload.id);
    });
    on("link", async (m, user, payload) =>
      (await participation.linkMessage(payload.id, user.userId, payload, user.delegate)) && answered(m, user.userId, payload.id));
    on("extend", async (m, user, payload) =>
      (await participation.extend(payload.id, m.id, { ...payload, user: user.isHost ? null : user.userId })) && publish(m, payload.id, { settled: true }));
    on("note", async (m, user, { id, text, op }) =>
      (await participation.addNote(id, m.id, user.userId, text, op)) && publish(m, id, { settled: true }));
    on("review", hostOnly(async (m, _user, payload) => {
      if (!(await participation.review(payload.id, m.id, payload))) return false;
      if (payload.label === "confirmed") {
        const [request] = await participation.records(m.id, { id: payload.id });
        if (request.kind === "task" && (await context.addAction(m.id, { task: request.question || request.response?.text, assignee: request.targetId, requestId: request.id }))) await plan(m);
      }
      return publish(m, payload.id, { settled: true });
    }));
    on("decision", hostOnly((m, _user, payload) => decide(m, payload)));
    on("topic", hostOnly(async (m, _user, { name }) => {
      const change = await context.discuss(m.id, name);
      if (!change) return false;
      await plan(m);
      if (change.ended) await automate(m, "topic-ended", { topic: change.ended });
      if (change.started) await automate(m, "topic-started", { topic: change.started });
      return true;
    }));
    on("action", async (m, user, payload) => {
      const done = payload.task === undefined ? await context.changeAction(m.id, user.userId, m.hostId, payload)
        : user.isHost && (await context.addAction(m.id, payload));
      return done && plan(m);
    });
    on("suggestion", hostOnly(async (m, _user, { id, action, edits }) => {
      if (action === "dismiss") return !!(await take(m.id, id, "dismissed"));
      const { targetId, question, kind, seconds, topic, choice, task, due } = edits || {};
      const given = Object.fromEntries(Object.entries({ targetId, question, kind, seconds, topic, choice, task, due }).filter(([, v]) => v !== undefined));
      return action === "use" && use(m, id, given);
    }));
    on("checkpoint", async (m, user, payload) => {
      if (user.isHost) {
        const next = await context.checkpoint(m.id, m.hostId, payload.question, crypto.randomUUID());
        if (next) await broadcast(m.room, "participation-checkpoint", shareCounts(next, false));
        return !!next;
      }
      if (!(await context.answerCheckpoint(m.id, user.userId, payload))) return false;
      await tell(m, m.hostId, "participation-checkpoint", await context.currentCheckpoint(m.id));
      return true;
    });
    on("help", async (m, user, { id, answer }) => {
      const row = await reply(m.id, user.userId, { id, answer });
      if (!row) return false;
      if (answer === "away") await away(m, user.userId, true);
      if (answer === "suggested")
        await suggest(m, await draft(m.id, { key: `proposal:${row.id}`, type: "decision", minutes: 60,
          detail: { topic: row.detail.topic, choice: row.detail.old, by: { userId: user.userId, name: user.userName } } }));
      await show(m, row);
      return true;
    });
    // Agreement and break status belong to the person. The rest describes one connection.
    on("flags", async (m, user, payload) => {
      if (typeof payload.away === "boolean" && !user.isHost) return away(m, user.userId, payload.away);
      const patch = {};
      if (!user.isHost && [false, "assisted", "notes", "representative"].includes(payload.delegate)) patch.delegate = payload.delegate;
      if (Object.keys(patch).length) return mark(m, user.userId, patch);
      for (const name of ["presenting", "trouble"]) if (typeof payload[name] === "boolean") patch[name] = payload[name];
      if (!Object.keys(patch).length) return false;
      await sql`UPDATE meeting_seats SET peer=peer || ${JSON.stringify(patch)}::jsonb WHERE socket_id=${socket.id}`;
      if ("trouble" in patch) await person(m, user.userId);
      return true;
    });
    on("segment", (m, user, payload) => heard(m, user, payload));
    on("device", async (m, user, payload) => (await checkDevice(user, payload, (id) => publish(m, id, { settled: true }))) || false);
    on("consent-update", (m, user, payload) => consent(m, user.userId, payload));
    on("presence-observation", (m, user, payload) => presence(m, user, payload));
  }

  // A chat message is offered to its sender as a possible answer. It never
  // closes a question by itself.
  async function chat(m, user, text, message) {
    if (!user.isHost && couldAnswer(text)) {
      const request = await participation.chatMatch(m.id, user.userId);
      if (request) await tell(m, user.userId, "participation-match", { ...request, messageId: String(message.id), text: text.slice(0, 300) });
    }
    await check(m, user, text);
    if (user.isHost) await read(m, user, text, `chat:${message.id}`);
  }

  // Newcomers get the approved catch-up, and open tasks are followed up in reviews.
  async function tick(rooms) {
    const rows = await sql`SELECT m.id,m.meeting_id AS room,m.host_id AS "hostId" FROM meetings m JOIN meeting_policies p ON p.meeting_id=m.id
      WHERE m.meeting_id=ANY(${rooms}::text[]) AND m.status='active' AND p.mode='review' AND p.asking<>'off'`;
    for (const m of rows) await automate(m, "tick");
  }

  return { publish, settle, register, chat, tick, state, updatePolicy, consent, assign, resolveConcern, share, write, plan, person, missedLimit };
}
