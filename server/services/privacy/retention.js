import { sql } from "../../config/db.js";

export const retentionDays = Number(process.env.PARTICIPATION_RETENTION_DAYS) || 30;
const batch = 500;

// Deletes a bounded batch each time, so a large backlog never holds up a call.
export async function forgetOld() {
  await sql`DELETE FROM participation_requests WHERE id IN (SELECT r.id FROM participation_requests r
    LEFT JOIN meeting_policies p ON p.meeting_id=r.meeting_id
    WHERE r.created_at<now()-least(COALESCE(p.retention_days,${retentionDays}::int),${retentionDays}::int)*interval '1 day'
    ORDER BY r.created_at LIMIT ${batch})`;
  await sql`DELETE FROM participation_interventions WHERE id IN (SELECT i.id FROM participation_interventions i
    LEFT JOIN meeting_policies p ON p.meeting_id=i.meeting_id
    WHERE i.created_at<now()-least(COALESCE(p.retention_days,${retentionDays}::int),${retentionDays}::int)*interval '1 day'
    ORDER BY i.created_at LIMIT ${batch})`;
  await sql`DELETE FROM participation_states WHERE (meeting_id,user_id) IN (SELECT s.meeting_id,s.user_id FROM participation_states s
    LEFT JOIN meeting_policies p ON p.meeting_id=s.meeting_id
    WHERE s.updated_at<now()-least(COALESCE(p.retention_days,${retentionDays}::int),${retentionDays}::int)*interval '1 day' LIMIT ${batch})`;
  await sql`DELETE FROM participation_evidence WHERE id IN
    (SELECT id FROM participation_evidence WHERE expires_at<now() ORDER BY expires_at LIMIT ${batch})`;
  await sql`DELETE FROM participation_opportunities WHERE id IN (SELECT id FROM participation_opportunities
    WHERE state<>'sent' AND expires_at<now()-interval '1 day' ORDER BY expires_at LIMIT ${batch})`;
  await sql`DELETE FROM meeting_summaries WHERE id IN
    (SELECT id FROM meeting_summaries WHERE expires_at<now() ORDER BY expires_at LIMIT ${batch})`;
}

// When a meeting ends: open questions are withdrawn, unsent drafts and camera
// notes are dropped, and permission ends with the call it was given for.
export async function closeMeeting(meetingId) {
  await sql.transaction([
    sql`WITH closed AS (UPDATE participation_requests SET state='withdrawn',version=version+1,closed_at=clock_timestamp()
        WHERE meeting_id=${meetingId} AND state='open' RETURNING id)
      INSERT INTO participation_events(request_id,type) SELECT id,'withdrawn' FROM closed`,
    sql`DELETE FROM participation_opportunities WHERE meeting_id=${meetingId} AND state='draft'`,
    sql`DELETE FROM participation_evidence WHERE meeting_id=${meetingId} AND source='camera'`,
    sql`UPDATE participation_interventions SET resolution='meeting_ended',resolved_at=clock_timestamp()
      WHERE meeting_id=${meetingId} AND resolution IS NULL`,
    sql`UPDATE meeting_consents SET withdrawn_at=clock_timestamp() WHERE meeting_id=${meetingId} AND withdrawn_at IS NULL`,
  ]);
}
