// Opens a call with four people. "roomPreview" only photographs it; run that with
//   MIGO_SHOTS=<folder> node --experimental-test-module-mocks --test --test-name-pattern="room preview" test/api.test.js
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { clientServer } from "./browser.js";

async function openRoom(t, apiUrl, code) {
  const vite = await clientServer(apiUrl);
  const browser = await chromium.launch({ channel: process.env.TEST_BROWSER || "msedge", headless: true });
  t.after(async () => {
    await browser.close();
    await vite.close();
  });
  const root = vite.resolvedUrls.local[0];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => (route.request().url().startsWith(root) ? route.continue() : route.abort()));
  await page.goto(root + "meeting/" + code);
  await page.getByRole("button", { name: "Join meeting", exact: true }).click();
  await page.locator(".dock").waitFor();
  return { page, errors };
}

export async function roomPreview(t, apiUrl, code, join) {
  const { page, errors } = await openRoom(t, apiUrl, code);
  t.after(() => assert.deepEqual(errors, []));
  const shot = async (name, wait = 500) => {
    await page.waitForTimeout(wait);
    await page.screenshot({ path: process.env.MIGO_SHOTS + "/" + name + ".png" });
  };
  await shot("alone", 900);
  const peers = await join();
  await shot("gallery", 4500);
  return { page, shot, peers };
}

// The controls slide away while a screen is shared, and everything lines up.
export async function roomControls(t, apiUrl, code, join) {
  const { page, errors } = await openRoom(t, apiUrl, code);
  const peers = await join();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.locator(".tile video").nth(2).waitFor();
  const share = (name) =>
    page.evaluate((who) => {
      window.sharer = who;
      window.currentRoom.listeners.TrackSubscribed();
    }, name);
  const hidden = () => page.locator(".dock.tucked").waitFor();
  const shown = () => page.locator(".dock:not(.tucked)").waitFor();
  const settled = () =>
    page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect.getTiming().iterations === Infinity));
  const box = (selector) => page.locator(selector).first().boundingBox();
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1, `${what}: ${a} and ${b}`);

  // Without a shared screen the bar never leaves.
  await page.mouse.move(700, 300);
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".dock.tucked").count(), 0);

  await share("Marcus");
  await page.locator(".tile .presentationView").waitFor();
  await page.mouse.move(700, 320);
  await hidden();
  await settled();
  const bar = await box(".dock");
  assert.ok(bar.y >= 900, "the bar is fully below the window");
  const frame = await box(".tile:has(.presentationView)");
  const cameras = await Promise.all(
    (await page.locator(".tile:not(:has(.presentationView))").all()).map((tile) => tile.boundingBox()),
  );
  assert.equal(cameras.length, 4);
  near(cameras[0].y, frame.y, "top edges");
  near(cameras[3].y + cameras[3].height, frame.y + frame.height, "bottom edges");
  near(frame.x, 1440 - cameras[0].x - cameras[0].width, "side margins");

  // The bottom edge brings it back over the picture, without moving the picture.
  await page.mouse.move(700, 898);
  await shown();
  await settled();
  assert.deepEqual(await box(".tile:has(.presentationView)"), frame);
  await button("Raise hand").click();
  await page.locator(".tile .hand").waitFor();
  await page.mouse.move(700, 300);
  await hidden();

  // Open menus hold it. A mouse that moves away hides it, even with focus left inside.
  await page.mouse.move(700, 898);
  await shown();
  await button("More options").click();
  await page.mouse.move(700, 300);
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".dock.tucked").count(), 0);
  await page.keyboard.press("Escape");
  await page.mouse.move(720, 280);
  await hidden();

  // The keyboard reaches it without a mouse.
  await button("Lower hand").focus();
  await page.keyboard.press("Tab");
  await shown();
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".dock.tucked").count(), 0);

  // The setting turns it off, and ending the share always brings the bar back.
  await button("Layout").click();
  await page.getByLabel("Hide controls while someone shares").uncheck();
  await button("Done").click();
  await page.mouse.move(700, 300);
  await page.waitForTimeout(700);
  assert.equal(await page.locator(".dock.tucked").count(), 0);
  await share("");
  await page.locator(".tile .presentationView").waitFor({ state: "detached" });
  await shown();

  // A hello plays on the tile of whoever sent it.
  peers[1].emit("send-reaction", { roomId: code, emoji: "👋" });
  await page.locator(".tile", { hasText: "Hana" }).locator(".bubble.act-wave").waitFor();
  assert.deepEqual(errors, []);
}
