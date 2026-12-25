import { createRoot } from "react-dom/client";
import { useState } from "react";
import { defaults } from "../src/components/meeting/layout";
import VideoGrid from "../src/components/meeting/VideoGrid";
import LayoutMenu from "../src/components/meeting/LayoutMenu";
import ControlBar from "../src/components/ControlBar";
import "../src/index.css";
import "../src/pages/room.css";

// Only this fixture creates synthetic tracks. No account, devices or signaling.
const params = new URLSearchParams(location.search);
const count = Math.min(100,Number(params.get("count")) || 8);
const audit = { attached:0, detached:0 };
const audioTrack = {
  attach() { audit.attached++; },
  detach() { audit.detached++; },
};
function source(w,h) {
  const canvas = document.createElement("canvas");
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#eff5ff";
  ctx.fillRect(0,0,w,h);
  ctx.fillStyle="#122245";
  ctx.font="bold 42px sans-serif";
  ctx.fillText("TransitIQ   /   Pilot review",60,95);
  ctx.font="34px sans-serif";
  ctx.fillText("On-time departures",60,230);
  ctx.fillStyle="#215ce4";
  ctx.font="bold 118px sans-serif";
  ctx.fillText("72%",55,370);
  [32,41,39,55,63,72].forEach((v,i)=>{
    ctx.fillStyle=i===5?"#215ce4":"#9bbcff";
    ctx.fillRect(525+i*109,540-v*5,80,v*5);
  });
  ctx.strokeStyle="#215ce4";
  ctx.lineWidth=5;
  ctx.strokeRect(3,3,w-6,h-6);
  return {
    attach(el) { el.srcObject=canvas.captureStream(1); ctx.fillRect(10,10,1,1); },
    detach(el) { el.srcObject?.getTracks().forEach(track => track.stop()); el.srcObject=null; },
  };
}
const screen=source(1280,720);
const users=Array.from({length:count-1},(_,i)=>({
  socketId:"p"+i, userName:["Ananya Rao","Mei Chen","Daniel Cole","Isha Shah","Leo Martin","Noor Ali","Kabir Roy"][i] || "Guest "+i,
  audioTrack, speaking:i===0, audioEnabled:i===0,
}));
export function Fixture() {
  const [options,setOptions]=useState({...defaults,layout:params.get("layout") || defaults.layout});
  const [pinned,pin]=useState(null);
  const [menu,setMenu]=useState("");
  const [share,toggle]=useState(!params.has("camera"));
  const [result,setResult]=useState("");
  const change=patch=>setOptions(old=>({...old,...patch}));
  const rtc={remoteUsers:users.map((u,i)=>i===0 && share ? {...u,screenShareTrack:screen}:u),
    raisedHands:[], pending:{}, status:"Connected", toggleScreenShare:()=>toggle(!share)};
  const layoutSelect=<button onClick={()=>setMenu("Layout")}>Layout</button>;
  function check() {
    const area=document.querySelector(".gridArea").getBoundingClientRect();
    const tiles=[...document.querySelectorAll(".gridArea .tile")];
    const inside=tiles.every(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=area.left-1 && r.top>=area.top-1 && r.right<=area.right+1 && r.bottom<=area.bottom+1;
    });
    const video=document.querySelector(".presentation");
    const ok=inside && tiles.length && audit.attached===count-1 && !audit.detached &&
      (!video || (getComputedStyle(video).objectFit==="contain" && video.videoWidth===1280));
    setResult((ok?"Pass":"Fail")+" · "+tiles.length+" tiles · "+audit.attached+" audio");
  }
  return <main className="room call">
    <div className="row top">
      <img width="26" src="/favicon.svg" alt="MigoMeet"/>
      {layoutSelect}<button onClick={check}>Check</button><span role="status">{result}</span>
    </div>
    <div className="stage">
      <VideoGrid {...{rtc,options,pinned,pin,change}} resetId={0} user={{name:"Pruthvi"}} host mirror/>
      {params.has("panel") && <aside className="chat">Meeting chat</aside>}
    </div>
    <ControlBar {...{rtc,menu,setMenu,layoutSelect,change}} prefs={options} chat={{unreadCount:0}} leave={{}}/>
    {menu==="Layout" && <LayoutMenu options={options} update={change} close={()=>setMenu("")} reset={()=>change(defaults)}/>}
  </main>;
}
createRoot(document.getElementById("root")).render(<Fixture/>);


async function runChecks() {
  const wait = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const find = label => document.querySelector('[aria-label="'+label+'"]');
  const verify = async () => {
    await wait();
    document.querySelector(".top button:last-of-type").click();
    await wait();
    const status = document.querySelector("[role=status]").textContent;
    if (!status.startsWith("Pass")) throw new Error(status);
    if (document.documentElement.scrollWidth > innerWidth) throw new Error("Horizontal overflow");
  };
  await wait();
  const video = document.querySelector(".presentation");
  if (video && !video.videoWidth)
    await Promise.race([new Promise(resolve => video.addEventListener("loadedmetadata",resolve,{once:true})),
      new Promise(resolve => setTimeout(resolve,3000))]);
  await verify();
  const divider = document.querySelector("[role=separator]");
  if (divider) {
    divider.dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}));
    await verify();
    if (divider.getAttribute("aria-valuenow") !== divider.getAttribute("aria-valuemin"))
      throw new Error("Divider did not resize");
  }
  if (find("Next participants") && !find("Next participants").disabled) {
    find("Next participants").click();
    await verify();
    find("Previous participants").click();
    await verify();
  }
  if (find("Hide participants")) {
    find("Hide participants").click();
    await verify();
    find("Show participants").click();
    await verify();
  }
  if (video && !video.isConnected) throw new Error("Share remounted");
  document.title="PASS · Meeting layout regression";
}

if (params.has("test")) runChecks().catch(error => {
  document.title="FAIL · "+error.message;
  document.querySelector("[role=status]").textContent=document.title;
});

