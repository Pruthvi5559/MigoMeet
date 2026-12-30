import { sql } from "../../config/db.js";
import { clean, validId } from "../checks.js";
import { retentionDays } from "../privacy/retention.js";
import { couldAnswer, plain } from "./questions.js";

// Only decisions the host has confirmed. Suggested ones wait in the host's drafts.
export const decisions = (meetingId) =>
  sql`SELECT d.id::text AS id,COALESCE(t.name,d.topic) AS topic,d.topic_id::text AS "topicId",d.choice,d.version,
      d.previous_id::text AS "previousId",COALESCE(d.confirmed_at,d.created_at) AS at,p.name AS author
    FROM meeting_decisions d LEFT JOIN meeting_topics t ON t.id=d.topic_id
    LEFT JOIN LATERAL (SELECT name FROM meeting_participants WHERE meeting_id=d.meeting_id AND user_id=d.created_by LIMIT 1) p ON true
    WHERE d.meeting_id=${meetingId} AND d.removed_at IS NULL ORDER BY d.id`;

export const actions = (meetingId) =>
  sql`SELECT a.id::text AS id,a.topic_id::text AS "topicId",a.assignee,p.name AS "assigneeName",a.task,a.due,a.state,a.version
    FROM meeting_action_items a
    LEFT JOIN LATERAL (SELECT name FROM meeting_participants WHERE meeting_id=a.meeting_id AND user_id=a.assignee LIMIT 1) p ON true
    WHERE a.meeting_id=${meetingId} ORDER BY a.id`;

export const topics = (meetingId) =>
  sql`SELECT id::text AS id,name,started_at AS "startedAt",ended_at AS "endedAt" FROM meeting_topics
    WHERE meeting_id=${meetingId} ORDER BY id`;

// The same topic keeps its identity however it is capitalised or punctuated.
export async function topicFor(meetingId, value) {
  const name = clean(value, 60);
  const id = name && plain(name);
  if (!id) return null;
  const [topic] = await sql`INSERT INTO meeting_topics(meeting_id,name,key) VALUES(${meetingId},${name},${id})
    ON CONFLICT(meeting_id,key) DO UPDATE SET key=EXCLUDED.key
    RETURNING id::text AS id,name,started_at AS "startedAt",ended_at AS "endedAt"`;
  return topic;
}

export async function decideTopic(meetingId, host, { topic, choice, remove }) {
  if (remove !== undefined) {
    if (!validId(remove)) return false;
    // Whatever it replaced becomes current again. The row stays for the history.
    const rows = await sql`UPDATE meeting_decisions SET removed_at=clock_timestamp()
      WHERE id=${remove}::bigint AND meeting_id=${meetingId} AND removed_at IS NULL RETURNING id`;
    return rows.length > 0;
  }
  const value = clean(choice, 160);
  if (!value) return false;
  // Rows saved before topics existed join their topic the next time it changes.
  const found = await topicFor(meetingId, topic);
  if (!found) return false;
  await sql`UPDATE meeting_decisions SET topic_id=${found.id}::bigint
    WHERE meeting_id=${meetingId} AND topic_id IS NULL AND lower(trim(topic))=${found.name.toLowerCase()}`;
  const [row] = await sql`INSERT INTO meeting_decisions(meeting_id,topic,topic_id,choice,created_by,confirmed_at,previous_id,version)
    SELECT ${meetingId},${found.name},${found.id}::bigint,${value},${host},clock_timestamp(),
      (SELECT max(id) FROM meeting_decisions WHERE topic_id=${found.id}::bigint AND removed_at IS NULL),
      1+(SELECT count(*)::int FROM meeting_decisions WHERE topic_id=${found.id}::bigint) RETURNING id::text AS id`;
  return { topic: found, decision: { id: row.id, choice: value } };
}

// Starts a topic, or ends the current one when no name is given.
export async function discuss(meetingId, name) {
  const next = name ? await topicFor(meetingId, name) : null;
  if (name && !next) return false;
  const [ended] = await sql`UPDATE meeting_topics SET ended_at=clock_timestamp()
    WHERE meeting_id=${meetingId} AND started_at IS NOT NULL AND ended_at IS NULL AND id IS DISTINCT FROM ${next?.id ?? null}::bigint
    RETURNING id::text AS id,name,started_at AS "startedAt"`;
  let started = null;
  if (next && !(next.startedAt && !next.endedAt))
    [started] = await sql`UPDATE meeting_topics SET started_at=clock_timestamp(),ended_at=NULL WHERE id=${next.id}::bigint
      RETURNING id::text AS id,name,started_at AS "startedAt"`;
  return ended || started ? { ended, started } : false;
}

// A task belongs to the topic it came up in, unless another one is given.
export async function addAction(meetingId, { task, assignee = null, due = "", topicId = null, requestId = null }) {
  const [text, when] = [clean(task, 300), clean(due, 40)];
  if (!text || when === null || (topicId !== null && !validId(topicId))) return false;
  const rows = await sql`INSERT INTO meeting_action_items(meeting_id,topic_id,assignee,task,due,request_id)
    SELECT m.id,(SELECT id FROM meeting_topics WHERE meeting_id=m.id AND
        CASE WHEN ${topicId}::bigint IS NULL THEN started_at IS NOT NULL AND ended_at IS NULL ELSE id=${topicId}::bigint END
        ORDER BY started_at DESC LIMIT 1),${assignee},${text},${when},${requestId}::bigint
    FROM meetings m WHERE m.id=${meetingId} AND (${assignee}::text IS NULL OR m.host_id=${assignee}
      OR EXISTS(SELECT 1 FROM meeting_participants WHERE meeting_id=m.id AND user_id=${assignee}))
    ON CONFLICT DO NOTHING RETURNING id::text AS id`;
  return rows[0]?.id ?? false;
}

// The host and the person doing the task can both report where it stands.
export async function changeAction(meetingId, user, host, { id, state, remove, version = null }) {
  if (!validId(id) || (version !== null && !Number.isInteger(version))) return false;
  if (remove === true) {
    if (user !== host) return false;
    return (await sql`DELETE FROM meeting_action_items WHERE id=${id}::bigint AND meeting_id=${meetingId} RETURNING id`).length > 0;
  }
  if (!["open", "done", "blocked"].includes(state)) return false;
  return (await sql`UPDATE meeting_action_items SET state=${state},version=version+1
    WHERE id=${id}::bigint AND meeting_id=${meetingId} AND (assignee=${user} OR ${user === host}::boolean)
      AND (${version}::int IS NULL OR version=${version}) RETURNING id`).length > 0;
}

// Catch-ups exist only once the host has approved the wording.
export const summaries = (meetingId, user = null) =>
  sql`SELECT s.id::text AS id,s.text,s.audience,s.created_at AS at,p.name AS author FROM meeting_summaries s
    LEFT JOIN LATERAL (SELECT name FROM meeting_participants WHERE meeting_id=s.meeting_id AND user_id=s.approved_by LIMIT 1) p ON true
    WHERE s.meeting_id=${meetingId} AND s.expires_at>clock_timestamp()
      AND (${user}::text IS NULL OR s.audience IS NULL OR s.audience=${user}) ORDER BY s.id`;

export async function approveSummary(meetingId, host, { text, audience = null }, days = retentionDays) {
  const value = clean(text, 2000);
  if (!value || (audience !== null && typeof audience !== "string")) return false;
  const [row] = await sql`INSERT INTO meeting_summaries(meeting_id,audience,text,approved_by,expires_at)
    SELECT ${meetingId},${audience},${value},${host},clock_timestamp()+${days}::int*interval '1 day'
    WHERE ${audience}::text IS NULL OR EXISTS(SELECT 1 FROM meeting_participants WHERE meeting_id=${meetingId} AND user_id=${audience})
    RETURNING id::text AS id`;
  return row ? (await summaries(meetingId)).find((s) => s.id === row.id) : false;
}

// A voluntary question to everyone. Nobody is chased, and the host sees counts only.
export async function checkpoint(meetingId, host, question, sourceKey) {
  const text = clean(question, 300);
  if (!text || !couldAnswer(text)) return null;
  const [row] = await sql`INSERT INTO participation_evidence(meeting_id,user_id,evidence_type,source,evidence_data,source_event,observed_at,expires_at)
    VALUES(${meetingId},${host},'checkpoint','host',${JSON.stringify({ question: text })}::jsonb,${"checkpoint:" + sourceKey},
      clock_timestamp(),clock_timestamp()+${retentionDays}::int*interval '1 day')
    ON CONFLICT DO NOTHING RETURNING id::text AS id`;
  return row ? currentCheckpoint(meetingId) : null;
}

export async function currentCheckpoint(meetingId, user = null) {
  const [row] = await sql`SELECT c.id::text AS id,c.evidence_data->>'question' AS question,c.observed_at AS at,
      (SELECT evidence_data->>'reply' FROM participation_evidence WHERE meeting_id=c.meeting_id AND user_id=${user}
        AND source_event='reply:'||c.id) AS mine,
      count(r.id) FILTER (WHERE r.evidence_data->>'reply'='clear')::int AS clear,
      count(r.id) FILTER (WHERE r.evidence_data->>'reply'='question')::int AS questions
    FROM (SELECT * FROM participation_evidence WHERE meeting_id=${meetingId} AND evidence_type='checkpoint' ORDER BY id DESC LIMIT 1) c
    LEFT JOIN participation_evidence r ON r.meeting_id=c.meeting_id AND r.source_event='reply:'||c.id
    WHERE c.observed_at>clock_timestamp()-interval '10 minutes'
    GROUP BY c.id,c.evidence_data,c.observed_at,c.meeting_id`;
  return row ?? null;
}

export async function answerCheckpoint(meetingId, user, { id, reply }) {
  if (!validId(id) || !["clear", "question"].includes(reply)) return false;
  const rows = await sql`INSERT INTO participation_evidence(meeting_id,user_id,evidence_type,source,evidence_data,source_event,observed_at,expires_at)
    SELECT meeting_id,${user},'checkpoint_reply','person',${JSON.stringify({ reply })}::jsonb,'reply:'||id,clock_timestamp(),expires_at
    FROM participation_evidence WHERE id=${id}::bigint AND meeting_id=${meetingId} AND evidence_type='checkpoint'
    ON CONFLICT(meeting_id,user_id,source_event) DO UPDATE SET evidence_data=EXCLUDED.evidence_data RETURNING id`;
  return rows.length > 0;
}
