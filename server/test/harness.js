// An isolated database, media service and sign-in shared by the server tests.
import { before, after, mock } from "node:test";
import { createServer } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";

// Replace configuration before any application module loads.
Object.assign(process.env, {
  DATABASE_URL: "postgres://test:test@localhost/isolated",
  CLERK_SECRET_KEY: "fixture",
  LIVEKIT_API_KEY: "fixture",
  LIVEKIT_API_SECRET: "x".repeat(40),
  LIVEKIT_URL: "ws://localhost",
  DOTENV_CONFIG_PATH: "test/no-env-file",
  ORIGINS: "",
});
export const { RoomServiceClient, TrackSource } = await import("livekit-server-sdk");
export const mediaCalls = [];
for (const name of ["updateParticipant", "removeParticipant", "deleteRoom", "mutePublishedTrack"]) {
  mock.method(RoomServiceClient.prototype, name, async (...args) => {
    mediaCalls.push([name, ...args]);
    if (name === "updateParticipant")
      return {
        tracks: [
          { source: TrackSource.MICROPHONE, sid: "mic" },
          { source: TrackSource.CAMERA, sid: "cam" },
        ],
      };
  });
}
const db = new PGlite();
export function sql(parts, ...values) {
  const query = parts.reduce((s, p, i) => s + (i ? "$" + i : "") + p, "");
  const run = async (tx) => (await tx.query(query, values)).rows;
  // Match Neon's lazy tagged query interface for transactions.
  // oxlint-disable-next-line unicorn/no-thenable
  return { run, then: (resolve, reject) => run(db).then(resolve, reject) };
}
sql.transaction = (queries) =>
  db.transaction(async (tx) => {
    const results = [];
    for (const query of queries) results.push(await query.run(tx));
    return results;
  });
mock.module("@neondatabase/serverless", { exports: { neon: () => sql } });
mock.module("@clerk/express", {
  exports: {
    clerkMiddleware: () => (_req, _res, next) => next(),
    getAuth: (req) => ({ userId: req.headers.authorization?.replace(/^Bearer /, ""), has: () => false }),
    clerkClient: { users: { getUser: async (id) => ({ id, firstName: id }) } },
    verifyToken: async (sub) => ({ sub, exp: Date.now() / 1000 + (sub === "expires" ? 0.5 : 300) }),
  },
});
mock.module("@clerk/express/webhooks", {
  exports: {
    verifyWebhook: async (req) => JSON.parse(req.body.toString()),
  },
});
const { initDB } = await import("../config/db.js");
const { server, io, lifecycle } = await import("../server.js");
export { io, lifecycle };
export let url;
before(async () => {
  await initDB();
  await initDB();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  await new Promise((resolve) => io.close(resolve));
  await lifecycle.drain();
  await db.close();
});
export async function api(path, user, body, method = body ? "POST" : "GET") {
  const response = await fetch(url + "/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", authorization: user || "" },
    body: JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}
export function event(client, name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Missing " + name)), 5000);
    client.once(name, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}
export function peer(t, token, roomId, endpoint = url,attempt) {
  const client = connect(endpoint, { auth: { token }, transports: ["websocket"], forceNew: true });
  t.after(() => client.disconnect());
  client.on("connect", () => {
    client.emit("join-room", { roomId,attempt });
    client.emit("join-room", { roomId,attempt });
  });
  return client;
}
export async function questionRoom(t, name, guests) {
  const { meeting } = await api("meetings", name, { access: { mode: "open", before: true } });
  const roomId = meeting.meetingId;
  const join = async (user, endpoint) => {
    const client = peer(t, user, roomId, endpoint);
    await event(client, "livekit-token");
    return client;
  };
  const host = await join(name);
  const people = [];
  for (const guest of guests) people.push(await join(guest));
  const rpc = (client, action, data = {}) =>
    client.timeout(5000).emitWithAck("participation-" + action, { roomId, ...data });
  const mine = async (client) => (await rpc(client, "state")).requests;
  const expire = async () => {
    await sql`UPDATE participation_requests SET deadline=now()-interval '1 second' WHERE state='open' AND meeting_id=${meeting.id}`;
    await lifecycle.settle();
  };
  const deliver = async (client) => {
    const { id } = (await mine(client)).at(-1);
    for (const type of ["ack", "shown"]) await rpc(client, "receipt", { id, type });
    return id;
  };
  const say = (client, text) => client.timeout(5000).emitWithAck("send-message", { roomId, message: { text } });
  const rest = (path, user, body, method) => api("meetings/" + roomId + "/" + path, user, body, method);
  return { roomId, meeting, join, host, people, rpc, mine, expire, deliver, say, rest };
}


// A second server process sharing the same database.
export async function secondServer(t) {
  const { setupSocketIO } = await import("../socket.js");
  const http = createServer();
  const other = new Server(http);
  const state = setupSocketIO(other);
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => other.close(resolve));
    await state.drain();
  });
  return { url: "http://127.0.0.1:" + http.address().port, state };
}
