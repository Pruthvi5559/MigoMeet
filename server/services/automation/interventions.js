import { sql } from "../../config/db.js";
import { validId } from "../checks.js";

// Every offer of help, with what came of it.
//   reminder, recap   after the first and second missed question
//   contact           the host checks in privately
//   availability      camera check-in, seen only by that person
//   context           a possible mix-up about a decision, seen only by that person
const replies = {
  contact: ["here", "trouble", "away"],
  availability: ["here", "away"],
  context: ["old_data", "understood", "separate", "suggested"],
};

export const interventions = (meetingId, { user = null, id = null } = {}) =>
  sql`SELECT id::text AS id,user_id AS "userId",request_id::text AS "requestId",kind,step,detail,personal,resolution,
      created_at AS at,resolved_at AS "resolvedAt" FROM participation_interventions
    WHERE meeting_id=${meetingId} AND (${id}::bigint IS NULL OR id=${id}::bigint)
      AND CASE WHEN ${user}::text IS NULL THEN ${id}::bigint IS NOT NULL OR NOT personal ELSE user_id=${user} END ORDER BY id`;

// The source key makes each offer happen once, whichever server gets there first.
export async function offer(meetingId, user, { kind, key, requestId = null, step = 0, detail = {}, personal = false }) {
  const [row] = await sql`INSERT INTO participation_interventions(meeting_id,user_id,request_id,kind,step,detail,personal,source_key)
    VALUES(${meetingId},${user},${requestId}::bigint,${kind},${step},${JSON.stringify(detail)}::jsonb,${personal},${key})
    ON CONFLICT DO NOTHING RETURNING id::text AS id`;
  return row ? (await interventions(meetingId, { id: row.id }))[0] : null;
}

export async function reply(meetingId, user, { id, answer }) {
  if (!validId(id)) return null;
  const [row] = await sql`SELECT kind FROM participation_interventions WHERE id=${id}::bigint AND meeting_id=${meetingId} AND user_id=${user}`;
  if (!replies[row?.kind]?.includes(answer)) return null;
  const rows = await sql`UPDATE participation_interventions SET resolution=${answer},resolved_at=clock_timestamp()
    WHERE id=${id}::bigint AND resolution IS NULL RETURNING id`;
  return rows.length ? (await interventions(meetingId, { id }))[0] : null;
}

// Closes offers that no longer apply, and returns them for whoever may see them.
export async function resolve(meetingId, user, { resolution, kinds, requestId = null }) {
  const rows = await sql`UPDATE participation_interventions SET resolution=${resolution},resolved_at=clock_timestamp()
    WHERE meeting_id=${meetingId} AND user_id=${user} AND resolution IS NULL AND kind=ANY(${kinds}::text[])
      AND (${requestId}::bigint IS NULL OR request_id=${requestId}::bigint) RETURNING id::text AS id`;
  return Promise.all(rows.map(async (row) => (await interventions(meetingId, { id: row.id }))[0]));
}

// The host's decision on a concern. Removing someone is a separate action.
export async function dismiss(meetingId, user) {
  const rows = await sql`UPDATE participation_requests SET counted=false,version=version+1
    WHERE meeting_id=${meetingId} AND target_user_id=${user} AND state='no_response' AND counted RETURNING id::text AS id`;
  return rows.map((row) => row.id);
}
