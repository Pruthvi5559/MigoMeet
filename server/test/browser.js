import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createServer } from "../../client/node_modules/vite/dist/node/index.js";

const path = (value) => fileURLToPath(new URL(value, import.meta.url));

// The real client with fixture sign-in and media, proxied to the test API.
export async function clientServer(apiUrl, host = "127.0.0.1", realMedia = false) {
  const vite = await createServer({
    root: path("../../client/"),
    envDir: false,
    ...(realMedia && { cacheDir: "node_modules/.vite-livekit" }),
    resolve: { alias: { "@clerk/react": path("./clerk.js"), ...(!realMedia && { "livekit-client/core": path("./media.js") }) } },
    define: {
      "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify("fixture"),
      "import.meta.env.VITE_BASE_URL": JSON.stringify(""),
    },
    server: {
      ...(realMedia && { hmr: false, watch: null, forwardConsole: false }),
      host,
      port: 0,
      fs: { allow: [path("../../client/"), path("./")] },
      proxy: { "/api": apiUrl, "/socket.io": { target: apiUrl, ws: true } },
    },
  });
  await vite.listen();
  return vite;
}

export async function browserFlow(t, apiUrl, seedHistory, addPeers) {
  const vite = await clientServer(apiUrl);
  let activeBrowser;
 t.after(async()=>{await activeBrowser?.close();await vite.close()});
  const root = vite.resolvedUrls.local[0];
  const browser = await chromium.launch({ channel: process.env.TEST_BROWSER || "msedge", headless: true });
  activeBrowser=browser;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => {console.error(e.message);errors.push(e.message)});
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
    if(process.env.MIGO_TRACE)console.log("Review",name);
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [360, 800],
      [2560, 1440],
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
  if (process.env.MIGO_SHOTS) {
    await page.goto(root);
    await page.evaluate(() => (sessionStorage.signedOut = "yes"));
    for (const route of ["login", "register"]) {
      await page.goto(root + route);
      await page.locator("h1").waitFor();
      await review(route);
    }
    await page.evaluate(() => delete sessionStorage.signedOut);
  }
  await page.goto(root + "meeting/not-valid");
  await page.getByText("Invalid meeting code.").waitFor();
  assert.equal(await page.evaluate(() => window.previewTracks.length), 0);
  await page.goto(root);
  const button = (name) => {if(process.env.MIGO_TRACE)console.log("Action",name);return page.getByRole("button", { name, exact: true })};
  async function verifyCameraDenial() {
    await button("Allow access").click();
    await button("Retry camera").waitFor();
    await page.locator(".devicePicker").click();
    await page.getByText(/Allow access in your browser/).waitFor();
    await button("Done").click();
  }
  await button("Join a meeting").click();
  await page.getByPlaceholder("Enter code or link").fill("https://invalid.example/meeting/abc-def-ghi");
  await button("Join").click();
  await page.getByRole("alert").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await button("Join a meeting").evaluate((el) => el === document.activeElement), true);
  await page.goto(root);
  await button("Join a meeting").waitFor();
  await review("landing");
  await page.goto(root + "dashboard");
  await button("New meeting").waitFor();
  await review("dashboard");
  await button("New meeting").click();
  await button("Start now").click();
  await button("Allow access").click();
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
  const guest=await browser.newPage({viewport:{width:390,height:844}});
 guest.setDefaultTimeout(12000);
 await guest.route("**/*",route=>route.request().url().startsWith(root)?route.continue():route.abort());
 await guest.addInitScript(()=>{sessionStorage.fixture="Maya"});
 guest.on("pageerror",e=>console.error(e.message));
 await guest.goto(meeting);
 await guest.getByRole("button",{name:"Ask to join"}).click();
 await guest.getByText("Waiting for host approval").waitFor();
 assert.equal(await guest.evaluate(()=>!!window.currentRoom),false);
 async function samples(p,name){
 if(!process.env.MIGO_SHOTS)return;
 for(const [width,height] of [[1440,900],[390,844]]){
 await p.setViewportSize({width,height});await p.waitForTimeout(220);
 await p.screenshot({path:process.env.MIGO_SHOTS+"/"+name+width+".png"});
 }
 }
 await samples(guest,"waiting");
 await button("Admit").waitFor();
 await samples(page,"alert");
 await button("People").click();
 await samples(page,"requests");
 await button("Admit").click();
 await guest.locator(".dock").waitFor();
 await guest.waitForFunction(()=>!!window.currentRoom);
 await guest.close();
 await button("Meeting access").click();
 await samples(page,"access");
 await button("Lock meeting").click();await button("Confirm lock").click();
 await button("Unlock meeting").click();
 await button("Lock meeting").waitFor();
 await page.keyboard.press("Escape");
 await button("Close participants").click();
 const joinGuests=await addPeers(code);
 await button("Admit all").click();
 await page.locator(".requestAlert").waitFor({state:"detached"});
 await joinGuests();
  await page.getByText("People (4)").first().waitFor({ state: "attached" });
  if (process.env.MIGO_SHOTS) await page.waitForTimeout(3500);
  await review("room");
  assert.equal(await page.locator(".gridArea audio").count(), 3);
  await button("People").click();
  await button("Manage Marcus").click();
  await button("Mute and lock microphone").click();
  await page.getByText("Participant controls updated.").first().waitFor();
  await button("Close participants").click();
  await page.setViewportSize({width:1440,height:900});
 await button("Raise hand").click();
 await page.locator(".tile .hand").waitFor();
 await button("Lower hand").click();
 await button("Send a reaction").click();
 await button("Celebrate").click();
 await page.locator(".bubble").waitFor();
 await page.locator(".bubble").waitFor({state:"detached"});
 await page.setViewportSize({width:390,height:844});
  await button("Options for Marcus").click();
  await button("Pin").click();
  await page.locator(".focusTools").waitFor();
  assert.equal(await page.locator(".gridArea audio").count(), 3);
  await button("Options for Marcus").click();
  await page.getByRole("dialog").getByRole("button", { name: "Unpin" }).click();
  await button("More options").click();
  await button("Share").click();
  await page.locator(".focusTools").waitFor();
  await page.locator('video[data-source="screen"]').waitFor();
  await page.getByRole("button", { name: "Toggle In-Meeting Chat", exact: true }).click();
  const field = page.getByPlaceholder("Type a message...");
  await field.fill("ab");await field.press("ArrowLeft");
 await button("Open emoji picker").click();
 const emoji=page.locator("button.epr-emoji").first();
 await emoji.waitFor();
 await samples(page,"picker");
 for(const [width,height] of [[320,568],[844,390],[390,330],[390,844]]){
 await page.setViewportSize({width,height});
 await page.waitForTimeout(130);
 assert.ok(await emoji.evaluate(btn=>{
 const r=btn.getBoundingClientRect(),s=getComputedStyle(btn),sheet=btn.closest("dialog").getBoundingClientRect();
 return r.width>=38&&r.height>=38&&parseFloat(s.paddingLeft)===0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=sheet.bottom&&sheet.bottom<=innerHeight+1;
 }),"emoji dimensions at "+width+" x "+height)
 }
 const categories=page.locator(".epr-category-nav button");
 assert.ok(await categories.count()>=8);
 await categories.nth(2).click();
 await categories.nth(1).click();
 const search=page.locator(".emojiSheet input");
 await search.fill("heart");
 await page.waitForTimeout(450);
 await page.locator(".emojiSheet button.epr-emoji").first().waitFor();
 await emoji.click();await page.locator(".emojiSheet button.epr-emoji").first().click();
 await page.keyboard.press("Escape");
 await page.locator(".emojiSheet").waitFor({state:"detached"});
 await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="Message everyone");
 assert.match(await field.inputValue(),/^a..+b$/u);
  await field.fill("Persist 👋");
  await field.press("Enter");
  await page.getByText("Persist 👋", { exact: true }).waitFor();
 await button("React or copy message").last().click();await button("Fire").click();
 await page.locator(".like[aria-pressed=true]").waitFor();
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
  await verifyCameraDenial();
  await button("Join meeting").click();
  await page.getByText("Camera Off", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Mute Microphone", exact: true }).waitFor();
  await page.reload();
  await verifyCameraDenial();
  await button("Join meeting").click();
  await page.getByText("Camera Off", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Toggle In-Meeting Chat", exact: true }).click();
  await page.getByText("Persist 👋", { exact: true }).waitFor();
  await page.locator(".like[aria-pressed=true]").waitFor();
  await page.evaluate(() => (sessionStorage.signedOut = "yes"));
  await page.goto(meeting);
  await page.getByText("Fixture sign-in").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("redirect_url"), "/meeting/" + code);
  await page.evaluate(() => delete sessionStorage.signedOut);
  await page.reload();
  await verifyCameraDenial();
  await button("Join meeting").click();
  await page.getByText("Camera Off", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Mute Microphone", exact: true }).waitFor();
  await button("Leave").click();
  await button("End meeting for everyone").click();
  await page.getByText(/ended by the host/).waitFor();
  await page.getByText("Back to dashboard").click();
  await button("New meeting").waitFor();
  await seedHistory(code);
  if (process.env.MIGO_SHOTS) {
    await page.goto(root + "dashboard");
    await page.locator(".record").first().waitFor();
    await review("recent");
    await page.goto(root + "pricing");
    await button("Manage subscription").waitFor();
    await review("plans");
    await page.goto(root + "settings");
    await button("Meeting preferences").click();
    await review("preferences");
  }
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
  await page.evaluate(() => window.scrollTo(0, 0));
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
  await button("Allow access").click();
  await button("Turn microphone on").waitFor();
  await page.locator(".cam video").waitFor();
  await page.getByText("Back to dashboard").click();
  await page.waitForFunction(() => window.previewTracks.every((t) => t.readyState === "ended"));
  await page.goto(root + "meeting/" + code);
  await page.getByText("This meeting has ended.").waitFor();
  assert.equal(await page.evaluate(() => window.previewTracks.length), 0);
  assert.deepEqual(errors, []);
}
