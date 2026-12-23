import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createServer } from "../../client/node_modules/vite/dist/node/index.js";

export async function browserFlow(t, apiUrl, seedHistory) {
    const path = value => fileURLToPath(new URL(value,import.meta.url));
    const vite = await createServer({
        root:path("../../client/"),envDir:false,
        resolve:{alias:{"@clerk/react":path("./clerk.js"),"livekit-client/core":path("./media.js")}},
        define:{"import.meta.env.VITE_CLERK_PUBLISHABLE_KEY":JSON.stringify("fixture"),
            "import.meta.env.VITE_BASE_URL":JSON.stringify("")},
        server:{host:"127.0.0.1",port:0,fs:{allow:[path("../../client/"),path("./")]},
            proxy:{"/api":apiUrl,"/socket.io":{target:apiUrl,ws:true}}},
    });
    t.after(()=>vite.close());
    await vite.listen();
    const root = vite.resolvedUrls.local[0];
    const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "msedge",headless:true});
    t.after(()=>browser.close());
    const page = await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",route=>route.request().url().startsWith(root) ? route.continue() : route.abort());
    await page.goto(root);
    const button = name=>page.getByRole("button",{name,exact:true});
    await button("New Meeting").click();
    await page.locator('video[data-source="camera"]').waitFor();
    assert.equal(await page.getByText("Camera Off").count(),0);
    const meeting = page.url();
    const code = meeting.split("/").pop();
    await button("Share Screen").click();
    await page.locator('video[data-source="screen"]').waitFor();
    await page.getByTitle("Toggle In-Meeting Chat").click();
    const field = page.getByPlaceholder("Type a message...");
    await field.fill("Persist 👋");
    await field.press("Enter");
    await page.getByText("Persist 👋",{exact:true}).waitFor();
    await button("Leave").click();
    await button("New Meeting").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.stopped.sort()),["camera","mic","screen"]);
    await page.evaluate(()=>sessionStorage.denyCamera="yes");
    await page.getByPlaceholder(/Enter meeting code/).fill(code);
    await button("Join").click();
    await page.getByText("Camera Off",{exact:true}).waitFor();
    await page.getByTitle("Mute Microphone").waitFor();
    await page.reload();
    await page.getByText("Camera Off",{exact:true}).waitFor();
    await page.getByTitle("Toggle In-Meeting Chat").click();
    await page.getByText("Persist 👋",{exact:true}).waitFor();
    await page.evaluate(()=>sessionStorage.signedOut="yes");
    await page.goto(meeting);
    await page.getByText("Fixture sign-in").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("redirect_url"),"/meeting/"+code);
    await page.evaluate(()=>delete sessionStorage.signedOut);
    await page.reload();
    await page.getByText("Camera Off",{exact:true}).waitFor();
    await page.getByTitle("End Meeting for All").click();
    await button("New Meeting").waitFor();
    await seedHistory(code);
    await page.goto(root+"sessions");
    await button("Load more sessions").click();
    await button("View Details").nth(21).waitFor();
    await button("View Details").first().click();
    await button("Load older messages").click();
    await page.getByText("Persist 👋",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
}
