import test from "node:test";
import assert from "node:assert/strict";
import { alreadyGranted, startPreview, joinDevices } from "../src/components/previewMedia.js";

function capture() {
  let stops = 0;
  const track = { stop() { stops++; } };
  return { get active() { return !stops; }, get stops() { return stops; }, getTracks: () => [track] };
}

test("auto-preview only when every requested input is already allowed", async () => {
  const queried = [];
  const permissions = { query: async ({ name }) => {
    queried.push(name);
    return { state: name === "camera" ? "granted" : "prompt" };
  }};
  assert.equal(await alreadyGranted(permissions, false, false), false);
  assert.deepEqual(queried, []);
  assert.equal(await alreadyGranted(permissions, false, true), true);
  assert.deepEqual(queried, ["camera"]);
  assert.equal(await alreadyGranted(permissions, true, true), false);
  assert.equal(await alreadyGranted(undefined, true, true), false);
  assert.equal(await alreadyGranted({ query: async () => { throw Error(); } }, true, false), false);
});

test("exact device, muted join, and independent cleanup on switch or join", async () => {
  const a = capture(), v = capture(), calls = [];
  const media = { async getUserMedia(options) {
    calls.push(options);
    return options.audio ? a : v;
  }};
  const results = [];
  const micOff = startPreview(media, "audio", "desk", state => results.push(state));
  const cameraOff = startPreview(media, "video", "", state => results.push(state));
  await Promise.resolve();
  assert.deepEqual(calls, [{ audio: { deviceId: { exact: "desk" } } }, { video: true }]);
  assert.deepEqual(results, [{ stream:a }, { stream:v }]);
  assert.deepEqual(joinDevices(a, v), { audio:true, video:true });
  micOff();
  assert.deepEqual(joinDevices(a, v), { audio:false, video:true });
  cameraOff();
  cameraOff();
  assert.equal(v.stops, 1);
  assert.deepEqual(joinDevices(a, v), { audio:false, video:false });
});

test("late capture after leaving is released without publishing", async () => {
  let grant;
  const stream = capture(), results = [];
  const media = { getUserMedia: () => new Promise(resolve => { grant = resolve; }) };
  const close = startPreview(media, "video", "", state => results.push(state));
  close();
  grant(stream);
  await Promise.resolve();
  assert.equal(stream.stops, 1);
  assert.deepEqual(results, []);
});

test("device disconnect clears the live stream and offers recovery", async () => {
  const stream = capture(), results = [];
  const close = startPreview({ getUserMedia: async () => stream }, "audio", "", state => results.push(state));
  await Promise.resolve();
  stream.getTracks()[0].onended();
  assert.match(results[1].error, /disconnected/);
  assert.equal(stream.active, false);
  close();
  assert.equal(stream.stops, 1);
});

test("denied, missing, busy and stale device IDs each fail once with guidance", async () => {
  for (const [name, message] of Object.entries({
    NotAllowedError:/settings/, NotFoundError:/Connect/, NotReadableError:/busy/,
    OverconstrainedError:/different device/, SecurityError:/permissions/, AbortError:/Reconnect/,
  })) {
    const states = [];
    const close = startPreview({ async getUserMedia() { throw new DOMException("",name); } },
      "audio", "", state => states.push(state));
    await Promise.resolve();
    assert.equal(states.length, 1);
    assert.match(states[0].error, message);
    assert.deepEqual(joinDevices(states[0].stream, capture()), { audio:false, video:true });
    close();
  }
  const states = [];
  startPreview(undefined,"video","", state => states.push(state));
  assert.match(states[0].error, /secure connection/);
});
