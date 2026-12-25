import { createRoot } from "react-dom/client";
import { useState } from "react";
import { MemoryRouter, Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Avatar, Logo } from "../src/components/UI";
import "../src/index.css";

const params = new URLSearchParams(location.search);
const root = document.getElementById("root");
const sizes = [[320,568],[360,800],[390,844],[430,932],[768,1024],[1024,768],
  [1280,720],[1366,768],[1440,900],[1920,1080],[2560,1440],[844,390],[568,320]];

async function runMatrix() {
  const frame = document.createElement("iframe");
  frame.style.border = "0";
  document.body.append(frame);
  let failures = 0;
  for (const theme of ["light","dark"]) {
    for (const [w,h] of sizes) {
      frame.width = w;
      frame.height = h;
      const load = new Promise(resolve => { frame.onload = resolve; });
      frame.src = "./lobby.html?theme=" + theme;
      await load;
      const doc = frame.contentDocument;
      const wait = () => new Promise(resolve => setTimeout(resolve, 100));
      for (let n=0; n<40 && !doc.querySelector(".accessPrompt"); n++) await wait();
      await doc.fonts.ready;
      const bounds = sel => doc.querySelector(sel).getBoundingClientRect();
      const errors = [];
      const check = (condition, label) => { if (!condition) errors.push(label); };
      try {
        const lobby = bounds(".lobby"), header = bounds("header"), cam = bounds(".cam");
        const prompt = bounds(".accessPrompt"), panel = bounds(".joinPanel");
        check(Math.abs(lobby.left + lobby.right - w) < 2, "horizontal center");
        if (h >= 680) check(Math.abs(lobby.top - header.bottom - (h-lobby.bottom)) < 2, "vertical center");
        check(doc.documentElement.scrollWidth <= w, "width");
        if (w >= 1024) check(doc.documentElement.scrollHeight <= h, "desktop height");
        check(cam.top <= prompt.top && cam.bottom >= prompt.bottom, "prompt height");
        check(cam.right <= panel.left || bounds(".previewGroup").bottom <= panel.top, "overlap");
        doc.querySelector(".accessPrompt button").click();
        await wait();
        check(!!doc.querySelector(".deviceStatus button"), "denied");
        check(Math.abs(cam.top-bounds(".cam").top) < 1, "layout shift");
        doc.querySelector(".deviceStatus button").click();
        await wait();
        check(doc.querySelectorAll("dialog [role=alert]").length === 2, "recovery");
        doc.querySelector("dialog [aria-label=Close]").click();
        await wait();
        doc.querySelector(".join").click();
        await wait();
        check(doc.querySelector("output")?.textContent === "false,false", "muted join");
      } catch (e) { errors.push(e.message); }
      if (errors.length) failures++;
      const result = document.createElement("p");
      result.textContent = [theme, w+" × "+h, errors.join(", ") || "PASS"].join(" · ");
      root.append(result);
    }
  }
  frame.remove();
  document.title = failures ? failures+" lobby failures" : "PASS · Lobby";
}

export function Fixture({ Prejoin }) {
  const [prefs, setPrefs] = useState({});
  const [joined, join] = useState(null);
  if (joined) return <output>{String(joined.audio)+","+String(joined.video)}</output>;
  return (
    <Prejoin code="abc-def-ghi" title="Product design review" person={{name:"Pruthviraj Guttedar"}}
      prefs={prefs} change={patch => setPrefs({...prefs,...patch})} join={join}
      back={<Link className="row back" to="/dashboard"><ArrowLeft size={18}/>Back to dashboard</Link>}>
      <header><div className="row wrap"><Logo/><span className="grower"/><Avatar name="Pruthviraj Guttedar"/></div></header>
    </Prejoin>
  );
}

async function renderLobby() {
  document.documentElement.dataset.theme = params.get("theme") || "light";
  // Deny synthetic inputs inside this fixture. Never request real devices.
  Object.defineProperty(navigator,"permissions",{value:{query:async () => ({state:"prompt"})}});
  Object.defineProperty(navigator,"mediaDevices",{value:Object.assign(new EventTarget(),{
    enumerateDevices:async () => [],
    getUserMedia:async () => { throw new DOMException("Denied","NotAllowedError"); },
  })});
  const { Prejoin } = await import("../src/pages/MeetingRoom");
  createRoot(root).render(<MemoryRouter><Fixture Prejoin={Prejoin}/></MemoryRouter>);
}

if (params.has("matrix")) runMatrix();
else renderLobby();
