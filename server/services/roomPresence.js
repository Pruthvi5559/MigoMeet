import {sql} from "../config/db.js";

// Serialize writers across Neon HTTP connections. Follow the lock with a new
// READ COMMITTED statement so contenders see the previous writer's commit.
const lock = room => sql`SELECT id FROM meetings WHERE meeting_id=${room} FOR UPDATE`;

export async function admit(owner,room,peer,capacity,attempt="",resumeKey=null,resumeOnly=false) {
    const {socketId,userId,userName} = peer;
    const [,inserted,,,roster] = await sql.transaction([
        lock(room),
        sql`INSERT INTO meeting_seats(socket_id,owner,room,user_id,peer,expires_at,resume_key)
            SELECT ${socketId},${owner},m.meeting_id,u.id,
                ${JSON.stringify(peer)}::jsonb || jsonb_build_object(
                    'audioLocked',COALESCE(p.audio_locked,false),
                    'videoLocked',COALESCE(p.video_locked,false),
                    'audioEnabled',${peer.audioEnabled}::boolean AND NOT COALESCE(p.audio_locked,false),
                    'videoEnabled',${peer.videoEnabled}::boolean AND NOT COALESCE(p.video_locked,false)),
                clock_timestamp()+interval '45 seconds',${resumeKey}
            FROM meetings m JOIN users u ON u.id=${userId}
            LEFT JOIN LATERAL (
                SELECT * FROM meeting_participants WHERE meeting_id=m.id AND user_id=u.id
                ORDER BY removed_at NULLS LAST,id LIMIT 1
            ) p ON true
            WHERE m.meeting_id=${room} AND m.status='active' AND u.deleted_at IS NULL
              AND p.removed_at IS NULL
 AND ((u.id=m.host_id AND NOT ${resumeOnly}::boolean) OR (
 (u.id=m.host_id OR m.access_policy->>'locked' IS DISTINCT FROM 'true') AND (
 EXISTS(SELECT 1 FROM meeting_requests WHERE room=m.meeting_id AND user_id=u.id AND attempt=${attempt}
 AND state='resume' AND expires_at>clock_timestamp() AND m.access_policy->>'rejoin' IS DISTINCT FROM 'false')
 OR (NOT ${resumeOnly}::boolean AND (m.access_policy->>'before'='true' OR EXISTS(SELECT 1 FROM meeting_seats WHERE room=m.meeting_id AND user_id=m.host_id AND expires_at>clock_timestamp()))
 AND (m.access_policy->>'mode'='open' OR EXISTS(SELECT 1 FROM meeting_requests WHERE room=m.meeting_id AND user_id=u.id AND attempt=${attempt}
 AND state='approved' AND expires_at>clock_timestamp()))))))
 AND
              (SELECT count(*) FROM meeting_seats WHERE room=${room} AND expires_at>clock_timestamp()) < ${capacity}::int - CASE WHEN u.id<>m.host_id AND NOT EXISTS(SELECT 1 FROM meeting_seats WHERE room=m.meeting_id AND user_id=m.host_id AND expires_at>now()) THEN 1 ELSE 0 END
            RETURNING peer`,
        sql`INSERT INTO meeting_participants(meeting_id,user_id,name)
            SELECT m.id,s.user_id,${userName} FROM meeting_seats s JOIN meetings m ON m.meeting_id=s.room
            WHERE s.socket_id=${socketId} AND NOT EXISTS (
                SELECT 1 FROM meeting_participants WHERE meeting_id=m.id AND user_id=s.user_id)`,
        sql`UPDATE meeting_participants SET left_at=NULL WHERE id=(
            SELECT p.id FROM meeting_participants p JOIN meetings m ON m.id=p.meeting_id
            JOIN meeting_seats s ON s.room=m.meeting_id AND s.user_id=p.user_id
            WHERE s.socket_id=${socketId} ORDER BY p.id LIMIT 1)`,
        sql`SELECT peer FROM meeting_seats WHERE room=${room} AND expires_at>clock_timestamp()
            AND socket_id<>${socketId} AND NOT (peer ? 'removed')`,
 sql`UPDATE meeting_requests SET state='used' WHERE room=${room} AND user_id=${userId} AND (attempt=${attempt} OR state='waiting') AND state IN ('resume','approved','waiting') AND EXISTS(SELECT 1 FROM meeting_seats WHERE socket_id=${socketId})`,
    ]);
    return {peer:inserted[0]?.peer, others:roster.map(row=>row.peer)};
}

export async function releaseSeat(room,socketId,userId,expiredOnly=false,reconnect=false) {
    const [,,deleted] = await sql.transaction([
        lock(room),
        sql`INSERT INTO meeting_requests(room,user_id,attempt,state,expires_at)
 SELECT room,user_id,resume_key,'resume',clock_timestamp()+interval '30 seconds' FROM meeting_seats
 WHERE socket_id=${socketId} AND room=${room} AND ${reconnect}::boolean AND resume_key IS NOT NULL AND NOT (peer ? 'removed')
 ON CONFLICT DO NOTHING`,
 sql`DELETE FROM meeting_seats WHERE room=${room} AND socket_id=${socketId}
            AND (NOT ${expiredOnly}::boolean OR expires_at<=clock_timestamp()) RETURNING peer`,
        sql`UPDATE meeting_participants SET left_at=clock_timestamp()
            WHERE meeting_id=(SELECT id FROM meetings WHERE meeting_id=${room})
            AND user_id=${userId} AND left_at IS NULL AND NOT EXISTS (
                SELECT 1 FROM meeting_seats WHERE room=${room} AND user_id=${userId}
                AND expires_at>clock_timestamp())`,
        // Losing the last connection stops the clock on an open question. It starts
        // again when the card is back on screen, or ends as uncertain.
        sql`UPDATE participation_requests SET version=version+1,deadline=NULL,deliver_by=clock_timestamp()+interval '60 seconds',
            evidence=(evidence-'shown') || jsonb_build_object('dropped',clock_timestamp())
            WHERE meeting_id=(SELECT id FROM meetings WHERE meeting_id=${room})
            AND target_user_id=${userId} AND state='open' AND NOT EXISTS (
                SELECT 1 FROM meeting_seats WHERE room=${room} AND user_id=${userId}
                AND expires_at>clock_timestamp())`,
    ]);
    return deleted[0]?.peer;
}

export async function patchSeat(room,socketId,patch) {
    const [row] = await sql`UPDATE meeting_seats SET peer=peer || ${JSON.stringify(patch)}::jsonb
        WHERE socket_id=${socketId} AND room=${room} AND expires_at>clock_timestamp()
        AND NOT (${patch.audioEnabled === true}::boolean AND (peer->>'audioLocked')::boolean)
        AND NOT (${patch.videoEnabled === true}::boolean AND (peer->>'videoLocked')::boolean)
        RETURNING peer`;
    return row?.peer;
}

export async function moderate(room,userId,action) {
    const audio = action.endsWith("audio");
    const locked = !action.startsWith("allow");
    const removed = action === "remove-participant";
    const field = audio ? "audio" : "video";
    const patch = removed ? {removed:true} : {[field+"Locked"]:locked};
    if (!removed && locked) patch[field+"Enabled"] = false;
    const [,,rows] = await sql.transaction([
        lock(room),
        sql`UPDATE meeting_participants SET
            removed_at=CASE WHEN ${removed} THEN NOW() ELSE removed_at END,
            left_at=CASE WHEN ${removed} THEN NOW() ELSE left_at END,
            audio_locked=CASE WHEN ${audio} THEN ${locked} ELSE audio_locked END,
            video_locked=CASE WHEN ${!audio && !removed} THEN ${locked} ELSE video_locked END
            WHERE meeting_id=(SELECT id FROM meetings WHERE meeting_id=${room} AND status='active')
            AND user_id=${userId} AND removed_at IS NULL`,
        sql`UPDATE meeting_seats SET peer=peer || ${JSON.stringify(patch)}::jsonb
            WHERE room=${room} AND user_id=${userId} RETURNING peer`,
    ]);
    return rows.map(row=>row.peer);
}

export async function activePeer(room,socketId) {
    const [row] = await sql`SELECT peer FROM meeting_seats s
        JOIN meetings m ON m.meeting_id=s.room JOIN users u ON u.id=s.user_id
        WHERE room=${room} AND socket_id=${socketId} AND expires_at>clock_timestamp()
        AND m.status='active' AND u.deleted_at IS NULL AND NOT (peer ? 'removed')`;
    return row?.peer;
}
