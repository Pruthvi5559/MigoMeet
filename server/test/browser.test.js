import { test } from "node:test";
import assert from "node:assert/strict";
import { api, io, lifecycle, sql, url } from "./harness.js";

// Each run has its own server and database, so they can go side by side.
async function meetingFor(title) {
  const { meeting } = await api("meetings", "Asha", { title, access: { mode: "open", before: true } });
  return {
    url,
    code: meeting.meetingId,
    async expire() {
      await sql`UPDATE participation_requests SET deadline=now()-interval '1 second' WHERE state='open' AND meeting_id=${meeting.id}`;
      await lifecycle.settle();
    },
    // The panel offers one check. A second one here covers a returning passkey.
    async offerCheck() {
      const { ask, records } = await import("../services/participation.js");
      const id = await ask(meeting.meetingId, meeting.id, "Asha", { targetId: "Rahul", kind: "device" });
      assert.ok(id);
      io.to(meeting.meetingId).emit("participation-update", (await records(meeting.id, { id }))[0]);
    },
  };
}
const flows = await import("./participationBrowser.js");
test("one host approval survives guest refreshes but not an explicit leave", async t => {
  const { meeting } = await api("meetings", "Asha", { title: "Refresh", access: { mode: "approval" } });
  await flows.refreshFlow(t, { url, code: meeting.meetingId, approval: true });
});
test("questions in the browser", async (t) => flows.questionsFlow(t, await meetingFor("Project review")));
test("plan and permissions in the browser", async (t) => flows.planFlow(t, await meetingFor("Project review")));
test("review and history in the browser", async (t) => flows.reviewFlow(t, await meetingFor("Project review")));
