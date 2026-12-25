import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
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
const { RoomServiceClient, TrackSource } = await import("livekit-server-sdk");
const mediaCalls = [];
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
function sql(parts, ...values) {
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
let url;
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
async function api(path, user, body) {
  const response = await fetch(url + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", authorization: user || "" },
    body: JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}
test("authentication, input, lookup, history and account deletion", async () => {
  assert.equal((await api("meetings/stats")).status, 401);
  assert.equal((await api("meetings", "a", { title: 1 })).status, 400);
  assert.equal((await api("meetings/abc-def-ghi", "a")).status, 404);
  const { meeting } = await api("meetings", "a", { title: " Call " });
  assert.equal(meeting.title, "Call");
  assert.equal((await api("meetings/" + meeting.meetingId, "b")).status, 200);
  assert.equal((await api("meetings/sessions/" + meeting.meetingId, "b")).status, 404);
  assert.deepEqual((await api("meetings/sessions", "b")).meetings, []);
  assert.equal((await api("meetings/sessions", "a")).meetings[0].participantCount, 0);
  await api("clerk", null, { type: "user.deleted", data: { id: "a" } });
  await api("clerk", null, { type: "user.updated", data: { id: "a", first_name: "Old" } });
  assert.equal((await api("meetings/stats", "a")).status, 401);
  assert.equal((await sql`SELECT status FROM meetings WHERE host_id='a'`)[0].status, "ended");
});
test("only one free slot remains at 29 creations", async () => {
  await api("meetings/stats", "quota");
  await sql`INSERT INTO meetings(meeting_id,host_id) SELECT 'fixture'||i,'quota' FROM generate_series(1,29) i`;
  const results = await Promise.all([api("meetings", "quota", {}), api("meetings", "quota", {})]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 403]);
  assert.equal((await api("meetings/stats", "quota")).monthlyCount, 30);
});

function event(client, name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Missing " + name)), 5000);
    client.once(name, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}
function peer(t, token, roomId, endpoint = url,attempt) {
  const client = connect(endpoint, { auth: { token }, transports: ["websocket"], forceNew: true });
  t.after(() => client.disconnect());
  client.on("connect", () => {
    client.emit("join-room", { roomId,attempt });
    client.emit("join-room", { roomId,attempt });
  });
  return client;
}
test("simultaneous joins, same account tabs, messages, reactions, moderation and end", async (t) => {
  const {
    meeting: { meetingId: roomId },
  } = await api("meetings", "host", {access:{mode:"open",before:true}});
  const host = peer(t, "host", roomId);
  const guest = peer(t, "guest", roomId);
  const tab = peer(t, "guest", roomId);
  await Promise.all([host, guest, tab].map((c) => event(c, "livekit-token")));
  const hand = event(host, "hand-raised");
  guest.emit("raise-hand", { roomId, raised: true });
  assert.equal((await hand).socketId, guest.id);
  const message = event(host, "receive-message");
  for (const text of [" ", "a".repeat(4001), " hello 👋 "])
    guest.emit("send-message", { roomId, message: { text } });
  const { id, text } = await message;
  assert.equal(text, "hello 👋");
  const send = (text) =>
    guest.timeout(2000).emitWithAck("send-message", { roomId, message: { id: "draft", text } });
  assert.equal(await send("retry"), true);
  assert.equal(await send("retry"), true);
  assert.equal(await send(" "), false);
  const update = event(guest, "message-reactions-updated");
  host.emit("toggle-message-reaction", { roomId, messageId: id, emoji: "👍" });
  assert.equal((await update).reactions[0].count, 1);
  const locked = event(guest, "moderation-applied");
  host.emit("moderate-participant", { roomId, targetSocketId: guest.id, action: "mute-audio" });
  assert.equal((await locked).action, "mute-audio");
  const denied = event(guest, "meeting-action-error");
  guest.emit("end-meeting", { roomId });
  await denied;
  const left = event(host, "user-left");
  tab.disconnect();
  await left;
  const history = async () => (await api("meetings/sessions/" + roomId, "host")).meeting;
  assert.equal((await history()).participants.find((p) => p.name === "guest").leftAt, null);
  const removed = event(guest, "participant-removed");
  host.emit("moderate-participant", { roomId, targetSocketId: guest.id, action: "remove-participant" });
  await removed;
  assert.match((await event(peer(t, "guest", roomId), "meeting-ended")).message, /removed/);
  const ended = event(host, "meeting-ended");
  host.emit("end-meeting", { roomId });
  await ended;
  assert.equal((await api("meetings/" + roomId, "host")).status, 400);
  const record = await history();
  assert.equal(record.participants.length, 2);
  assert.ok(record.participants.every((p) => p.leftAt));
  assert.equal(record.messages.length, 2);
  assert.ok(record.durationSeconds >= 0);
  assert.match((await event(peer(t, "late", roomId), "meeting-ended")).message, /ended/);
});
test("free capacity, host departure and rejoin", async (t) => {
  const {
    meeting: { meetingId: roomId },
  } = await api("meetings", "owner", {access:{mode:"open",before:true}});
  const owner = peer(t, "owner", roomId);
  await event(owner, "livekit-token");
  const clients = Array.from({ length: 9 }, (_, i) => peer(t, "p" + i, roomId));
  await Promise.all(clients.map((c) => event(c, "livekit-token")));
  assert.match((await event(peer(t, "extra", roomId), "meeting-ended")).message, /capacity/);
  assert.match((await api("meetings/" + roomId, "extra")).meeting.blocked, /capacity/);
  const left = event(clients[0], "user-left");
  owner.disconnect();
  await left;
  const returning = peer(t, "owner", roomId);
  const [others] = await Promise.all([event(returning, "all-users"), event(returning, "livekit-token")]);
  assert.equal(others.length, 9);
  assert.equal((await api("meetings/sessions", "owner")).meetings[0].participantCount, 10);
});

test("session expiry disconnects the tab without a fresh token", async (t) => {
  const {
    meeting: { meetingId },
  } = await api("meetings", "expires", {});
  const client = peer(t, "expires", meetingId);
  const [end] = await Promise.all([event(client, "meeting-ended"), event(client, "disconnect")]);
  assert.match(end.message, /expired/);
});

test("transport interruption reconnects with one attendance record", async (t) => {
  const {
    meeting: { meetingId },
  } = await api("meetings", "retry", {access:{mode:"open",before:true}});
  const client = peer(t, "retry", meetingId);
  await event(client, "livekit-token");
  const first = client.id;
  const joined = event(client, "livekit-token");
  client.io.engine.close();
  await joined;
  assert.notEqual(client.id, first);
  const record = (await api("meetings/sessions/" + meetingId, "retry")).meeting;
  assert.equal(record.participants.length, 1);
  assert.equal(record.participants[0].leftAt, null);
});

test("new socket server restores history and removal decisions from PostgreSQL", async (t) => {
  const { Server } = await import("socket.io");
  const { setupSocketIO } = await import("../socket.js");
  const {
    meeting: { meetingId: roomId },
  } = await api("meetings", "restart", {access:{mode:"open",before:true}});
  const host = peer(t, "restart", roomId);
  const guest = peer(t, "removed", roomId);
  await Promise.all([event(host, "livekit-token"), event(guest, "livekit-token")]);
  assert.equal(
    await host.timeout(2000).emitWithAck("send-message", { roomId, message: { text: "before" } }),
    true,
  );
  const removed = event(guest, "participant-removed");
  host.emit("moderate-participant", { roomId, targetSocketId: guest.id, action: "remove-participant" });
  await removed;
  host.disconnect();
  const next = new Server();
  const state = setupSocketIO(next);
  const { createServer } = await import("node:http");
  const http = createServer();
  next.attach(http);
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => next.close(resolve));
    await state.drain();
  });
  const join = (token) => {
    const client = connect("http://127.0.0.1:" + http.address().port, {
      auth: { token },
      reconnection: false,
    });
    client.on("connect", () => client.emit("join-room", { roomId }));
    return client;
  };
  assert.match((await event(join("removed"), "meeting-ended")).message, /removed/);
  assert.equal((await event(join("restart"), "chat-history"))[0].text, "before");
});

test("mobile browser and React video tile lifecycle", async (t) => {
  const { browserFlow } = await import("./browser.js");
  await browserFlow(
    t,
    url,
    async (code) => {
      await sql`INSERT INTO meetings(meeting_id,host_id,created_at)
            SELECT 'older'||i,'browser',NOW()-interval '1 day' FROM generate_series(1,21) i`;
      await sql`INSERT INTO meeting_messages(meeting_id,sender_name,text)
            SELECT m.id,'Fixture','history '||i FROM meetings m CROSS JOIN generate_series(1,51) i
            WHERE m.meeting_id=${code}`;
    },
    async (code) => {
      const guests=["Marcus","Hana","Oliver"].map(name=>({name,attempt:crypto.randomUUID()}));
 for(const {name,attempt} of guests)assert.equal((await api("meetings/"+code+"/waiting",name,{action:"request",attempt})).state,"waiting");
 return ()=>Promise.all(guests.map(({name,attempt})=>event(peer(t,name,code,url,attempt),"livekit-token")));
    },
  );
});

test("session and live chat pagination have no gaps with tied timestamps", async (t) => {
  const list = await api("meetings/sessions", "quota");
  assert.equal(list.meetings.length, 20);
  assert.equal(list.meetings[0].messages, undefined);
  const more = await api("meetings/sessions?before=" + list.nextBefore, "quota");
  assert.equal(new Set([...list.meetings, ...more.meetings].map((m) => m.id)).size, 30);
  const { meeting } = await api("meetings", "history", {access:{mode:"open",before:true}});
  const roomId = meeting.meetingId;
  await sql`INSERT INTO meeting_messages(meeting_id,sender_id,sender_name,text)
        SELECT ${meeting.id},'history','history','msg'||i FROM generate_series(1,105) i`;
  const path = "meetings/sessions/" + roomId;
  const found = (await api(path + "?q=msg101", "history")).meeting;
  assert.equal(found.messages.length, 1);
  assert.equal(found.messages[0].text, "msg101");
  const first = (await api(path, "history")).meeting;
  assert.equal(first.messageCount, 105);
  assert.equal(first.messages.length, 50);
  const second = (await api(path + "?before=" + first.nextBefore, "history")).meeting;
  assert.equal(second.messages[0].text, "msg6");
  const last = (await api(path + "?before=" + second.nextBefore, "history")).meeting;
  assert.equal(last.messages.length, 5);
  assert.equal(last.nextBefore, null);
  const client = peer(t, "history", roomId);
  const messages = await event(client, "chat-history");
  assert.equal(messages.length, 50);
  const older = event(client, "older-messages");
  client.emit("load-older", { roomId, before: messages[0].id });
  assert.equal((await older)[0].text, "msg6");
});

test("two servers share seats, roster, chat, locks, removal and meeting end", async (t) => {
  const { Server } = await import("socket.io");
  const { setupSocketIO } = await import("../socket.js");
  const { createServer } = await import("node:http");
  const http = createServer();
  const other = new Server(http);
  const state = setupSocketIO(other);
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve) => other.close(resolve));
    await state.drain();
  });
  const endpoint = "http://127.0.0.1:" + http.address().port;
  const {
    meeting: { meetingId: roomId },
  } = await api("meetings", "twoHost", {access:{mode:"open",before:true}});
  const host = peer(t, "twoHost", roomId);
  await event(host, "livekit-token");
  const joined = event(host, "user-joined");
  const guest = peer(t, "twoGuest", roomId, endpoint);
  const [others] = await Promise.all([event(guest, "all-users"), event(guest, "livekit-token")]);
  assert.equal(others[0].socketId, host.id);
  assert.equal((await joined).socketId, guest.id);
  assert.equal(await guest.timeout(2000).emitWithAck("media-ready", { roomId }), true);
 const up=event(host,"hand-raised");
 guest.emit("raise-hand",{roomId,raised:true});
 const hand=await up;
 const lowered=event(guest,"hand-raised");
 assert.equal(await host.timeout(3000).emitWithAck("lower-hands",{roomId,orders:[hand.handOrder]}),true);
 assert.equal((await lowered).raised,false);
 const message = event(host, "receive-message");
  guest.emit("send-message", { roomId, message: { text: "across nodes" } });
  assert.equal((await message).text, "across nodes");

  const act = (client, action) =>
    host.timeout(3000).emitWithAck("moderate-participant", { roomId, targetSocketId: client.id, action });
  const muted = event(guest, "moderation-applied");
  assert.equal(await act(guest, "mute-audio"), true);
  assert.equal((await muted).action, "mute-audio");
  const sources = (client) =>
    mediaCalls.findLast(
      ([name, room, id]) =>
        name === "updateParticipant" && room === roomId && id === "twoGuest:" + client.id,
    )[3].permission.canPublishSources;
  assert.ok(!sources(guest).includes(TrackSource.MICROPHONE));
  assert.ok(
    mediaCalls.some(
      ([method, room, id, sid, muted]) =>
        method === "mutePublishedTrack" &&
        room === roomId &&
        id === "twoGuest:" + guest.id &&
        sid === "mic" &&
        muted,
    ),
  );
  assert.ok(sources(guest).includes(TrackSource.CAMERA));
  const tab = peer(t, "twoGuest", roomId);
  const [lock] = await Promise.all([event(tab, "moderation-applied"), event(tab, "livekit-token")]);
  assert.equal(lock.action, "mute-audio");
  assert.equal(await tab.timeout(2000).emitWithAck("media-ready", { roomId }), true);
  assert.ok(!sources(tab).includes(TrackSource.MICROPHONE));
  assert.equal(await act(guest, "disable-video"), true);
  assert.deepEqual(sources(tab), [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]);
  assert.equal(await act(guest, "allow-audio"), true);
  assert.ok(sources(guest).includes(TrackSource.MICROPHONE));
  const seats = Array.from({ length: 7 }, (_, i) => peer(t, "seat" + i, roomId, i % 2 ? url : endpoint));
  await Promise.all(seats.map((client) => event(client, "livekit-token")));
  assert.match((await event(peer(t, "overflow", roomId, endpoint), "meeting-ended")).message, /capacity/);
  const details = (await api("meetings/sessions/" + roomId, "twoHost")).meeting;
  assert.equal(details.participants.length, 9);
  const identities = [guest, tab].map((c) => "twoGuest:" + c.id);
  const kicked = Promise.all([event(guest, "participant-removed"), event(tab, "participant-removed")]);
  assert.equal(await act(guest, "remove-participant"), true);
  await kicked;
  for (const identity of identities) {
    assert.ok(
      mediaCalls.some(
        ([method, room, id, opts]) =>
          method === "removeParticipant" && room === roomId && id === identity && opts.revokeTokenTs > 0n,
      ),
    );
  }
  const end = event(seats[0], "meeting-ended");
  host.emit("end-meeting", { roomId });
  await end;
  assert.ok(mediaCalls.some(([method, room]) => method === "deleteRoom" && room === roomId));
});

test("lease recovery frees orphan seats and closes only the final attendance", async (t) => {
  const { meeting } = await api("meetings", "leaseOwner", {access:{mode:"open",before:true}});
  const roomId = meeting.meetingId;
  const host = peer(t, "leaseOwner", roomId);
  await event(host, "livekit-token");
  await api("meetings/stats", "orphan");
  await sql`INSERT INTO meeting_participants(meeting_id,user_id,name) VALUES(${meeting.id},'orphan','Lost')`;
  for (const id of ["leaseOwner", "orphan"]) {
    const record = { userId: id, socketId: "lost-" + id };
    await sql`INSERT INTO meeting_seats(socket_id,owner,room,user_id,peer,expires_at)
            VALUES (${record.socketId},'dead',${roomId},${id},${JSON.stringify(record)}::jsonb,NOW()-interval '1 minute')`;
  }
  await lifecycle.recover();
  assert.equal((await sql`SELECT * FROM meeting_seats WHERE room=${roomId}`).length, 1);
  const { participants } = (await api("meetings/sessions/" + roomId, "leaseOwner")).meeting;
  assert.ok(participants.find((p) => p.name === "Lost").leftAt);
  assert.equal(participants.find((p) => p.name === "leaseOwner").leftAt, null);
});

test("search, sorting and role filters span authorized pages", async () => {
  const { meeting } = await api("meetings", "searcher", { title: "Unique kickoff" });
  await sql`INSERT INTO meetings(meeting_id,host_id,title,created_at) SELECT 'filter'||i,'searcher','Other',NOW()+interval '1 hour' FROM generate_series(1,24) i`;
  const path = "meetings/sessions?";
  assert.equal((await api(path + "recent=1", "searcher")).meetings.length, 4);
  const filtered = await api(path + "q=KICKOFF&role=hosted&status=active", "searcher");
  assert.equal(filtered.total, 1);
  assert.equal(filtered.meetings[0].meetingId, meeting.meetingId);
  assert.equal((await api(path + "q=kickoff", "outsider")).total, 0);
  assert.equal((await api(path + "role=attended", "searcher")).total, 0);
  assert.equal((await api(path + "from=bad", "searcher")).status, 400);
  assert.equal((await api(path + "to=2000-01-01T00:00:00Z", "searcher")).total, 0);
  const first = await api(path + "sort=oldest", "searcher");
  assert.equal(first.meetings[0].id, meeting.id);
  const more = await api(path + "sort=oldest&before=" + first.nextBefore, "searcher");
  assert.equal(new Set([...first.meetings, ...more.meetings].map((m) => m.id)).size, 25);
});

test("approval is private, single-use, cancellable and host controlled",async t=>{
 const {meeting:{meetingId:roomId}}=await api("meetings","chief",{});
 const attempt=crypto.randomUUID(), path="meetings/"+roomId+"/waiting";
 const wait=(action,nonce=attempt,name="visitor")=>api(path,name,{action,attempt:nonce});
 assert.equal((await wait("request")).state,"absent");
 const host=peer(t,"chief",roomId);
 await event(host,"livekit-token");
 const rpc=(c,e,data={})=>c.timeout(3000).emitWithAck(e,{roomId,...data});
 const list=()=>rpc(host,"admission-list");
 const change=(action,ids,patch)=>rpc(host,"admission-update",{action,ids,patch});
 assert.equal((await wait("status")).state,"waiting");
 await event(peer(t,"visitor",roomId,url,attempt),"meeting-ended");
 const ids=(await list()).requests.map(r=>r.id);
 assert.equal(ids.length,1);
 assert.equal((await change("settings",[],{locked:true})).policy.locked,true);
 assert.equal((await wait("status")).state,"paused");
 assert.equal((await change("admit",ids)).changed,0);
 await change("settings",[],{locked:false});
 assert.equal((await change("admit",ids)).changed,1);
 assert.equal((await wait("status")).state,"approved");
 await event(peer(t,"imposter",roomId,url,attempt),"meeting-ended");
 const guest=peer(t,"visitor",roomId,url,attempt);
 await event(guest,"livekit-token");
 await event(peer(t,"visitor",roomId,url,attempt),"meeting-ended");
 assert.equal(await rpc(guest,"admission-list"),false);
 assert.equal(await rpc(guest,"admission-update",{action:"settings",patch:{mode:"open"}}),false);
 assert.equal(await rpc(guest,"send-reaction",{emoji:"bogus"}),false);
 const burst=await Promise.all(["🙌","😮","🔥"].map(emoji=>rpc(guest,"send-reaction",{emoji})));
 assert.deepEqual(burst,[true,false,false]);
 assert.equal(await rpc(guest,"retry-history"),true);
 const hand=event(host,"hand-raised");
 await rpc(guest,"raise-hand",{raised:true});
 const orders=[(await hand).handOrder];
 assert.equal(await rpc(guest,"lower-hands",{orders}),false);
 const down=event(guest,"hand-raised");
 await rpc(host,"lower-hands",{orders});
 assert.equal((await down).raised,false);
 const b=crypto.randomUUID();
 await wait("request",b,"second");
 const pending=(await list()).requests.map(r=>r.id);
 await wait("cancel",b,"second");
 assert.equal((await change("admit",pending)).changed,0);
 const c=crypto.randomUUID();
 await wait("request",c,"third");
 await change("deny",(await list()).requests.map(r=>r.id));
 assert.equal((await wait("status",c,"third")).state,"denied");
});

test("batch approval reserves capacity, expires and closes with the room",async t=>{
 const {meeting:{meetingId:roomId}}=await api("meetings","moderator",{});
 const path="meetings/"+roomId+"/waiting";
 const host=peer(t,"moderator",roomId);
 await event(host,"livekit-token");
 const rpc=(event,data)=>host.timeout(5000).emitWithAck(event,{roomId,...data});
 const attempts=Array.from({length:11},()=>crypto.randomUUID());
 const status=(i,action="status")=>api(path,"waiting"+i,{action,attempt:attempts[i]});
 for(let i=0;i<11;i++)assert.equal((await status(i,"request")).state,"waiting");
 const ids=(await rpc("admission-list")).requests.map(r=>r.id);
 assert.equal((await rpc("admission-update",{action:"admit",ids})).changed,9);
 assert.equal((await rpc("admission-update",{action:"admit",ids})).changed,0);
 assert.equal((await status(0)).state,"approved");
 assert.equal((await status(10)).state,"waiting");
 await sql`UPDATE meeting_requests SET expires_at=now()-interval '1 minute' WHERE room=${roomId} AND user_id='waiting0'`;
 assert.equal((await status(0)).state,"expired");
 assert.equal((await rpc("admission-update",{action:"admit",ids})).changed,1);
 const end=event(host,"meeting-ended");host.emit("end-meeting",{roomId});await end;
 assert.equal((await status(10)).state,"ended");
});
