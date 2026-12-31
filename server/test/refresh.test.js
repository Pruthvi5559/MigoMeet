import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";
import { clientServer } from "./browser.js";
import { api, url, RoomServiceClient, sql, io } from "./harness.js";

// Opt in with TEST_LIVEKIT_BIN pointing to a local livekit-server executable.
// Real SDK and WebRTC, disposable keys, fake camera/mic, no cloud accounts.
test("Chrome reload with LiveKit page teardown", { skip: !process.env.TEST_LIVEKIT_BIN }, async t => {
  const secret = randomBytes(32).toString("hex");
  const lk = spawn(process.env.TEST_LIVEKIT_BIN, ["--bind", "127.0.0.1", "--node-ip", "127.0.0.1",
    "--config-body", "port: 17980\nrtc:\n  tcp_port: 17981\n  udp_port: 17982\n  use_external_ip: false\n  enable_loopback_candidate: true"],
    { windowsHide: true, stdio: "ignore", env: { ...process.env, LIVEKIT_KEYS: "fixture: " + secret } });
  let vite, browser;
  t.after(async () => {
    try {
      await browser?.close();
      await vite?.close();
    } finally { lk.kill(); }
  });
  process.env.LIVEKIT_API_SECRET = secret;
  process.env.LIVEKIT_URL = "ws://127.0.0.1:17980";
  for (const name of ["updateParticipant", "removeParticipant", "deleteRoom", "mutePublishedTrack"])
    RoomServiceClient.prototype[name].mock.restore();
  const service = new RoomServiceClient("http://127.0.0.1:17980", "fixture", secret);
  for (let i = 0; i < 20; i++) {
    if (lk.exitCode !== null) throw Error("Local LiveKit did not start");
    try { await service.listRooms(); break; } catch { await delay(250); }
  }
  await service.listRooms();
  vite = await clientServer(url, "127.0.0.1", true);
  browser = await chromium.launch({channel:"chrome", args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
  const {meeting} = await api("meetings", "host", {access:{mode:"approval"}});
  const target = vite.resolvedUrls.local[0] + "meeting/" + meeting.meetingId;
  const reasons = [];
  io.on("connection", s => s.on("disconnect", reason => reasons.push(reason)));
  async function lobby(user) {
    const page = await browser.newPage();
    await page.route("**/*", r => /^https?:\/\/127\.0\.0\.1:/.test(r.request().url()) ? r.continue() : r.abort());
    await page.addInitScript(id => {sessionStorage.fixture = id;}, user);
    await page.goto(target);
    return page;
  }
  const host = await lobby("host");
  await host.getByRole("button",{name:"Join meeting",exact:true}).click();
  const connected = async page => {
    await page.locator(".dock").waitFor();
    await page.locator(".banner").waitFor({state:"detached"});
  };
  await connected(host);
  const refreshHost = async () => {
    await host.reload();
    await host.waitForSelector(".dock, .prejoin");
    assert.equal(await host.locator(".prejoin").count(), 0, "host returned to lobby");
    await connected(host);
    for (const name of ["Unmute Microphone", "Turn On Camera"])
      await host.getByRole("button", {name, exact:true}).waitFor();
    await host.getByRole("button", {name:"Questions and decisions", exact:true}).click();
    await host.getByRole("button", {name:"Ask someone", exact:true}).waitFor();
    await host.getByRole("button", {name:"Questions and decisions", exact:true}).click();
    const seats = await sql`SELECT peer FROM meeting_seats WHERE room=${meeting.meetingId} AND user_id='host'`;
    assert.equal(seats.length, 1);
    assert.equal(seats[0].peer.isHost, true);
  };
  await refreshHost();
  const guest = await lobby("guest");
  await guest.getByRole("button",{name:"Ask to join"}).click();
  await host.locator(".requestAlert").getByText("Admit", {exact:true}).click();
  await connected(guest);
  const hostSession = await host.context().newCDPSession(host);
  await hostSession.send("Network.setCacheDisabled", {cacheDisabled:true});
  await refreshHost();
  assert.equal((await service.listParticipants(meeting.meetingId)).length, 2);
  for (const name of ["Unmute Microphone", "Turn On Camera"]) {
    const control = guest.getByRole("button", {name, exact:true});
    if (await control.isVisible()) await control.click();
  }
  await guest.getByRole("button",{name:"Mute Microphone",exact:true}).waitFor();
  await guest.getByRole("button",{name:"Turn Off Camera",exact:true}).waitFor();
  assert.ok(await guest.evaluate(() => Object.keys(sessionStorage).some(k => k.startsWith("resume."))));
  if (process.env.TEST_LONG_CALL) {
    console.log("Connected with synthetic audio/video for five-minute test");
    await delay(301000);
  }
  await guest.reload();
  await guest.waitForSelector(".dock, .entry");
  t.diagnostic("disconnect reasons: " + reasons.join(", "));
  assert.equal(await guest.locator(".entry").count(), 0, "guest returned to lobby");
  await connected(guest);
  await guest.getByRole("button",{name:"Unmute Microphone",exact:true}).waitFor();
  await guest.getByRole("button",{name:"Turn On Camera",exact:true}).waitFor();
  assert.equal((await service.listParticipants(meeting.meetingId)).length, 2);
  const cdp = await guest.context().newCDPSession(guest);
  await cdp.send("Network.setCacheDisabled", {cacheDisabled:true});
  await guest.reload();
  await connected(guest);
  // Interrupt signaling without navigating. Wait for the replacement socket
  // before checking the UI so we can't observe the previous connected state.
  const previous = [...io.sockets.sockets.values()].find(s => s.data.userId === "guest");
  assert.ok(previous);
  const restored = new Promise(resolve => io.once("connection", resolve));
  // Closing the Engine.IO session itself is an intentional server kick.
  assert.equal(previous.conn.transport.name, "websocket");
  previous.conn.transport.socket.terminate();
  const replacement = await Promise.race([restored, delay(15000, null, {ref:false})]);
  assert.ok(replacement && replacement.id !== previous.id && replacement.data.userId === "guest");
  assert.equal(reasons.at(-1), "transport close");
  await connected(guest);
  await guest.getByRole("button",{name:"Unmute Microphone",exact:true}).waitFor();
  await guest.getByRole("button",{name:"Turn On Camera",exact:true}).waitFor();
  assert.equal((await service.listParticipants(meeting.meetingId)).length, 2);
  assert.ok(reasons.includes("transport close"));
  assert.ok(!reasons.includes("client namespace disconnect"));
  assert.equal((await sql`SELECT id FROM meeting_participants WHERE meeting_id=${meeting.id} AND user_id='guest'`).length, 1);
  assert.equal((await sql`SELECT id FROM meeting_participants WHERE meeting_id=${meeting.id} AND user_id='host'`).length, 1);
  await host.getByRole("button", {name:"Leave", exact:true}).click();
  await host.getByRole("button", {name:"End meeting for everyone", exact:true}).click();
  await guest.getByText(/ended by the host/).waitFor();
});
