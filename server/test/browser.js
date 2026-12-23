import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createServer } from "../../client/node_modules/vite/dist/node/index.js";

export async function browserFlow(t, apiUrl, seedHistory, addPeers) {
  const path = (value) => fileURLToPath(new URL(value, import.meta.url));
  const vite = await createServer({
    root: path("../../client/"),
    envDir: false,
    resolve: { alias: { "@clerk/react": path("./clerk.js"), "livekit-client/core": path("./media.js") } },
    define: {
      "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify("fixture"),
      "import.meta.env.VITE_BASE_URL": JSON.stringify(""),
    },
    server: {
      host: "127.0.0.1",
      port: 0,
      fs: { allow: [path("../../client/"), path("./")] },
      proxy: { "/api": apiUrl, "/socket.io": { target: apiUrl, ws: true } },
    },
  });
  t.after(() => vite.close());
  await vite.listen();
  const root = vite.resolvedUrls.local[0];
  const browser = await chromium.launch({ channel: process.env.TEST_BROWSER || "msedge", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) =>
    route.request().url().startsWith(root) ? route.continue() : route.abort(),
  );
  await page.addInitScript(() => {
    window.previewTracks = [];
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async (options) => {
        if (options.video && sessionStorage.denyCamera) throw new DOMException("Denied", "NotAllowedError");
        let stream;
        if (options.video) {
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 400;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#354462";
          ctx.fillRect(0, 0, 640, 400);
          stream = canvas.captureStream(1);
        } else {
          window.mockAudio ??= new AudioContext();
          stream = window.mockAudio.createMediaStreamDestination().stream;
        }
        window.previewTracks.push(...stream.getTracks());
        return stream;
      },
    });
  });
  async function review(name) {
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [390, 844],
      [430, 932],
      [768, 1024],
      [1024, 768],
      [1280, 720],
      [1366, 768],
      [1440, 900],
      [1920, 1080],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(40);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + " overflow at " + width,
      );
      if (process.env.MIGO_SHOTS && [390, 768, 1440].includes(width))
        await page.screenshot({
          path: process.env.MIGO_SHOTS + "/" + name + width + ".png",
          fullPage: name !== "sessions",
        });
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.goto(root + "meeting/not-valid");
  await page.getByText("Invalid meeting code.").waitFor();
  assert.equal(await page.evaluate(() => window.previewTracks.length), 0);
  await page.goto(root);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Join a meeting").click();
  await page.getByPlaceholder("Enter code or link").fill("https://invalid.example/meeting/abc-def-ghi");
  await button("Join").click();
  await page.getByRole("alert").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await button("Join a meeting").evaluate((el) => el === document.activeElement), true);
  await review("landing");
  await page.goto(root + "dashboard");
  await button("New meeting").waitFor();
  await review("dashboard");
  await button("New meeting").click();
  await button("Start now").click();
  await page.locator(".cam video").waitFor();
  assert.equal(await page.evaluate(() => !!window.currentRoom), false);
  await review("preview");
  await button("Turn microphone off").click();
  await button("Turn microphone on").click();
  await button("Join meeting").click();
  await page.locator('video[data-source="camera"]').waitFor();
  assert.equal(await page.getByText("Camera Off").count(), 0);
  const meeting = page.url();
  const code = meeting.split("/").pop();
  assert.ok(
    await page.evaluate(
      () =>
        window.previewTracks.length === 3 && window.previewTracks.every((t) => t.readyState === "ended"),
    ),
  );
  await addPeers(code);
  await page.getByText("People (4)").first().waitFor({ state: "attached" });
  if (process.env.MIGO_SHOTS) await page.waitForTimeout(3500);
  await review("room");
  assert.equal(await page.locator(".gridArea audio").count(), 3);
  await button("People").click();
  await button("Manage Marcus").click();
  await button("Mute and lock microphone").click();
  await page.getByText("Participant controls updated.").first().waitFor();
  await button("Close participants").click();
  await button("Options for Marcus").click();
  await button("Pin").click();
  await page.locator(".strip").waitFor();
  assert.equal(await page.locator(".gridArea audio").count(), 3);
  await button("Options for Marcus").click();
  await button("Unpin").click();
  await button("More options").click();
  await button("Share").click();
  await page.locator(".strip").waitFor();
  await page.locator('video[data-source="screen"]').waitFor();
  await page.getByTitle("Toggle In-Meeting Chat").click();
  const field = page.getByPlaceholder("Type a message...");
  await field.fill("Persist 👋");
  await field.press("Enter");
  await page.getByText("Persist 👋", { exact: true }).waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.env.MIGO_SHOTS) await page.screenshot({ path: process.env.MIGO_SHOTS + "/chat1440.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Close chat").click();
  await button("Leave").click();
  await button("Cancel").click();
  await button("Leave").click();
  await button("Leave meeting").click();
  await page.getByText("Back to dashboard").click();
  await button("New meeting").waitFor();
  assert.deepEqual(await page.evaluate(() => window.stopped.sort()), ["camera", "mic", "screen"]);
  await page.evaluate(() => (sessionStorage.denyCamera = "yes"));
  await page.getByPlaceholder(/Enter code or link/).fill(code);
  await button("Join").click();
  await page.getByText(/Permission denied/).waitFor();
  await button("Join meeting").click();
  await page.getByText("Camera Off", { exact: true }).waitFor();
  await page.getByTitle("Mute Microphone").waitFor();
  await page.reload();
  await page.getByText(/Permission denied/).waitFor();
  await button("Join meeting").click();
  await page.getByText("Camera Off", { exact: true }).waitFor();
  await page.getByTitle("Toggle In-Meeting Chat").click();
  await page.getByText("Persist 👋", { exact: true }).waitFor();
  await page.evaluate(() => (sessionStorage.signedOut = "yes"));
  await page.goto(meeting);
  await page.getByText("Fixture sign-in").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("redirect_url"), "/meeting/" + code);
  await page.evaluate(() => delete sessionStorage.signedOut);
  await page.reload();
  await page.getByText(/Permission denied/).waitFor();
  await button("Join meeting").click();
  await page.getByText("Camera Off", { exact: true }).waitFor();
  await page.getByTitle("Mute Microphone").waitFor();
  await button("Leave").click();
  await button("End meeting for everyone").click();
  await page.getByText(/ended by the host/).waitFor();
  await page.getByText("Back to dashboard").click();
  await button("New meeting").waitFor();
  await seedHistory(code);
  await page.goto(root + "sessions");
  await button("Load more sessions").click();
  await button("View Details").nth(21).waitFor();
  await button("View Details").first().click();
  await button("Chat").click();
  await button("Load older messages").click();
  await page.getByText("Persist 👋", { exact: true }).waitFor();
  await page.getByLabel("Search transcript").fill("Persist");
  await button("Search").click();
  await page.getByText("history 51", { exact: true }).waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await review("sessions");
  await page.evaluate(() => delete sessionStorage.denyCamera);
  await page.goto(root + "settings");
  await button("Appearance").click();
  await button("Dark").click();
  await page.reload();
  await button("Audio").waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await button("Video").click();
  await page.locator(".cam video").waitFor();
  await button("Meeting preferences").click();
  await page.waitForFunction(
    () => window.previewTracks.length > 0 && window.previewTracks.every((t) => t.readyState === "ended"),
  );
  await page.getByLabel("Join with microphone muted").check();
  await page.reload();
  await button("Meeting preferences").click();
  assert.ok(await page.getByLabel("Join with microphone muted").isChecked());
  await review("settings");
  await page.goto(root + "dashboard");
  await page.getByText("Recent meetings").waitFor();
  await review("dark");
  await page.goto(root + "pricing");
  await button("Manage subscription").waitFor();
  await review("pricing");
  await page.goto(root + "dashboard");
  await button("New meeting").click();
  await page.getByPlaceholder("Team check-in").fill("Later");
  await button("Create a link for later").click();
  const invitation = await page.getByLabel("Invitation link").inputValue();
  await button("Close").click();
  await page.getByPlaceholder("Enter code or link").fill(invitation);
  await page.getByPlaceholder("Enter code or link").press("Enter");
  await button("Turn microphone on").waitFor();
  await page.locator(".cam video").waitFor();
  await page.getByText("Back to dashboard").click();
  await page.waitForFunction(() => window.previewTracks.every((t) => t.readyState === "ended"));
  await page.goto(root + "meeting/" + code);
  await page.getByText("This meeting has ended.").waitFor();
  assert.equal(await page.evaluate(() => window.previewTracks.length), 0);
  assert.deepEqual(errors, []);
}
