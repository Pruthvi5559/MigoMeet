import { sql } from "../config/db.js";
import { clean, validId } from "./checks.js";
import { classify, decide } from "./participationRules.js";

const kinds = ["answer", "update", "task", "device"];
const windows = [60, 120, 300];
// How long a question may take to appear before the attempt ends as uncertain.
export const deliverySeconds = 60;
export const maxExtensions = 3;
const declarations = ["technical", "away"];
const hostLabels = ["answered", "reasoned", "acknowledged", "clarification", "confirmed"];
const unresolved = ["open", "no_response", "uncertain", "unreachable"];
const key = (op) => (typeof op === "string" && /^[\w-]{8,64}$/.test(op) ? op : null);

// The host and the person asked read the same row, so neither sees a different
// version of events. A question left open when the meeting ends is withdrawn.
export async function records(meetingId, { id = null, user = null } = {}) {
  return sql`SELECT r.id::text AS id, r.version, r.kind, r.question, r.spoken, r.evidence, r.response, r.note, r.step,
    CASE WHEN r.state='open' AND m.status<>'active' THEN 'withdrawn' ELSE r.state END AS state,
    r.created_at AS "askedAt", r.started_at AS "startedAt", r.deadline, r.extensions, r.counted, r.source,
    COALESCE(r.seconds,round(extract(epoch FROM r.deadline-r.created_at))::int) AS seconds,
    r.spoken_from AS "spokenFrom", r.spoken_to AS "spokenTo", COALESCE(r.thread_id,r.id)::text AS thread,
    r.target_user_id AS "targetId", COALESCE(p.name,'Deleted account') AS "targetName",
    COALESCE((SELECT json_agg(json_build_object('type',e.type,'detail',e.detail,'at',e.created_at) ORDER BY e.id)
      FROM participation_events e WHERE e.request_id=r.id),'[]') AS events
    FROM participation_requests r JOIN meetings m ON m.id=r.meeting_id
    LEFT JOIN LATERAL (SELECT name FROM meeting_participants
      WHERE meeting_id=r.meeting_id AND user_id=r.target_user_id ORDER BY id LIMIT 1) p ON true
    WHERE r.meeting_id=${meetingId} AND (${id}::bigint IS NULL OR r.id=${id}::bigint)
      AND (${user}::text IS NULL OR r.target_user_id=${user}::text)
    ORDER BY r.id`;
}

// Distinct questions that were fairly delivered and still have no reply. The
// newest closed entry speaks for its thread, so asking again never adds one.
export async function missed(meetingId, user, exceptThread = null) {
  const [row] = await sql`SELECT count(*)::int AS total FROM (
      SELECT DISTINCT ON (COALESCE(thread_id,id)) COALESCE(thread_id,id) AS thread,state,note,counted
      FROM participation_requests WHERE meeting_id=${meetingId} AND target_user_id=${user}
        AND kind<>'device' AND state NOT IN ('open','withdrawn')
      ORDER BY COALESCE(thread_id,id),id DESC) latest
    WHERE state='no_response' AND note IS NULL AND counted AND thread IS DISTINCT FROM ${exceptThread}::bigint`;
  return row.total;
}

// Each change is one statement that also writes its event. The caller's key is
// stored on that event, so a retry reports success without applying it twice.
async function once(id, op, change) {
  const applied = async () => {
    if (!key(op)) return false;
    return (await sql`SELECT 1 FROM participation_events WHERE request_id=${id}::bigint AND op=${op}`).length > 0;
  };
  if (!validId(id)) return false;
  if (await applied()) return true;
  try {
    if ((await change(key(op))).length) return true;
  } catch (error) {
    if (error.code !== "23505") throw error;
  }
  return applied();
}

// Returns the id, "away" when the person is on a break, or false when the
// request is invalid or they already have an open question.
export async function ask(room, meetingId, host, payload) {
  const { targetId, kind, question = "", spoken = false, seconds = 120, spokenAgo, retryOf, op, override = false } = payload;
  const { source = "host", topicId = null, opportunityId = null } = payload.trusted || {};
  const text = clean(question, 300);
  if (typeof targetId !== "string" || !kinds.includes(kind) || !windows.includes(seconds)) return false;
  if (text === null || typeof spoken !== "boolean" || (retryOf !== undefined && !validId(retryOf))) return false;
  if (kind !== "device" && !text && !spoken) return false;
  if (kind === "device" && (await missed(meetingId, targetId)) < 3) return false;
  const aloud = spoken && kind !== "device";
  // Milliseconds before now, so the two clocks never have to agree.
  const [from, to] = aloud && spokenAgo ? [spokenAgo.from, spokenAgo.to] : [null, null];
  const timed = Number.isFinite(from) && Number.isFinite(to) && from >= to && to >= 0 && from <= 180_000;
  const [row] = await sql`WITH added AS (
      INSERT INTO participation_requests(meeting_id,target_user_id,created_by,kind,question,spoken,seconds,deliver_by,
        spoken_from,spoken_to,request_key,source,topic_id,opportunity_id,thread_id)
      SELECT m.id,s.user_id,m.host_id,${kind},${text},${aloud}::boolean,${seconds}::int,
        clock_timestamp()+${deliverySeconds}::int*interval '1 second',
        clock_timestamp()-${timed ? from : null}::float8*interval '1 millisecond',
        clock_timestamp()-${timed ? to : null}::float8*interval '1 millisecond',
        ${key(op)},${source},${topicId}::bigint,${opportunityId}::bigint,
        (SELECT COALESCE(thread_id,id) FROM participation_requests
          WHERE id=${retryOf ?? null}::bigint AND meeting_id=m.id AND target_user_id=s.user_id)
      FROM meetings m JOIN meeting_seats s ON s.room=m.meeting_id
      WHERE m.meeting_id=${room} AND m.status='active' AND m.host_id=${host}
        AND s.user_id=${targetId} AND s.user_id<>m.host_id
        AND s.expires_at>clock_timestamp() AND NOT (s.peer ? 'removed')
        AND (${override === true}::boolean OR NOT COALESCE((s.peer->>'away')::boolean,false))
      LIMIT 1 ON CONFLICT DO NOTHING RETURNING id
    ) INSERT INTO participation_events(request_id,type,detail)
      SELECT id,'asked',${JSON.stringify({ source })}::jsonb FROM added RETURNING request_id::text AS id`;
  if (row) return row.id;
  const [repeat] = await sql`SELECT id::text AS id FROM participation_requests
    WHERE meeting_id=${meetingId} AND request_key=${key(op)} AND target_user_id=${targetId}`;
  if (repeat) return repeat.id;
  const [seat] = await sql`SELECT 1 FROM meeting_seats WHERE room=${room} AND user_id=${targetId}
    AND expires_at>clock_timestamp() AND (peer->>'away')::boolean`;
  return seat ? "away" : false;
}

// Delivery evidence comes from the participant's own browser. It protects
// honest people from unfair records and is not a security control.
//   ack      reached the browser
//   shown    really on screen: the reply window starts, or starts again after a drop
//   dropped  the connection broke: the clock stops until the card is back
//   audio    how clearly the spoken question arrived
//   spoke    they spoke while it was open, which is not yet an answer
export async function receipt(id, user, { type, quality = null }) {
  if (!validId(id) || !["ack", "shown", "dropped", "audio", "spoke"].includes(type)) return false;
  if (quality !== null && !(quality >= 0 && quality <= 1)) return false;
  const value = JSON.stringify({ [type]: type === "audio" ? quality : new Date().toISOString() });
  const rows = await sql`WITH changed AS (
      UPDATE participation_requests SET version=version+1,
        evidence=CASE ${type}::text WHEN 'shown' THEN evidence-'dropped' WHEN 'dropped' THEN evidence-'shown'
          ELSE evidence END || ${value}::jsonb,
        started_at=CASE WHEN ${type}::text='shown' THEN COALESCE(started_at,clock_timestamp()) ELSE started_at END,
        deadline=CASE ${type}::text WHEN 'shown' THEN clock_timestamp()+COALESCE(seconds,120)*interval '1 second'
          WHEN 'dropped' THEN NULL ELSE deadline END,
        deliver_by=CASE WHEN ${type}::text='dropped'
          THEN clock_timestamp()+${deliverySeconds}::int*interval '1 second' ELSE deliver_by END
      WHERE id=${id}::bigint AND target_user_id=${user} AND state='open' AND NOT (evidence ? ${type}::text)
        AND (${type}::text<>'spoke' OR evidence ? 'shown')
      RETURNING id,meeting_id,target_user_id,version
    ), seen AS (
      INSERT INTO participation_evidence(meeting_id,user_id,request_id,evidence_type,source,evidence_data,source_event,observed_at,expires_at)
      SELECT meeting_id,target_user_id,id,${type}::text,'browser',${JSON.stringify(quality === null ? {} : { quality })}::jsonb,
        'request:'||id||':'||version,clock_timestamp(),clock_timestamp()+interval '30 days' FROM changed
      ON CONFLICT DO NOTHING
    ) INSERT INTO participation_events(request_id,type,detail)
      SELECT id,${type}::text,${JSON.stringify({ quality })}::jsonb FROM changed RETURNING request_id`;
  return rows.length > 0;
}

// Pressing something on the card proves it was on screen, even if that receipt is still in flight.
const saveReply = (id, user, response, state, allowed, { seen = true, op } = {}) =>
  once(id, op, (op) => sql`WITH changed AS (
      UPDATE participation_requests r SET version=r.version+1,state=${state},closed_at=clock_timestamp(),
        response=${JSON.stringify(response)}::jsonb,
        evidence=CASE WHEN ${seen}::boolean AND NOT (r.evidence ? 'shown')
          THEN r.evidence || jsonb_build_object('shown',${new Date().toISOString()}::text) ELSE r.evidence END
      FROM meetings m WHERE r.id=${id}::bigint AND r.target_user_id=${user} AND r.state=ANY(${allowed}::text[])
        AND m.id=r.meeting_id AND m.status='active' RETURNING r.id
    ) INSERT INTO participation_events(request_id,type,detail,op)
      SELECT id,'replied',${JSON.stringify(response)}::jsonb,${op} FROM changed RETURNING request_id`);

const replyFrom = (helper) => (helper === "representative" ? "assistant" : "responded");
const late = [...unresolved, "declared", "assistant", "responded"];

export async function respond(id, user, { type, text = "", op }, helper = false) {
  const reply = clean(text, 1000);
  if (!validId(id) || reply === null) return false;
  if (!["text", "voice", "clarify", ...declarations].includes(type) || (type === "text" && !reply)) return false;
  const [request] = await sql`SELECT kind,question FROM participation_requests
    WHERE id=${id}::bigint AND target_user_id=${user}`;
  if (!request || request.kind === "device") return false;
  const label =
    type === "text" ? classify(reply, request) : type === "clarify" ? "clarification" : type === "voice" ? "spoke" : type;
  const state = declarations.includes(type) ? "declared" : replyFrom(helper);
  const response = { type, label, text: reply, ...(helper && { helper }) };
  // Late replies are welcome. Only a withdrawn question is closed for good.
  return saveReply(id, user, response, state, late, { op });
}

// A chat message is only an answer once its sender says so.
export async function chatMatch(meetingId, user) {
  const [request] = await sql`SELECT id::text AS id,question FROM participation_requests
    WHERE meeting_id=${meetingId} AND target_user_id=${user} AND state='open' AND kind<>'device'`;
  return request ?? null;
}

export async function linkMessage(id, user, { messageId, op }, helper = false) {
  if (!validId(id) || !validId(messageId)) return false;
  const [row] = await sql`SELECT r.kind,r.question,c.text FROM participation_requests r
    JOIN meeting_messages c ON c.meeting_id=r.meeting_id AND c.id=${messageId}::bigint
    WHERE r.id=${id}::bigint AND r.target_user_id=${user} AND c.sender_id=${user}
      AND r.kind<>'device' AND c.timestamp>=r.created_at`;
  if (!row) return false;
  const response = { type: "chat", label: classify(row.text, row), text: row.text.slice(0, 1000), ...(helper && { helper }) };
  return saveReply(id, user, response, replyFrom(helper), late, { seen: false, op });
}

// More time keeps the question open. Reopening one that ran out resumes the
// same request, so it can never be counted a second time.
export const extend = (id, meetingId, { user = null, seconds = 120, op }) =>
  windows.includes(seconds) &&
  once(id, op, (op) => sql`WITH changed AS (
      UPDATE participation_requests SET version=version+1,state='open',closed_at=NULL,step=0,extensions=extensions+1,
        evidence=CASE WHEN state='open' AND evidence ? 'shown' THEN evidence
          WHEN ${user}::text IS NULL THEN '{}'
          ELSE (evidence-'dropped'-'reason'-'spoke') || jsonb_build_object('ack',${new Date().toISOString()}::text,'shown',${new Date().toISOString()}::text) END,
        started_at=CASE WHEN ${user}::text IS NOT NULL THEN COALESCE(started_at,clock_timestamp()) ELSE started_at END,
        deadline=CASE WHEN ${user}::text IS NULL AND NOT (state='open' AND evidence ? 'shown') THEN NULL
          ELSE greatest(COALESCE(deadline,clock_timestamp()),clock_timestamp())+${seconds}::int*interval '1 second' END,
        deliver_by=clock_timestamp()+${deliverySeconds}::int*interval '1 second'
      WHERE id=${id}::bigint AND meeting_id=${meetingId} AND (${user}::text IS NULL OR target_user_id=${user})
        AND kind<>'device' AND state=ANY(${unresolved}::text[]) AND extensions<${maxExtensions}
        AND EXISTS(SELECT 1 FROM meetings WHERE id=${meetingId} AND status='active') RETURNING id,deadline
    ) INSERT INTO participation_events(request_id,type,detail,op)
      SELECT id,'extended',jsonb_build_object('seconds',${seconds}::int,'until',deadline,'byHost',${user === null}::boolean),${op}
      FROM changed RETURNING request_id`);

// Going on a break closes an open question without counting it.
export async function pauseFor(meetingId, user) {
  const request = await chatMatch(meetingId, user);
  if (!request) return false;
  return (await saveReply(request.id, user, { type: "away", label: "away", text: "" }, "declared", ["open"], { seen: false })) && request.id;
}

const deviceStates = ["open", "no_response"];
export const confirmDevice = (id, user, method) =>
  saveReply(id, user, { type: "device", label: "device", method }, "responded", deviceStates);
export const declineDevice = (id, user, label) =>
  saveReply(id, user, { type: label, label }, "declared", deviceStates, { seen: label === "declined" });

// `version` is the one the host was looking at. If the person has replied
// again since, the host sees the new reply before labelling it.
export async function review(id, meetingId, { action, label, version = null, op }) {
  if (version !== null && !Number.isInteger(version)) return false;
  if (action === "withdraw")
    return once(id, op, (op) => sql`WITH changed AS (
        UPDATE participation_requests SET version=version+1,state='withdrawn',closed_at=clock_timestamp()
        WHERE id=${id}::bigint AND meeting_id=${meetingId} AND state='open' RETURNING id
      ) INSERT INTO participation_events(request_id,type,op) SELECT id,'withdrawn',${op} FROM changed RETURNING request_id`);
  if (action !== "label" || !hostLabels.includes(label)) return false;
  return once(id, op, (op) => sql`WITH changed AS (
      UPDATE participation_requests SET version=version+1,state='responded',closed_at=clock_timestamp(),
        response=COALESCE(response,'{"type":"host"}') || ${JSON.stringify({ label, byHost: true })}::jsonb
      WHERE id=${id}::bigint AND meeting_id=${meetingId} AND state<>'withdrawn' AND kind<>'device'
        AND (${version}::int IS NULL OR version=${version}) RETURNING id
    ) INSERT INTO participation_events(request_id,type,detail,op)
      SELECT id,'labelled',${JSON.stringify({ label })}::jsonb,${op} FROM changed RETURNING request_id`);
}

export async function addNote(id, meetingId, user, value, op) {
  const note = clean(value, 500);
  if (note === null) return false;
  return once(id, op, (op) => sql`WITH changed AS (
      UPDATE participation_requests SET version=version+1,note=${note || null}
      WHERE id=${id}::bigint AND meeting_id=${meetingId} AND target_user_id=${user} AND state<>'open' RETURNING id
    ) INSERT INTO participation_events(request_id,type,detail,op)
      SELECT id,'corrected',${JSON.stringify({ text: note })}::jsonb,${op} FROM changed RETURNING request_id`);
}

// Both windows live in the table, so any server can settle them after a
// restart. The update names the version that was judged. If a receipt or a
// reply arrived in between, it changes nothing and the row is read again.
const due = (rooms, id = null) => sql`SELECT r.id::text AS id,r.version,r.meeting_id,r.target_user_id,r.kind,r.spoken,
    r.evidence,r.thread_id::text AS thread,m.meeting_id AS room,m.host_id
  FROM participation_requests r JOIN meetings m ON m.id=r.meeting_id
  WHERE r.state='open' AND m.status='active' AND COALESCE(r.deadline,r.deliver_by)<=clock_timestamp()
    AND m.meeting_id=ANY(${rooms}::text[]) AND (${id}::bigint IS NULL OR r.id=${id}::bigint)
  ORDER BY r.id LIMIT 100`;

export async function settle(rooms, { judged } = {}) {
  const settled = [];
  for (let row of await due(rooms)) {
    for (let tries = 0; row && tries < 4; tries++) {
      const { state, reason = null } = decide(row);
      const step =
        state === "no_response" && row.kind !== "device"
          ? 1 + (await missed(row.meeting_id, row.target_user_id, row.thread ?? row.id)) : 0;
      await judged?.(row);
      const rows = await sql`WITH changed AS (
          UPDATE participation_requests SET version=version+1,state=${state},step=${step},closed_at=clock_timestamp(),
            evidence=evidence || ${JSON.stringify({ reason })}::jsonb
          WHERE id=${row.id}::bigint AND state='open' AND version=${row.version}
            AND COALESCE(deadline,deliver_by)<=clock_timestamp() RETURNING id
        ) INSERT INTO participation_events(request_id,type,detail)
          SELECT id,'settled',${JSON.stringify({ state, reason })}::jsonb FROM changed RETURNING request_id`;
      if (rows.length) {
        settled.push({ ...row, state, step });
        break;
      }
      [row] = await due(rooms, row.id);
    }
  }
  return settled;
}
