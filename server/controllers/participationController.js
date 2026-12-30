import { sql } from "../config/db.js";
import { addNote, records } from "../services/participation.js";
import { actions, decisions, summaries, topics } from "../services/intelligence/context.js";
import { interventions } from "../services/automation/interventions.js";
import { states } from "../services/evidence/states.js";
import { consents, policy, rolesOf } from "../services/privacy/policy.js";
import { meetingIdPattern } from "../services/meetingPolicy.js";

// Every route names a meeting. Only the host and people who were in it get past here.
export const member = async (req, res, next) => {
  const code = req.params.id;
  const [meeting] = meetingIdPattern.test(code)
    ? await sql`SELECT m.id,m.meeting_id AS room,m.host_id AS "hostId",m.status FROM meetings m WHERE m.meeting_id=${code}
        AND (m.host_id=${req.user.id} OR EXISTS (SELECT 1 FROM meeting_participants p
          WHERE p.meeting_id=m.id AND p.user_id=${req.user.id}))` : [];
  if (!meeting) return res.status(404).json({ error: "Session details not found" });
  req.meeting = meeting;
  req.isHost = meeting.hostId === req.user.id;
  next();
};
export const hostOnly = (req, res, next) => (req.isHost ? next() : res.status(403).json({ error: "Only the host can do this." }));
export const active = (req, res, next) =>
  req.meeting.status === "active" ? next() : res.status(409).json({ error: "This meeting has ended." });

const hub = (req) => req.app.locals.participation;
const mine = (req) => (req.isHost ? null : req.user.id);
const answer = (res, ok, body = { saved: true }) =>
  ok ? res.json(body) : res.status(400).json({ error: "That could not be saved. It may have changed since you opened it." });

export const getParticipation = async (req, res) => {
  const { id } = req.meeting;
  const settings = await policy(id);
  res.json({
    host: req.isHost,
    retentionDays: settings.retentionDays,
    requests: await records(id, { user: mine(req) }),
    decisions: await decisions(id),
    actions: await actions(id),
    interventions: await interventions(id, { user: mine(req) }),
    states: await states(id, mine(req)),
    summaries: await summaries(id, mine(req)),
  });
};

export const correctParticipation = async (req, res) => {
  const { id, text, op } = req.body || {};
  if (!(await addNote(id, req.meeting.id, req.user.id, text, op))) return res.status(400).json({ error: "The correction could not be saved." });
  await hub(req)?.publish(req.meeting, id, { settled: true });
  res.json({ saved: true });
};

export const getPolicy = async (req, res) => res.json({ policy: await policy(req.meeting.id) });
export const patchPolicy = async (req, res) => {
  const { version = null, ...patch } = req.body || {};
  const next = await hub(req).updatePolicy(req.meeting, patch, version);
  answer(res, next, { policy: next });
};

export const postConsent = async (req, res) => {
  const ok = await hub(req).consent(req.meeting, req.user.id, req.body || {});
  answer(res, ok, { consents: ok && (await consents(req.meeting.id, req.user.id)) });
};

export const getRoles = async (req, res) => res.json({ roles: await rolesOf(req.meeting.id, mine(req)) });
export const putRoles = async (req, res) => {
  const list = req.body?.roles;
  if (!Array.isArray(list) || !list.length || list.length > 100) return answer(res, false);
  for (const item of list) if (!(await hub(req).assign(req.meeting, item || {}))) return answer(res, false);
  res.json({ roles: await rolesOf(req.meeting.id) });
};

export const getContext = async (req, res) => {
  const { id } = req.meeting;
  res.json({ topics: await topics(id), decisions: await decisions(id), actions: await actions(id) });
};

export const getSummary = async (req, res) => res.json({ summaries: await summaries(req.meeting.id, mine(req)) });
// A draft is only text for the host to edit. Nothing is shared until it comes back approved.
export const postSummary = async (req, res) => {
  if (req.body?.draft === true) return res.json({ text: await hub(req).write(req.meeting, true) });
  const summary = await hub(req).share(req.meeting, req.body || {});
  answer(res, summary, { summary });
};

export const getInsights = async (req, res) => {
  const { id } = req.meeting;
  res.json({
    host: req.isHost,
    states: await states(id, mine(req)),
    interventions: await interventions(id, { user: mine(req) }),
    requests: await records(id, { user: mine(req) }),
  });
};

export const postReview = async (req, res) => answer(res, await hub(req).resolveConcern(req.meeting, req.body || {}));
