import { sql } from "../../config/db.js";
import { modes, roles } from "../automation/rules.js";
import { retentionDays } from "./retention.js";
import { aiReady } from "../intelligence/worker.js";

// Each optional feature stays off until the host allows it, and then until the
// person it concerns agrees. Turning one off never affects the others.
//   speech  notice questions said out loud      listening, microphone
//   camera  optional camera check-ins           camera
//   device  optional device checks after three missed replies
//   ai      send agreed speech to the AI service
const switches = ["speech", "camera", "device", "ai"];
export const features = { listening: "speech", microphone: "speech", camera: "camera" };
const defaults = { speech: false, camera: false, device: true, ai: false };

const shape = (row) => ({
  mode: row?.mode ?? "discussion",
  asking: row?.asking ?? "off",
  gapMinutes: row?.gap_minutes ?? 10,
  ...defaults,
  ...row?.automation,
  retentionDays: Math.min(row?.retention_days ?? retentionDays, retentionDays),
  currentTopic: row?.current_topic ?? null,
  version: row?.version ?? 1,
  aiReady: aiReady(),
});

export async function policy(meetingId) {
  const [row] = await sql`SELECT mode,asking,gap_minutes,automation,retention_days,version,current_topic::text AS current_topic
    FROM meeting_policies WHERE meeting_id=${meetingId}`;
  return shape(row);
}

const allowed = {
  mode: (v) => modes.includes(v),
  asking: (v) => ["off", "suggest", "send"].includes(v),
  gapMinutes: (v) => Number.isInteger(v) && v >= 5 && v <= 60,
  retentionDays: (v) => Number.isInteger(v) && v >= 1 && v <= retentionDays,
  ...Object.fromEntries(switches.map((name) => [name, (v) => typeof v === "boolean"])),
};

// Returns the new policy, or null. `version` stops one tab undoing another.
export async function changePolicy(meetingId, patch, version = null) {
  const entries = Object.entries(patch || {});
  if (!entries.length || !entries.every(([name, value]) => Object.hasOwn(allowed, name) && allowed[name](value))) return null;
  if (patch.ai && !aiReady()) return null;
  if (version !== null && !Number.isInteger(version)) return null;
  const automation = JSON.stringify(Object.fromEntries(entries.filter(([name]) => switches.includes(name))));
  await sql`INSERT INTO meeting_policies(meeting_id) VALUES(${meetingId}) ON CONFLICT DO NOTHING`;
  const rows = await sql`UPDATE meeting_policies SET mode=COALESCE(${patch.mode ?? null},mode),
      asking=COALESCE(${patch.asking ?? null},asking), gap_minutes=COALESCE(${patch.gapMinutes ?? null}::int,gap_minutes),
      retention_days=COALESCE(${patch.retentionDays ?? null}::int,retention_days),
      automation=automation || ${automation}::jsonb, version=version+1, updated_at=clock_timestamp()
    WHERE meeting_id=${meetingId} AND (${version}::int IS NULL OR version=${version}) RETURNING meeting_id`;
  if (!rows.length) return null;
  // Agreement was given for the terms at the time. Changed terms need a new yes.
  const ended = Object.entries(features)
    .filter(([, needs]) => needs in patch || (needs === "speech" && "ai" in patch)).map(([feature]) => feature);
  if (ended.length)
    await sql`UPDATE meeting_consents SET withdrawn_at=clock_timestamp()
      WHERE meeting_id=${meetingId} AND feature=ANY(${ended}::text[]) AND withdrawn_at IS NULL`;
  if (patch.camera === false) await sql`DELETE FROM participation_evidence WHERE meeting_id=${meetingId} AND source='camera'`;
  return { ...(await policy(meetingId)), ended };
}

export async function consents(meetingId, user) {
  const rows = await sql`SELECT feature,granted FROM meeting_consents
    WHERE meeting_id=${meetingId} AND user_id=${user} AND withdrawn_at IS NULL`;
  return Object.fromEntries(rows.map((row) => [row.feature, row.granted]));
}

export async function setConsent(meetingId, user, { feature, granted }) {
  if (!Object.hasOwn(features, feature) || typeof granted !== "boolean") return false;
  const now = await policy(meetingId);
  if (granted && !now[features[feature]]) return false;
  await sql.transaction([
    sql`SELECT id FROM meetings WHERE id=${meetingId} FOR UPDATE`,
    sql`UPDATE meeting_consents SET withdrawn_at=clock_timestamp()
      WHERE meeting_id=${meetingId} AND user_id=${user} AND feature=${feature} AND withdrawn_at IS NULL`,
    sql`INSERT INTO meeting_consents(meeting_id,user_id,feature,granted,policy_version)
      VALUES(${meetingId},${user},${feature},${granted},${now.version})`,
  ]);
  if (feature === "camera" && !granted)
    await sql`DELETE FROM participation_evidence WHERE meeting_id=${meetingId} AND user_id=${user} AND source='camera'`;
  return true;
}

// Speech is only read while everyone present has agreed. A new arrival has not
// answered yet, so it pauses by itself. A person's own microphone needs its own yes.
export async function mayListen(room, meetingId, user, host) {
  if (!(await policy(meetingId)).speech) return false;
  const [row] = await sql`SELECT NOT EXISTS (
      SELECT 1 FROM meeting_seats s WHERE s.room=${room} AND s.expires_at>clock_timestamp() AND s.user_id<>${host}
        AND NOT EXISTS (SELECT 1 FROM meeting_consents c WHERE c.meeting_id=${meetingId} AND c.user_id=s.user_id
          AND c.feature='listening' AND c.granted AND c.withdrawn_at IS NULL)) AS agreed`;
  return row.agreed && (user === host || (await consents(meetingId, user)).microphone === true);
}

export async function rolesOf(meetingId, user = null) {
  return sql`SELECT user_id AS "userId",role,responsibility FROM meeting_roles
    WHERE meeting_id=${meetingId} AND (${user}::text IS NULL OR user_id=${user}) ORDER BY user_id`;
}

export async function setRole(meetingId, { userId, role = "contributor", responsibility = "" }) {
  const text = typeof responsibility === "string" && responsibility.trim().length <= 80 ? responsibility.trim() : null;
  if (typeof userId !== "string" || !roles.includes(role) || text === null) return false;
  const rows = await sql`INSERT INTO meeting_roles(meeting_id,user_id,role,responsibility)
    SELECT p.meeting_id,p.user_id,${role},${text} FROM meeting_participants p JOIN meetings m ON m.id=p.meeting_id
    WHERE p.meeting_id=${meetingId} AND p.user_id=${userId} AND p.user_id<>m.host_id LIMIT 1
    ON CONFLICT(meeting_id,user_id) DO UPDATE SET role=EXCLUDED.role,responsibility=EXCLUDED.responsibility,
      updated_at=clock_timestamp() RETURNING user_id`;
  return rows.length > 0;
}
