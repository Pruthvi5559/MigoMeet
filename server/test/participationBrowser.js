import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { clientServer } from "./browser.js";

// Two people in a real browser: Asha hosts, Rahul is asked questions.
async function twoPeople(t, { url: apiUrl, code, approval }) {
  // Passkeys need a domain name, so this run uses localhost.
  const vite = await clientServer(apiUrl, "localhost");
  const browser = await chromium.launch({ channel: process.env.TEST_BROWSER || "msedge", headless: true });
  t.after(async () => {
    await browser.close();
    await vite.close();
  });
  const root = vite.resolvedUrls.local[0];
  const errors = [];
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const shot = async (page, name) => {
    if (!process.env.MIGO_SHOTS) return;
    await page.waitForTimeout(300);
    await page.screenshot({ path: process.env.MIGO_SHOTS + "/" + name + ".png" });
  };
  async function join(name, size, button) {
    const page = await browser.newPage({ viewport: size });
    page.setDefaultTimeout(6000);
    page.on("console", (m) => m.type() === "warning" && m.text().startsWith("Device") && console.log(name, m.text()));
    page.on("pageerror", (e) => errors.push(name + ": " + e.message));
    await page.route("**/*", (route) => (route.request().url().startsWith(root) ? route.continue() : route.abort()));
    await page.addInitScript((user) => {
      sessionStorage.fixture = user;
      class Speech {
        start() {
          window.speech = this;
        }
        abort() {
          if (window.speech === this) window.speech = null;
        }
      }
      window.SpeechRecognition = window.webkitSpeechRecognition = Speech;
    }, name);
    await page.goto(root + "meeting/" + code);
    if (name === "Rahul") {
      await page.getByText("What’s recorded about questions").click();
      await page.getByText(/deleted after 30 days.*Staying quiet is never recorded/).waitFor();
    }
    await shot(page, "lobby-" + name);
    await page.getByRole("button", { name: button, exact: true }).click();
    if (button === "Ask to join") await host.locator(".requestAlert").getByText("Admit", { exact: true }).click();
    await page.locator(".dock").waitFor();
    await page.waitForFunction(() => !!window.currentRoom && !document.querySelector(".banner"));
    return page;
  }
  // The room must never scroll as a page in either direction.
  const fits = async (page, name) =>
    assert.ok(
      await page.evaluate(() => {
        const { scrollWidth, scrollHeight } = document.documentElement;
        return scrollWidth <= innerWidth && scrollHeight <= innerHeight;
      }),
      name + " overflows",
    );

  const host = await join("Asha", { width: 1440, height: 900 }, "Join meeting");
  const rahul = await join("Rahul", { width: 390, height: 844 }, approval ? "Ask to join" : "Join meeting");
  await host.getByText("People (2)").first().waitFor({ state: "attached" });
  const card = rahul.locator(".requestCard");
  const entry = host.locator(".entryRecord").first();
  async function ask(question) {
    await button(host, "Ask someone").click();
    await host.getByLabel("Who").selectOption({ label: "Rahul" });
    await host.getByLabel("Your question").fill(question);
    await button(host, "Send").click();
    await card.getByRole("heading", { name: question }).waitFor();
    await entry.locator('.trail li[data-state="done"]').nth(2).waitFor();
  }
  const speak = (page, on) =>
    page.evaluate((value) => {
      window.currentRoom.localParticipant.isSpeaking = value;
      window.currentRoom.listeners.ActiveSpeakersChanged();
    }, on);
  const write = async (page, text) => {
    const box = page.getByPlaceholder("Type a message...");
    if (!(await box.isVisible())) await page.getByRole("button", { name: "Toggle In-Meeting Chat", exact: true }).click();
    await box.fill(text);
    await box.press("Enter");
  };
  const tab = (page, name) => page.locator(".questions .segments").first().getByRole("button", { name, exact: true }).click();
  return { root, browser, host, rahul, card, entry, errors, button, shot, fits, ask, speak, write, tab };
}

export async function refreshFlow(t, room) {
  const { host, rahul, button, errors, write } = await twoPeople(t, room);
  host.setDefaultTimeout(15000);
  rahul.setDefaultTimeout(15000);
  await write(rahul, "Before refresh");
  await rahul.getByText("Before refresh", {exact:true}).first().waitFor();
  await button(rahul, "Close chat").click();
  await button(rahul, "More options").click();
  await button(rahul, "Share").click();
  await rahul.locator('video[data-source="screen"]').waitFor();
  for (const mode of ["reload", "no-pagehide", "navigate", "both"]) {
    if (mode === "no-pagehide") await rahul.evaluate(() => {
      window.addEventListener("pagehide", event => event.stopImmediatePropagation(), { capture: true });
    });
    if (mode === "both") {
      await Promise.all([host.reload(), rahul.reload()]);
      await host.waitForFunction(() => !!window.currentRoom && !document.querySelector(".banner"));
      await button(host, "Unmute Microphone").waitFor();
      await button(host, "Turn On Camera").waitFor();
    } else if (mode === "navigate") {
      // Delay loading the auth fixture and the authenticated meeting lookup.
      await rahul.route(/\/clerk\.js|\/api\/meetings\//, async route => {
        await new Promise(resolve => setTimeout(resolve, 800));
        await route.continue();
      }, {times:2});
      await rahul.goto(rahul.url());
    }
    else await rahul.reload();
    await rahul.waitForSelector(".dock, .entry");
    assert.equal(await rahul.locator(".entry").count(), 0, mode + " returned to the lobby");
    await rahul.waitForFunction(() => !!window.currentRoom && !document.querySelector(".banner"));
    assert.equal(await rahul.evaluate(() => {
      const local = window.currentRoom.localParticipant;
      return !!(local.isMicrophoneEnabled || local.isCameraEnabled || local.trackPublications.has("screen"));
    }), false);
    await host.getByText("People (2)").first().waitFor({ state: "attached" });
    assert.equal(await host.locator(".requestAlert").count(), 0);
  }
  await button(rahul, "Toggle In-Meeting Chat").click();
  await rahul.getByText("Before refresh", {exact:true}).first().waitFor();
  await button(rahul, "Close chat").click();
  await button(rahul, "Leave").click();
  await button(rahul, "Leave meeting").click();
  await rahul.getByText("You left the meeting").waitFor();
  await rahul.reload();
  await button(rahul, "Ask to join").waitFor();
  await button(host, "Leave").click();
  await button(host, "Leave meeting").click();
  await host.getByText("You left the meeting").waitFor();
  await host.reload();
  await button(host, "Join meeting").waitFor();
  await rahul.evaluate(code => {
    sessionStorage.setItem("resume." + code + ".Rahul", JSON.stringify({key: crypto.randomUUID(), until: Date.now() - 1}));
  }, room.code);
  await rahul.reload();
  await button(rahul, "Ask to join").waitFor();
  assert.deepEqual(errors, []);
}

// Asking, answering, more time, chat matches and speech pick-up.
export async function questionsFlow(t, room) {
  const { host, rahul, card, entry, errors, button, shot, fits, ask, speak, write, tab } = await twoPeople(t, room);
  const { expire } = room;

  // Ask from the panel, answer from the card, and compare what both people see.
  await button(host, "Questions and decisions").click();
  await shot(host, "host-empty");
  await ask("Which database should we use, and why?");
  await shot(rahul, "card-phone");
  await shot(host, "host-waiting");
  await fits(rahul, "card");
  await card.getByLabel("Your reply").fill("Yes, sure.");
  await button(card, "Reply").click();
  await card.getByText("The question is still open.").waitFor();
  await entry.getByText("The question is still open.").waitFor();
  await shot(rahul, "card-acknowledged");
  await button(card, "Add to your reply").click();
  await card.getByLabel("Your reply").fill("PostgreSQL, because our tables are linked.");
  await button(card, "Reply").click();
  await entry.getByText("A suggestion with a reason.").waitFor();
  await button(card, "Done").click();
  await card.waitFor({ state: "detached" });

  // A task is only settled once the person says it back and the host confirms.
  await button(host, "Ask someone").click();
  await host.getByLabel("Who").selectOption({ label: "Rahul" });
  await button(host, "Task").click();
  await host.getByLabel("What are they taking on?").fill("Fix the login bug by Friday");
  await shot(host, "host-task-form");
  await button(host, "Send").click();
  await card.getByRole("heading", { name: "Fix the login bug by Friday" }).waitFor();
  await shot(rahul, "card-task");
  await card.locator("textarea").fill("Login bug, fixed by Friday");
  await card.locator("form button").click();
  await button(host, "Confirm they have it").click();
  await button(host, "Confirm they have it").waitFor({ state: "detached" });
  await shot(host, "host-task-done");
  await button(card, "Done").click();

  // More time is real: both people see the same new deadline, once per tap.
  await ask("Any blockers today?");
  const due = (page) => page.locator(".countdown time").first().getAttribute("datetime");
  await entry.locator(".countdown").waitFor();
  const before = await due(card);
  assert.equal(await due(entry), before);
  await button(card, "Need more time").click();
  await card.getByText("Asha sees the same new time.").waitFor();
  await entry.locator(".countdown").getByText(/more time added/).waitFor();
  const after = await due(card);
  assert.equal(Date.parse(after) - Date.parse(before), 120_000);
  assert.equal(await due(entry), after);
  await shot(rahul, "card-more-time");
  await shot(host, "host-more-time");

  // Speaking is only an answer once the person says it was.
  await speak(rahul, true);
  await card.getByText("Was that your answer?").waitFor();
  await speak(rahul, false);
  await entry.getByText("Waiting for a reply").waitFor();
  await shot(rahul, "card-spoke");
  await button(card, "Yes, that was it").click();
  await entry.getByText("Answered out loud").waitFor();
  await button(card, "Done").click();

  // Naming someone in chat offers to track the question. Their own chat reply
  // is offered back to them before it counts.
  await write(host, "Rahul, can you share the login page status?");
  await host.getByRole("heading", { name: "Can you share the login page status?" }).waitFor();
  await shot(host, "host-suggestion");
  await button(host, "Send to Rahul").click();
  await card.getByRole("heading", { name: "Can you share the login page status?" }).waitFor();
  await write(rahul, "It is live on staging");
  await card.getByText("Was that your answer?").waitFor();
  await shot(rahul, "card-chat-match");
  await fits(rahul, "chat match");
  await button(card, "Yes, that was it").click();
  await button(card, "Done").click();
  await button(rahul, "Close chat").click();

  // Speech pick-up starts only after the host allows it and everyone agrees.
  await button(host, "Questions and decisions").click();
  await entry.getByText("It is live on staging").waitFor();
  await tab(host, "Settings");
  await shot(host, "host-settings");
  await host.getByText("Speech pick-up").click();
  await host.getByText("0 of 1 people have agreed. It starts when everyone does.").waitFor();
  assert.equal(await host.evaluate(() => !!window.speech), false);
  await card.getByText("Is that okay with you?").waitFor();
  await shot(rahul, "consent");
  await button(card, "Yes, that’s okay").click();
  await host.getByText("Paused while you are muted or alone.").waitFor();
  assert.equal(await host.evaluate(() => !!window.speech), false, "a muted host is never transcribed");
  await button(host, "Unmute Microphone").click();
  await host.waitForFunction(() => !!window.speech);
  assert.equal(await rahul.evaluate(() => !!window.speech), false, "Rahul did not share a microphone");
  await speak(host, true);
  await host.waitForTimeout(300);
  await speak(host, false);
  await host.evaluate(() => {
    const result = Object.assign([{ transcript: "okay so rahul which page is left" }], { isFinal: true });
    window.speech.onresult({ resultIndex: 0, results: [result] });
  });
  await button(host, "Send to Rahul").click();
  await card.getByRole("heading", { name: "Which page is left?" }).waitFor();
  // The fixture reports no audio statistics, so a spoken question stays uncertain.
  await tab(host, "Questions");
  await entry.locator('.trail li[data-state="done"]').nth(2).waitFor();
  await expire();
  await entry.getByText("Delivery uncertain").waitFor();
  await entry.getByText(/audio may not have been clear/).waitFor();
  await shot(host, "host-uncertain");
  await fits(host, "host record");
  await button(card, "Hide question").click();

  // Saying no later stops it at once.
  await button(rahul, "More options").click();
  await rahul.getByRole("dialog").getByRole("button", { name: "Questions" }).click();
  await tab(rahul, "Privacy");
  await shot(rahul, "privacy");
  await fits(rahul, "privacy");
  await rahul.getByText("Asha can use speech pick-up").click();
  await host.waitForFunction(() => !window.speech);
  assert.deepEqual(errors, []);
}

// Decisions, private reminders, tasks, catch-ups, roles, breaks and permissions.
export async function planFlow(t, room) {
  const { host, rahul, card, errors, button, shot, fits, write, tab } = await twoPeople(t, room);
  await button(host, "Questions and decisions").click();
  await tab(host, "Plan");
  await host.getByLabel("Next topic").fill("Database");
  await button(host, "Start").click();
  await host.getByText("Now discussing").waitFor();
  for (const choice of ["MongoDB", "PostgreSQL"]) {
    await host.getByLabel("Topic", { exact: true }).fill("Database");
    await host.getByLabel("What the team agreed").fill(choice);
    await button(host, "Record decision").click();
    await host.locator(".decision strong").getByText(choice).waitFor();
  }
  await button(host, "Add a task").click();
  await host.getByLabel("Task", { exact: true }).fill("Move the users table");
  await host.getByLabel("Who").selectOption({ label: "Rahul" });
  await host.getByLabel("By when").fill("Friday");
  await button(host, "Add task").click();
  await host.locator(".tasks li").getByText("Move the users table").waitFor();
  await shot(host, "host-plan");
  await fits(host, "plan");

  // Only Rahul sees the reminder, and can explain or propose a change.
  await write(rahul, "I will implement MongoDB");
  await card.getByText(/The team switched to PostgreSQL/).waitFor();
  await shot(rahul, "nudge");
  await fits(rahul, "nudge");
  assert.equal(await host.getByText("Only you can see this").count(), 0);
  await button(card, "I’m moving old data").click();
  await card.waitFor({ state: "detached" });
  await write(rahul, "Should we go back to MongoDB?");
  await button(card, "Suggest MongoDB to Asha").click();
  await host.getByText("Rahul may have named a decision").waitFor();
  await shot(host, "host-proposal");
  await button(host, "Dismiss note").click();
  await button(rahul, "Close chat").click();

  // A catch-up is a draft until the host shares it.
  await button(host, "Write a catch-up").click();
  const text = host.getByLabel("Check it before sharing");
  assert.match(await text.inputValue(), /Database: PostgreSQL \(was MongoDB\)\.\nRahul: Move the users table, by Friday\./);
  await shot(host, "host-catchup");
  await button(host, "Share catch-up").click();
  await card.getByText("A catch-up from Asha").waitFor();
  await shot(rahul, "catchup");
  await button(card, "Got it").click();
  await host.getByLabel("Quick check for everyone").fill("Is the new plan clear?");
  await button(host, "Ask all").click();
  await button(card, "All clear").click();
  await host.getByText("1 clear").waitFor();

  // Roles, and a break that pauses questions.
  await tab(host, "People");
  await host.getByLabel("Role of Rahul").selectOption("owner");
  await host.getByLabel("What Rahul works on").fill("Database migration");
  await host.getByLabel("What Rahul works on").press("Enter");
  await button(rahul, "More options").click();
  await rahul.getByRole("dialog").getByRole("button", { name: "Questions" }).click();
  await tab(rahul, "Privacy");
  await rahul.getByText("I’m on a break").click();
  await host.locator(".tile .tag").getByText("Rahul · On a break").waitFor();
  await host.locator(".person .status").getByText("On a break").waitFor();
  await shot(host, "host-people");
  await button(host, "Ask a question").click();
  await host.getByLabel("Your question").fill("Are you there?");
  await button(host, "Send").click();
  await host.getByText("They are on a break. You can wait until they are back.").waitFor();
  await shot(host, "host-break");
  assert.equal(await card.count(), 0);
  await button(host, "Cancel").click();
  await rahul.getByText("I’m on a break").click();

  // The host lets questions about a decision go out by themselves.
  await tab(host, "Settings");
  await host.getByLabel("Send clear ones for me").click();
  await host.waitForFunction(() => document.querySelectorAll(".choices input")[2].checked);
  await tab(host, "Plan");
  await button(host, "Change Database").click();
  await host.getByLabel("What the team agreed").fill("SQLite");
  await button(host, "Record decision").click();
  await card.getByRole("heading", { name: /Database is now SQLite. Does that change anything for “Move the users table”/ }).waitFor();
  await shot(rahul, "card-automatic");
  await button(card, "Hide question").click();

  // Camera check-ins are a separate yes, and the host learns nothing.
  await tab(host, "Settings");
  await host.getByText("Camera check-ins").click();
  await card.getByText("Want a private nudge if you drift off camera?").waitFor();
  await shot(rahul, "camera-consent");
  await button(card, "Turn on for me").click();
  await card.waitFor({ state: "detached" });
  await rahul.getByRole("checkbox", { name: /Camera check-ins/ }).waitFor();
  assert.equal(await rahul.getByRole("checkbox", { name: /Camera check-ins/ }).isChecked(), true);
  await tab(rahul, "Plan");
  await rahul.getByLabel("Progress of Move the users table").selectOption("done");
  await shot(rahul, "own-plan");
  await fits(rahul, "own plan");
  assert.deepEqual(errors, []);
}

// Three missed questions, private help, the optional check, review and history.
export async function reviewFlow(t, room) {
  const { root, host, rahul, card, entry, errors, button, shot, fits, ask, tab } = await twoPeople(t, room);
  const { code, expire, offerCheck } = room;
  await button(host, "Questions and decisions").click();

  await tab(host, "Plan");
  await host.getByLabel("Topic", { exact: true }).fill("Database");
  await host.getByLabel("What the team agreed").fill("PostgreSQL");
  await button(host, "Record decision").click();
  await host.locator(".decision").waitFor();
  await tab(host, "Questions");

  // Three delivered questions without a reply, then an optional device check.
  for (const [i, question] of ["Where is the report?", "Is the demo ready?", "Who tests on Friday?"].entries()) {
    await ask(question);
    await expire();
    await entry.getByText("No response recorded").waitFor();
    await card.getByText(i ? "A quick recap, if it helps" : "Asha is still hoping for a reply").waitFor();
    if (i === 1) {
      await card.getByText("PostgreSQL").waitFor();
      await shot(rahul, "recap");
    }
  }
  await host.getByText("3 delivered questions to Rahul have no recorded reply.").waitFor();
  await shot(host, "host-review");
  const cdp = await rahul.context().newCDPSession(rahul);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  for (const round of ["enroll", "return"]) {
    if (round === "return") await offerCheck();
    else await button(host, "Offer a device check").click();
    await card.getByText("Asha asks for a quick device check").waitFor();
    if (round === "enroll") await shot(rahul, "device-check");
    await button(card, "Confirm on this device").click();
    await card.getByText(round === "enroll" ? "New passkey created" : "Device unlock confirmed").waitFor();
    await entry.getByText(round === "enroll" ? /shows less than one used before/ : /does not show who/).waitFor();
    assert.equal(await entry.locator('.trail li[data-state="done"]').count(), 4);
    await button(card, "Done").click();
  }

  // The host sees the whole story before choosing, and nothing happens by itself.
  await host.getByRole("button", { name: "See what happened" }).first().click();
  const review = host.getByRole("dialog");
  await review.getByText("Private reminder shown").waitFor();
  await review.getByText("Private recap offered").waitFor();
  await shot(host, "host-timeline");
  await button(review, "Check in privately").click();
  await card.getByText("Is everything okay?").waitFor();
  await shot(rahul, "contact");
  await button(card, "I’m here").click();
  await card.waitFor({ state: "detached" });

  // The person asked can correct the shared record and declare an assistant.
  await button(rahul, "More options").click();
  await rahul.getByRole("dialog").getByRole("button", { name: "Questions" }).click();
  const own = rahul.locator(".entryRecord");
  await own.filter({ hasText: "Who tests on Friday?" }).getByRole("button", { name: "Correct this record" }).click();
  await rahul.getByLabel("What should this say?").fill("I answered this in the group chat");
  await button(rahul, "Save correction").click();
  await host.getByText("Correction from Rahul").waitFor();
  await host.getByText("3 delivered questions to Rahul have no recorded reply.").waitFor({ state: "detached" });
  await shot(rahul, "own-record");
  await shot(host, "host-corrected");
  await fits(rahul, "record");
  await tab(rahul, "Privacy");
  await rahul.getByLabel(/AI help in this meeting/).selectOption("representative");
  await host.locator(".tile .tag").getByText("Rahul · AI representative").waitFor();
  for (const [width, height] of [[320, 568], [768, 1024], [1024, 768], [1280, 720], [844, 390]]) {
    await host.setViewportSize({ width, height });
    await host.waitForTimeout(60);
    await fits(host, "host panel at " + width);
    await shot(host, "host" + width);
  }

  // Session history shows each person their own view.
  for (const [page, name] of [[host, "history-host"], [rahul, "history-own"]]) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(root + "sessions?meeting=" + code);
    await button(page, "Questions").click();
    await page.locator(".entryRecord").first().waitFor();
    await shot(page, name);
  }
  assert.equal(await host.getByRole("button", { name: "Correct this record" }).count(), 0);
  assert.ok((await rahul.getByRole("button", { name: "Correct this record" }).count()) > 0);
  assert.deepEqual(errors, []);
}
