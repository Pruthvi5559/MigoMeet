import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { sql } from "../config/db.js";
import { confirmDevice, declineDevice } from "./participation.js";

// A confirmed check shows that someone unlocked an enrolled device at that
// moment. It does not identify the person, and biometrics never leave the device.
const openCheck = async (id, user) => {
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return null;
  const [row] = await sql`SELECT id::text AS id FROM participation_requests
    WHERE id=${id}::bigint AND target_user_id=${user} AND kind='device' AND state IN ('open','no_response')`;
  return row;
};
const passkeys = (user) => sql`SELECT id,public_key,counter::int AS counter,transports
  FROM participation_passkeys WHERE user_id=${user}`;

export async function beginCheck(id, user, origin, enroll = false) {
  if (!origin || !(await openCheck(id, user.userId))) return false;
  const rpID = new URL(origin).hostname;
  const saved = enroll === true ? [] : await passkeys(user.userId);
  const options = saved.length
    ? await generateAuthenticationOptions({
        rpID,
        userVerification: "required",
        allowCredentials: saved.map((key) => ({ id: key.id, transports: key.transports })),
      })
    : await generateRegistrationOptions({
        rpName: "MigoMeet",
        rpID,
        userName: user.userName,
        userID: new TextEncoder().encode(user.userId).slice(0, 64),
        authenticatorSelection: { userVerification: "required", residentKey: "discouraged" },
      });
  // The challenge belongs to this one check, works once and expires quickly.
  const method = saved.length ? "saved" : "new";
  await sql`UPDATE verification_attempts SET challenge=NULL,outcome='replaced' WHERE request_id=${id}::bigint AND outcome='started'`;
  await sql`INSERT INTO verification_attempts(request_id,user_id,method,challenge,expires_at)
    VALUES(${id}::bigint,${user.userId},${method},${options.challenge},clock_timestamp()+interval '2 minutes')`;
  return { enroll: !saved.length, options };
}

// Saying no, or having no way to do it, is recorded as inconclusive.
export async function skipCheck(id, userId, outcome) {
  if (!["declined", "unavailable"].includes(outcome) || !(await openCheck(id, userId))) return false;
  await sql`UPDATE verification_attempts SET challenge=NULL,outcome='replaced' WHERE request_id=${id}::bigint AND outcome='started'`;
  await sql`INSERT INTO verification_attempts(request_id,user_id,method,outcome,expires_at,finished_at)
    VALUES(${id}::bigint,${userId},'none',${outcome},clock_timestamp(),clock_timestamp())`;
  return declineDevice(id, userId, outcome);
}

export async function finishCheck(id, userId, origin, credential) {
  if (!origin || typeof credential?.id !== "string" || !(await openCheck(id, userId))) return false;
  // Reading the challenge uses it up, so the same unlock cannot be sent twice.
  const [check] = await sql`WITH found AS (
      SELECT id,challenge,method,expires_at FROM verification_attempts
      WHERE request_id=${id}::bigint AND user_id=${userId} AND outcome='started' AND challenge IS NOT NULL
      ORDER BY id DESC LIMIT 1 FOR UPDATE
    ) UPDATE verification_attempts a SET challenge=NULL,finished_at=clock_timestamp(),
        outcome=CASE WHEN found.expires_at>clock_timestamp() THEN 'failed' ELSE 'expired' END
      FROM found WHERE a.id=found.id RETURNING a.id,found.challenge,found.method,a.outcome`;
  if (!check || check.outcome === "expired") return false;
  const expected = {
    response: credential,
    expectedChallenge: check.challenge,
    expectedOrigin: origin,
    expectedRPID: new URL(origin).hostname,
    requireUserVerification: true,
  };
  try {
    if (credential.response?.attestationObject) {
      const { verified, registrationInfo } = await verifyRegistrationResponse(expected);
      if (!verified) return false;
      const key = registrationInfo.credential;
      await sql`INSERT INTO participation_passkeys(id,user_id,public_key,counter,transports)
        VALUES(${key.id},${userId},${Buffer.from(key.publicKey).toString("base64")},${key.counter},
          ${JSON.stringify(key.transports || [])}::jsonb) ON CONFLICT DO NOTHING`;
    } else {
      const key = (await passkeys(userId)).find((saved) => saved.id === credential.id);
      if (!key) return false;
      const { verified, authenticationInfo } = await verifyAuthenticationResponse({
        ...expected,
        credential: {
          id: key.id,
          publicKey: new Uint8Array(Buffer.from(key.public_key, "base64")),
          counter: key.counter,
          transports: key.transports,
        },
      });
      if (!verified) return false;
      await sql`UPDATE participation_passkeys SET counter=${authenticationInfo.newCounter} WHERE id=${key.id}`;
    }
  } catch (error) {
    console.error("Device check failed", error.name, error.message);
    return false;
  }
  await sql`UPDATE verification_attempts SET outcome='confirmed' WHERE id=${check.id}`;
  return confirmDevice(id, userId, check.method);
}
