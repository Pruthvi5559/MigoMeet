import {sql} from "../config/db.js";
import {limits,meetingIdPattern} from "./meetingPolicy.js";
export const lock = room => sql`SELECT id FROM meetings WHERE meeting_id=${room} FOR UPDATE`;
export function validKey(key){
 return typeof key==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)
}

// A request never joins a socket channel. Only its owner knows the attempt nonce.
// Hosts see a separate numeric id. A cancellation tombstone wins a late POST.
export async function waiting(req,res){
 const {meetingId:room}=req.params, user=req.user.id,{attempt,action}=req.body||{};
 if(!meetingIdPattern.test(room)||!validKey(attempt)||!["request","status","cancel"].includes(action))
  return res.status(400).json({error:"Invalid request."});
 const queries=action==="status"?[]:[lock(room)];
 if(action==="request") queries.push(sql`INSERT INTO meeting_requests(room,user_id,attempt,state)
 SELECT m.meeting_id,${user},${attempt},'waiting' FROM meetings m
 WHERE m.meeting_id=${room} AND m.status='active' AND m.host_id<>${user}
 AND m.access_policy->>'locked' IS DISTINCT FROM 'true'
 AND NOT EXISTS(SELECT 1 FROM meeting_participants WHERE meeting_id=m.id AND user_id=${user} AND removed_at IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM meeting_requests WHERE room=${room} AND user_id=${user}
 AND ((state IN ('waiting','approved') AND expires_at>now()) OR
 (state='denied' AND decided_at>now()-interval '30 seconds') OR (state<>'used' AND requested_at>now()-interval '2 seconds')))
 ON CONFLICT DO NOTHING`);
 if(action==="cancel"){
  await sql.transaction([...queries,sql`INSERT INTO meeting_requests(room,user_id,attempt,state)
    SELECT meeting_id,${user},${attempt},'cancelled' FROM meetings WHERE meeting_id=${room} AND status='active'
    AND (SELECT count(*) FROM meeting_requests WHERE room=${room} AND user_id=${user} AND requested_at>now()-interval '1 minute')<30
    ON CONFLICT(room,user_id,attempt) DO UPDATE SET state='cancelled'
    WHERE meeting_requests.state IN ('waiting','approved')`]);
  return res.json({state:"cancelled"});
 }
 if(action==="status")queries.push(sql`UPDATE meeting_requests SET expires_at=least(requested_at+interval '10 minutes',clock_timestamp()+interval '75 seconds')
 WHERE room=${room} AND user_id=${user} AND attempt=${attempt} AND state='waiting'
 AND expires_at>clock_timestamp() AND expires_at<clock_timestamp()+interval '45 seconds'`);
 queries.push(sql`SELECT m.access_policy AS policy,u.plan,q.id,q.state,q.expires_at>clock_timestamp() AS valid,
 EXISTS(SELECT 1 FROM meeting_participants WHERE meeting_id=m.id AND user_id=${user} AND removed_at IS NOT NULL) AS removed,
 EXISTS(SELECT 1 FROM meeting_seats WHERE room=m.meeting_id AND user_id=m.host_id AND expires_at>clock_timestamp()) AS present,
 (SELECT count(*) FROM meeting_seats WHERE room=m.meeting_id AND expires_at>clock_timestamp())::int AS seats
 FROM meetings m JOIN users u ON u.id=m.host_id AND u.deleted_at IS NULL
 LEFT JOIN meeting_requests q ON q.room=m.meeting_id AND q.user_id=${user} AND q.attempt=${attempt}
 WHERE m.meeting_id=${room} AND m.status='active'`);
 const [r]=(await sql.transaction(queries)).at(-1);
 let state="ended";
 if(r){
 const active=r.valid&&["waiting","approved"].includes(r.state)
 state=r.removed?"removed":r.state==="denied"?"denied":r.policy.locked?(active?"paused":"locked"):
 !active?(action==="request"&&!r.id?"busy":"expired"):
 !r.present&&!r.policy.before?"absent":
 r.seats>=limits(r.plan).maxParticipants-(r.present?0:1)?"full":
 r.state==="approved"?"approved":r.policy.mode==="open"?"open":"waiting";
 }
 return res.json({state});
}

export async function snapshot(room){
 const [m]=await sql`SELECT m.access_policy AS policy,u.plan,
 (SELECT count(*)::int FROM meeting_seats WHERE room=${room} AND expires_at>now()) AS seats,
 COALESCE((SELECT json_agg(json_build_object('id',r.id::text,'name',p.name,'image',p.image,'at',r.requested_at) ORDER BY r.id)
 FROM meeting_requests r JOIN users p ON p.id=r.user_id AND p.deleted_at IS NULL
 WHERE r.room=${room} AND r.state='waiting' AND r.expires_at>now()),'[]') AS requests
 FROM meetings m JOIN users u ON u.id=m.host_id WHERE m.meeting_id=${room} AND m.status='active'`;
 return m ? {policy:m.policy,requests:m.requests,capacity:limits(m.plan).maxParticipants,seats:m.seats}:false;
}

export async function decide(room,host,{action,ids,patch},capacity) {
 if(action==="settings"){
  const entries=Object.entries(patch||{});
  if(Array.isArray(patch)||!entries.length||!entries.every(([k,v])=>k==="mode"?["approval","open"].includes(v):
   ["locked","before","invite","rejoin"].includes(k)&&typeof v==="boolean"))return false;
  const [,rows]=await sql.transaction([lock(room),sql`UPDATE meetings SET access_policy=access_policy || ${JSON.stringify(patch)}::jsonb
    WHERE meeting_id=${room} AND host_id=${host} AND status='active' RETURNING access_policy`]);
  return rows[0]?{policy:rows[0].access_policy}:false;
 }
 if(!["admit","deny"].includes(action)||!Array.isArray(ids)||!ids.length||ids.length>500||
 !ids.every(i=>typeof i==="string"&&/^\d{1,18}$/.test(i)))return false;
 const approve=action==="admit";
 const [,rows]=await sql.transaction([lock(room),sql`WITH eligible AS (
 SELECT q.id FROM meeting_requests q JOIN meetings m ON q.room=m.meeting_id JOIN users u ON u.id=q.user_id
 WHERE q.room=${room} AND q.state='waiting' AND q.id=ANY(${ids}::bigint[]) AND q.expires_at>clock_timestamp()
 AND u.deleted_at IS NULL AND m.status='active' AND m.host_id=${host} AND m.access_policy->>'locked' IS DISTINCT FROM 'true'
 AND NOT EXISTS (SELECT 1 FROM meeting_participants p WHERE p.meeting_id=m.id AND p.user_id=q.user_id AND removed_at IS NOT NULL)
 ORDER BY q.id LIMIT CASE WHEN ${approve}::boolean THEN greatest(0,${capacity}::int -
 (SELECT count(*) FROM meeting_seats WHERE room=${room} AND expires_at>clock_timestamp()) -
 (SELECT count(*) FROM meeting_requests WHERE room=${room} AND state='approved' AND expires_at>clock_timestamp())) END
 ) UPDATE meeting_requests SET state=${approve?"approved":"denied"},decided_by=${host},decided_at=clock_timestamp(),
 expires_at=clock_timestamp()+interval '60 seconds' WHERE id IN(SELECT id FROM eligible) RETURNING id`]);
 return {changed:rows.length};
}
