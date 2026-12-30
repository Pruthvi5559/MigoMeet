import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { socket } from "../config/socket";
import { audioMonitor } from "../lib/deliveryStats";
import { errorText } from "../utils";
import { chime } from "./useAdmission";
import { useListening } from "./useListening";
import { usePersonCheck } from "./usePersonCheck";
import { useApi } from "./workspace";

const unanswered = ["open", "no_response", "unreachable", "uncertain"];
const askable = ["contact", "availability", "context"];
const spokeFor = 1500;

// Keeps the newest version of each row, so a delayed update never wins.
const upsert = (old, rows, key = "id") => {
  const next = new Map(old.map((row) => [row[key], row]));
  for (const row of rows) if (!(next.get(row[key])?.version > row.version)) next.set(row[key], row);
  return [...next.values()];
};
const oncePerPerson = (peers) => [...new Map(peers.filter((p) => !p.isHost).map((p) => [p.userId, p])).values()];

export function useParticipation(roomId, { host, user, rtc }) {
  const { admitted, status, speaking, remoteUsers, audioEnabled, screenShareEnabled, quality } = rtc;
  const api = useApi();
  const [requests, setRequests] = useState([]);
  const [room, setRoom] = useState({
    decisions: [], topics: [], actions: [], roles: [], states: [], helps: [], summaries: [], suggestions: [],
    policy: null, consents: {}, checkpoint: null, fresh: [],
  });
  const [failed, setFailed] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hidden, setHidden] = useState([]);
  const [engaged, setEngaged] = useState([]);
  const [match, setMatch] = useState(null);
  const [flags, setFlags] = useState({});
  const userId = user.id;
  const patch = useCallback((next) => setRoom((old) => ({ ...old, ...(typeof next === "function" ? next(old) : next) })), []);

  // Every action has its own key. If the answer gets lost, trying again with
  // the same key can never apply it twice.
  const call = useCallback(
    async (action, data = {}) => {
      const message = { roomId, op: crypto.randomUUID(), ...data };
      for (let attempt = 0; attempt < 2 && socket.connected; attempt++) {
        try {
          return await socket.timeout(8000).emitWithAck(action.includes("-") ? action : "participation-" + action, message);
        } catch {
          // Timed out. The second attempt repeats the same key.
        }
      }
      return false;
    },
    [roomId],
  );
  const act = useCallback(
    async (action, data) => {
      const ok = await call(action, data);
      if (!ok) toast.error("Not confirmed. Check your connection and try again.", { id: "participation" });
      return ok;
    },
    [call],
  );
  const rest = useCallback(
    async (path, method, data) => {
      try {
        return await api("/" + roomId + path, { method, data });
      } catch (error) {
        toast.error(error.response?.data?.error || errorText(error), { id: "participation" });
        return false;
      }
    },
    [api, roomId],
  );

  // Notify after React commits a live decision, never while replaying state updates.
  useEffect(() => {
    const latest = room.decisionNotice;
    if (latest) toast(`${latest.topic}: ${latest.choice}`, { id: "decision", duration: 5000 });
  }, [room.decisionNotice]);

  // Cards seen while open stay up after a reply, to show what the host sees.
  const merge = useCallback((rows) => {
    const open = rows.filter((r) => r.state === "open" && r.targetId === userId).map((r) => r.id);
    if (open.length) setEngaged((old) => [...new Set([...old, ...open])]);
    setRequests((old) => upsert(old, rows).sort((a, b) => a.id - b.id));
  }, [userId]);

  useEffect(() => {
    const add = (list, key) => (row) => row && patch((old) => ({ [list]: upsert(old[list], [row], key) }));
    const events = {
      "participation-update": (request) => merge([request]),
      "verification-offer": (request) => merge([request]),
      "participation-status": add("states", "userId"),
      "host-review-required": add("states", "userId"),
      "participation-nudge": add("helps"),
      "context-reminder": add("helps"),
      "catchup-ready": (summary) =>
        patch((old) => ({ summaries: upsert(old.summaries, [summary]), fresh: [...old.fresh, summary.id] })),
      "participation-suggestion": add("suggestions"),
      "participation-role": add("roles", "userId"),
      "participation-match": (found) => {
        setMatch(found);
        setHidden((old) => old.filter((id) => id !== found.id));
      },
      "participation-checkpoint": (checkpoint) => patch({ checkpoint }),
      "participation-plan": (plan) => patch(plan),
      "participation-decisions": (decisions) =>
        patch((old) => {
          const latest = decisions.at(-1);
          if (latest && +latest.id > +(old.decisions.at(-1)?.id || 0))
            return { decisions, decisionNotice: latest };
          return { decisions };
        }),
      "consent-changed": (consents) => patch({ consents }),
      // Changed terms need a new yes, so old answers no longer apply.
      "meeting-policy-update": ({ policy, ended }) =>
        patch((old) => ({ policy, consents: Object.fromEntries(Object.entries(old.consents).filter(([name]) => !ended.includes(name))) })),
      "participation-flags": ({ socketId, ...mine }) => {
        if (socketId === socket.id) setFlags((old) => ({ ...old, ...mine }));
      },
    };
    for (const [name, handler] of Object.entries(events)) socket.on(name, handler);
    return () => {
      for (const [name, handler] of Object.entries(events)) socket.off(name, handler);
    };
  }, [merge, patch]);

  const own = useRef(flags);
  useEffect(() => {
    own.current = flags;
  }, [flags]);
  useEffect(() => {
    if (!admitted) return;
    let alive = true,
      timer;
    async function load() {
      const data = await call("state");
      if (!alive) return;
      setFailed(!data);
      if (!data) return void (timer = setTimeout(load, 3000));
      const { now, requests: rows, interventions, ...rest } = data;
      setOffset(now - Date.now());
      merge(rows);
      patch({ ...rest, helps: interventions });
    }
    load();
    // A new connection takes a new seat, so repeat what this person chose.
    const { away, delegate } = own.current;
    if (away) call("flags", { away });
    if (delegate) call("flags", { delegate });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [admitted, call, merge, patch]);

  // Nobody is asked anything automatically while presenting or cut off.
  const trouble = ["poor", "lost"].includes(quality);
  useEffect(() => {
    if (admitted && !host) call("flags", { presenting: !!screenShareEnabled, trouble });
  }, [admitted, host, screenShareEnabled, trouble, call]);

  async function setFlag(change) {
    if (await act("flags", change)) setFlags((old) => ({ ...old, ...change }));
  }

  // Requests put to this person.
  const latest = useMemo(() => requests.findLast((r) => r.targetId === userId), [requests, userId]);
  const card =
    latest && latest.state !== "withdrawn" && !hidden.includes(latest.id) &&
    ((unanswered.includes(latest.state) && !latest.note && latest.counted !== false) || engaged.includes(latest.id)) ? latest : null;
  const openId = card?.state === "open" ? card.id : null;
  const hide = useCallback((id) => setHidden((old) => [...old, id]), []);

  const monitor = useRef(null);
  const people = useRef(remoteUsers);
  useEffect(() => {
    people.current = remoteUsers;
  }, [remoteUsers]);
  useEffect(() => {
    if (host || !admitted) return;
    monitor.current = audioMonitor(() => people.current.find((p) => p.isHost && p.audioTrack)?.audioTrack);
    return () => monitor.current.stop();
  }, [host, admitted]);

  const pendingId = latest?.state === "open" ? latest.id : null;
  const [from, to] = latest?.spoken ? [Date.parse(latest.spokenFrom) - offset, Date.parse(latest.spokenTo) - offset] : [];
  useEffect(() => {
    if (!pendingId || !admitted) return;
    call("receipt", { id: pendingId, type: "ack" });
    chime();
  }, [pendingId, admitted, call]);
  useEffect(() => {
    if (!pendingId || !admitted || from === undefined) return;
    monitor.current?.quality(from, to).then((clear) => call("receipt", { id: pendingId, type: "audio", quality: clear }));
  }, [pendingId, from, to, admitted, call]);
  useEffect(() => {
    if (pendingId && status === "Reconnecting") call("receipt", { id: pendingId, type: "dropped" });
  }, [pendingId, status, call]);
  const shown = useCallback((id) => call("receipt", { id, type: "shown" }), [call]);

  // When this person last spoke, so a question asked out loud can be matched
  // to the sound that arrived on the other side.
  const talk = useRef(null);
  useEffect(() => {
    const now = Date.now();
    if (speaking) talk.current = talk.current && now - talk.current.to < spokeFor ? { ...talk.current, to: Infinity } : { from: now, to: Infinity };
    else if (talk.current) talk.current.to = now;
  }, [speaking]);
  const lastSpoken = useCallback(() => talk.current && { from: talk.current.from, to: Math.min(talk.current.to, Date.now()) }, []);

  // Speaking for a moment while a question is open might be the answer. Only
  // this person can say so. Nothing about the speech itself is kept.
  const [aloud, answerAloud] = useState(null);
  const [spoke, setSpoke] = useState(null);
  const listenFor = card && card.kind !== "device" && (openId || (aloud === card.id && unanswered.includes(card.state))) ? card.id : null;
  const spoken = useRef({});
  useEffect(() => {
    if (!listenFor || !speaking || spoke === listenFor) return;
    if (spoken.current.id !== listenFor) spoken.current = { id: listenFor, ms: 0 };
    const start = Date.now();
    const timer = setTimeout(() => {
      setSpoke(listenFor);
      if (openId) call("receipt", { id: listenFor, type: "spoke" });
    }, Math.max(0, spokeFor - spoken.current.ms));
    return () => {
      clearTimeout(timer);
      spoken.current.ms += Date.now() - start;
    };
  }, [listenFor, openId, speaking, spoke, call]);
  const confirm = card && unanswered.includes(card.state) && (match?.id === card.id ? "chat" : spoke === card.id ? "voice" : null);
  function clearConfirm() {
    setMatch(null);
    setSpoke(null);
    spoken.current = {};
  }

  // Speech becomes text in each person's own browser, and only while the host
  // allows it, everyone here agrees and that person shares their microphone.
  const { policy, consents } = room;
  const guests = oncePerPerson(remoteUsers).filter((p) => p.userId !== userId);
  const agreed = guests.filter((p) => p.listen).length;
  const everyone = agreed === guests.length && (host ? guests.length > 0 : consents.listening === true);
  const heard = useCallback(
    (text) => {
      const at = talk.current && { from: Date.now() - talk.current.from, to: Math.max(0, Date.now() - talk.current.to) };
      call("segment", { segmentId: crypto.randomUUID(), text: text.trim().slice(0, 1000), ...(at?.from < 60_000 && at) });
    },
    [call],
  );
  const listening = useListening(!!(admitted && policy?.speech && everyone && audioEnabled && (host || consents.microphone)), heard);

  const observed = useCallback((change) => call("presence-observation", change), [call]);
  usePersonCheck(!!(admitted && !host && policy?.camera && consents.camera), rtc.videoEnabled ? rtc.localVideoTrack : null, observed);

  // Things that wait for this person, apart from questions.
  const [closed, setClosed] = useState([]);
  const close = useCallback((id) => setClosed((old) => [...old, id]), []);
  const open = (id) => !closed.includes(id);
  const help = room.helps.findLast((h) => h.userId === userId && askable.includes(h.kind) && !h.resolution && open("help" + h.id));
  const suggestions = room.suggestions.filter((s) => open("draft" + s.id));

  return {
    ...room, userId, requests, failed, offset, card, latest, shown, hide, act, call, rest, flags, setFlag, aloud, answerAloud, close,
    confirm, clearConfirm, match, help, lastSpoken, suggestions,
    catchup: room.summaries.findLast((s) => !host && room.fresh.includes(s.id) && open("summary" + s.id)),
    quiz: !host && room.checkpoint && !room.checkpoint.mine && open("check" + room.checkpoint.id) ? room.checkpoint : null,
    review: host ? room.states.find((s) => s.status === "review" && guests.some((g) => g.userId === s.userId) && open(`review${s.userId}:${s.version}`)) : null,
    listening: { ...listening, wanted: !!policy?.speech, agreed, total: guests.length },
    askFor: !host && policy ? (policy.speech && consents.listening === undefined ? "listening" : policy.camera && consents.camera === undefined ? "camera" : null) : null,
    async consent(features) {
      for (const [feature, granted] of Object.entries(features)) if (!(await act("consent-update", { feature, granted }))) return false;
      return true;
    },
    async change(next) {
      const saved = await rest("/policy", "PATCH", { ...next, version: policy.version });
      if (saved) patch({ policy: saved.policy });
      return !!saved;
    },
    // "away" means they are on a break. The host can still insist.
    async ask({ spokenAt, suggestion, ...data }) {
      const now = Date.now();
      const spokenAgo = data.spoken && spokenAt ? { from: now - spokenAt.from, to: now - spokenAt.to } : undefined;
      const { targetId, question, kind, seconds } = data;
      const ok = suggestion
        ? await call("suggestion", { id: suggestion, action: "use", edits: { targetId, question, kind, seconds } })
        : await call("ask", { ...data, spokenAgo });
      if (ok === "away") toast("They are on a break.", { id: "participation" });
      else if (ok) toast.success("Sent", { id: "participation" });
      else toast.error("Not sent. They may have left or already have an open question.", { id: "participation" });
      if (ok === true && suggestion) close("draft" + suggestion);
      return ok;
    },
    async use(id, edits) {
      const ok = await act("suggestion", { id, action: "use", edits });
      if (ok === "away") toast("They are on a break. You can ask again later.", { id: "participation" });
      close("draft" + id);
      return ok;
    },
    dismiss(id) {
      close("draft" + id);
      call("suggestion", { id, action: "dismiss" });
    },
    async respond(id, type, text) {
      const ok = type === "chat" ? await act("link", { id, messageId: match.messageId }) : await act("respond", { id, type, text });
      if (ok) {
        clearConfirm();
        answerAloud(null);
        setEngaged((old) => (old.includes(id) ? old : [...old, id]));
      }
      return ok;
    },
  };
}
