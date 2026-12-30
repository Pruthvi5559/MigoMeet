import { sql } from "../../config/db.js";
import { policy, rolesOf } from "../privacy/policy.js";
import { assess, missedLimit } from "./rules.js";

export const states = (meetingId, user = null) =>
  sql`SELECT user_id AS "userId",status,reason,missed,version,updated_at AS at FROM participation_states
    WHERE meeting_id=${meetingId} AND (${user}::text IS NULL OR user_id=${user}) ORDER BY user_id`;

// Works the current situation out from the records again, so a late reply, a
// correction or a dismissed concern takes effect at once. Returns the new state
// only when something changed, which keeps every alert to one per change.
export async function reassess(room, meetingId, user) {
  const [requests, [seat], [role], [check], settings] = await Promise.all([
    sql`SELECT * FROM (SELECT DISTINCT ON (COALESCE(thread_id,id)) id,kind,state,note,counted,response->>'label' AS label
        FROM participation_requests WHERE meeting_id=${meetingId} AND target_user_id=${user} AND state<>'withdrawn'
        ORDER BY COALESCE(thread_id,id),id DESC) latest ORDER BY id`,
    sql`SELECT bool_or(COALESCE((peer->>'away')::boolean,false)) AS away, bool_and(COALESCE((peer->>'trouble')::boolean,false)) AS trouble
      FROM meeting_seats WHERE room=${room} AND user_id=${user} AND expires_at>clock_timestamp()`,
    rolesOf(meetingId, user),
    sql`SELECT max(id) AS id FROM participation_requests WHERE meeting_id=${meetingId} AND target_user_id=${user}
      AND kind='device' AND state NOT IN ('open','withdrawn')`,
    policy(meetingId),
  ]);
  const helps = requests.filter((r) => r.state === "no_response" && r.counted && !r.note && r.kind !== "device");
  const next = assess({
    requests,
    away: seat?.away, trouble: seat?.trouble,
    observer: role?.role === "observer",
    // Private help comes first. Review follows once the optional check is over too.
    helped: helps.length >= missedLimit && (!settings.device || Number(check?.id) > Number(helps[missedLimit - 1].id)),
  });
  const [row] = await sql`INSERT INTO participation_states(meeting_id,user_id,status,reason,missed)
    VALUES(${meetingId},${user},${next.status},${next.reason},${next.missed})
    ON CONFLICT(meeting_id,user_id) DO UPDATE SET status=EXCLUDED.status,reason=EXCLUDED.reason,missed=EXCLUDED.missed,
      version=participation_states.version+1,updated_at=clock_timestamp()
    WHERE (participation_states.status,participation_states.reason,participation_states.missed)
      IS DISTINCT FROM (EXCLUDED.status,EXCLUDED.reason,EXCLUDED.missed)
    RETURNING user_id AS "userId",status,reason,missed,version,updated_at AS at`;
  return row ?? null;
}

// Camera check-ins: only the change in status arrives here, never a picture.
// Rows expire after a day and go at once when permission is withdrawn.
export const presenceStates = ["seen", "away_short", "away_long", "unknown"];
const reasons = ["person_seen", "no_person", "camera_off", "detector_unavailable", "stopped"];
export async function observe(meetingId, user, { status, reason, op }) {
  if (!presenceStates.includes(status) || !reasons.includes(reason) || typeof op !== "string" || !/^[\w-]{8,64}$/.test(op)) return false;
  await sql`INSERT INTO participation_evidence(meeting_id,user_id,evidence_type,source,evidence_data,source_event,observed_at,expires_at)
    VALUES(${meetingId},${user},'presence','camera',${JSON.stringify({ status, reason })}::jsonb,${"camera:" + op},
      clock_timestamp(),clock_timestamp()+interval '1 day') ON CONFLICT DO NOTHING`;
  return true;
}
