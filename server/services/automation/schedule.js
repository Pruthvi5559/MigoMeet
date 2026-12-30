import { sql } from "../../config/db.js";
import { actions } from "../intelligence/context.js";
import { significant } from "../intelligence/questions.js";
import { policy } from "../privacy/policy.js";
import { validId } from "../checks.js";
import { blocked, opportunities } from "./rules.js";

const draftMinutes = 5;
const draftLimit = 3;

export const drafts = (meetingId, id = null) =>
  sql`SELECT o.id::text AS id,o.user_id AS "userId",o.type,o.detail,o.topic_id::text AS "topicId",o.created_at AS at
    FROM participation_opportunities o WHERE o.meeting_id=${meetingId} AND o.state='draft' AND o.expires_at>clock_timestamp()
      AND (${id}::bigint IS NULL OR o.id=${id}::bigint) ORDER BY o.id`;

// A key stands for one moment, so a retry or a second server adds nothing.
export async function draft(meetingId, { key, type, userId = null, topicId = null, detail, minutes = draftMinutes }) {
  const [row] = await sql`INSERT INTO participation_opportunities(meeting_id,user_id,topic_id,key,type,detail,expires_at)
    VALUES(${meetingId},${userId},${topicId}::bigint,${key.slice(0, 120)},${type},${JSON.stringify(detail)}::jsonb,
      clock_timestamp()+${minutes}::int*interval '1 minute') ON CONFLICT DO NOTHING RETURNING id::text AS id`;
  return row ? (await drafts(meetingId, row.id))[0] : null;
}

// Claims a draft. Only one tab or server can use it, and never after it expired.
export async function take(meetingId, id, state) {
  if (!validId(id)) return null;
  const [found] = await drafts(meetingId, id);
  if (!found) return null;
  // A dismissed suggestion keeps its key, but not the words it was made from.
  const rows = await sql`UPDATE participation_opportunities SET state=${state},
      detail=CASE WHEN ${state}::text='dismissed' THEN '{}' ELSE detail END
    WHERE id=${id}::bigint AND state='draft' RETURNING id`;
  return rows.length ? found : null;
}

async function peopleIn(room, meetingId, topic) {
  const people = await sql`SELECT s.user_id AS "userId",max(s.peer->>'userName') AS "userName",
      bool_or((s.peer->>'isHost')::boolean) AS "isHost", max(s.peer->>'delegate') AS delegate,
      bool_or(COALESCE((s.peer->>'away')::boolean,false)) AS away,
      bool_or(COALESCE((s.peer->>'presenting')::boolean,false)) AS presenting,
      bool_and(COALESCE((s.peer->>'trouble')::boolean,false)) AS trouble,
      max(r.role) AS role, COALESCE(max(r.responsibility),'') AS responsibility,
      EXISTS(SELECT 1 FROM participation_requests q WHERE q.meeting_id=${meetingId} AND q.target_user_id=s.user_id AND q.state='open') AS open,
      (SELECT max(created_at) FROM participation_requests q WHERE q.meeting_id=${meetingId} AND q.target_user_id=s.user_id AND q.source='auto') AS "lastPrompt"
    FROM meeting_seats s LEFT JOIN meeting_roles r ON r.meeting_id=${meetingId} AND r.user_id=s.user_id
    WHERE s.room=${room} AND s.expires_at>clock_timestamp() AND NOT (s.peer ? 'removed') GROUP BY s.user_id ORDER BY s.user_id`;
  if (!topic) return people;
  // Someone who has already spoken up on this topic is not asked about it again.
  const since = topic.startedAt ?? new Date(Date.now() - 600_000);
  const said = await sql`SELECT sender_id AS user,text FROM meeting_messages WHERE meeting_id=${meetingId} AND timestamp>=${since}
    UNION ALL SELECT target_user_id,response->>'text' FROM participation_requests
      WHERE meeting_id=${meetingId} AND topic_id=${topic.id}::bigint AND state='responded' LIMIT 500`;
  const about = new Set(significant(topic.name));
  const heard = new Set(said.filter((m) => significant(m.text || "").some((word) => about.has(word))).map((m) => m.user));
  return people.map((p) => ({ ...p, contributed: heard.has(p.userId) }));
}

// Looks for moments worth asking about. Returns drafts for the host, and the
// ones the host has allowed to go out by themselves.
export async function schedule(room, meetingId, trigger, { topic, decision } = {}) {
  const settings = await policy(meetingId);
  if (settings.asking === "off") return { settings, drafts: [], ready: [] };
  const [people, tasks] = [await peopleIn(room, meetingId, topic), await actions(meetingId)];
  const found = opportunities(trigger, { mode: settings.mode, people, actions: tasks, topic, decision });
  const waiting = (await drafts(meetingId)).length;
  const result = { settings, drafts: [], ready: [] };
  const asked = new Set();
  for (const item of found) {
    const person = item.userId && people.find((p) => p.userId === item.userId);
    if (person && (asked.has(person.userId) || blocked(person, { gapMinutes: settings.gapMinutes }))) continue;
    const send = settings.asking === "send" && item.clear;
    if (!send && waiting + result.drafts.length >= draftLimit) continue;
    const row = await draft(meetingId, {
      key: item.key, type: item.kind === "checkpoint" ? "checkpoint" : "question", userId: item.userId, topicId: item.topicId,
      detail: { question: item.question, kind: item.kind, auto: true },
    });
    if (!row) continue;
    if (person) asked.add(person.userId);
    result[send ? "ready" : "drafts"].push(row);
  }
  return result;
}
