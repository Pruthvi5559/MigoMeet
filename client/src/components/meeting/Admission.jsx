import {useCallback,useState,useEffect,useRef} from "react";
import {Mic,MicOff,ShieldCheck,DoorOpen,LockKeyhole,X} from "lucide-react";
import toast from "react-hot-toast";

import {useApi} from "../../hooks/workspace";
import {Modal,Avatar,Icon} from "../UI";
import "./interactions.css";

export function AccessOptions({policy,update,disabled=false}){
return <fieldset className="entryOptions" disabled={disabled||policy.locked}><legend>Who can join?</legend>
{["approval","open"].map((mode,i)=><button type="button" key={mode} aria-pressed={mode===policy.mode} onClick={()=>mode!==policy.mode&&update({mode,before:false})}>
{i?<DoorOpen/>:<ShieldCheck/>}<span><strong>{i?"Open":"Host approval"}</strong><small>{i?"Signed-in people with the link can join.":"Review each request before entry."}</small></span></button>)}
{policy.mode==="open"&&<Toggle label="Join before host" checked={policy.before} onChange={before=>update({before})}/>}
</fieldset>
}
function Toggle({label,checked,onChange}){
 return <label className="entryToggle">{label}<input type="checkbox" checked={!!checked} onChange={e=>onChange(e.target.checked)}/></label>
}
const states={
 absent:"Waiting for the host to arrive",waiting:"Waiting for host approval",paused:"The host locked the meeting. Your request is paused.",locked:"This meeting is locked.",full:"Meeting full. Waiting for a place.",approved:"Admitted! Joining…",open:"Joining…",busy:"There’s a recent request. Check your other tab or try again shortly.",denied:"The host declined your request. Try again in 30 seconds.",expired:"Request expired. Ask to join again.",ended:"This meeting has ended.",removed:"The host removed you from this meeting.",offline:"Connection lost. Retrying…",auth:"Session expired. Sign in again.",sending:"Sending request…"
}
function remember(key,value){
 try{if(value)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key)}catch{ /* storage optional */ }
}
export function Entry({setHeading,code,person,access,ready,join}){
 const call=useApi(),key="waiting."+code+"."+person.id;
 const [attempt,set]=useState(()=>{try{return sessionStorage.getItem(key)}catch{return null}});
 const [state,show]=useState("");
 useEffect(()=>{setHeading?.(({waiting:"Request sent",absent:"Waiting for host",paused:"Requests paused",locked:"Meeting locked",denied:"Request declined",approved:"You’re in!",full:"Meeting full",ended:"Meeting ended",offline:"Reconnecting…",removed:"Access unavailable",expired:"Request expired",auth:"Please sign in"})[state]||"")},[state,setHeading]);
 const path="/"+code+"/waiting";
 const latest=useRef(ready);
 useEffect(()=>{latest.current=ready},[ready]);
 useEffect(()=>{
 if(!attempt)return;
 let alive=true,timer,action="request";
 async function poll(){
 try{
 const {state:s}=await call(path,{method:"POST",data:{attempt,action},timeout:9000});
 if(!alive)return;
 action="status";show(s);
 if(["approved","open"].includes(s)){
 timer=setTimeout(()=>{remember(key,null);join({...latest.current,attempt})},400);return;
 }
 if(!["waiting","absent","paused","full"].includes(s)){remember(key,null);set(null);return}
 }catch(e){
 if(!alive)return;
 if([400,401,403].includes(e.response?.status)){remember(key,null);show("auth");set(null);return}
 show("offline");
 }
 timer=setTimeout(poll,2200);
 }
 poll();return ()=>{alive=false;clearTimeout(timer)}
 },[attempt,path,join,key,call]);
 const cancel=useCallback(()=>{
 set(null);remember(key,null);show("");
 call(path,{method:"POST",data:{attempt,action:"cancel"}}).catch(()=>toast.error("Offline. The request will expire automatically."));
 },[attempt,call,key,path]);
 useEffect(()=>{
 if(!attempt)return;
 const back=document.querySelector(".joinActions .back");
 back?.addEventListener("click",cancel);return ()=>back?.removeEventListener("click",cancel);
 },[attempt,cancel]);
 return <div className="entry">
 <p role="status">{states[state]|| (access.mode==="open"?"Only signed-in people can join.":"The host will review your request.")}</p>
 {attempt?<button className="join" onClick={cancel}>Cancel request</button>:!["ended","removed","auth"].includes(state)&&<button className="join blue" onClick={()=>{const id=crypto.randomUUID();remember(key,id);set(id);show("sending")}}>{state?"Try again":access.mode==="open"?"Join meeting":"Ask to join"}</button>}
 <small>No one can see or hear you until you join.</small>
 <details className="recordNotice"><summary>What’s recorded about questions</summary>
 <p>If the host asks you something, MigoMeet records whether it reached you and how you replied. This is deleted after {access.retentionDays} days. You see the same record and can correct it. Staying quiet is never recorded.</p>
 {access.features?.some(name=>name!=="ai")&&<p>The host has allowed {[access.features.includes("speech")&&"speech pick-up",access.features.includes("camera")&&"camera check-ins"].filter(Boolean).join(" and ")}. Each one stays off for you unless you agree inside the meeting.</p>}</details></div>
}
export function AccessDialog({gate:g,close,prefs,change}){
 const [pending,ask]=useState(null);
 const p=g.policy;
 function apply(patch){g.run("settings",[],patch);ask(null)}
 return <Modal title="Meeting access" onClose={close}>{pending?<><p>{pending.locked?"Lock this meeting? People already here stay connected. Pending requests pause until you unlock.":"Switch to open access? Signed-in people, including those waiting, can join without approval."}</p>
 <button onClick={()=>ask(null)}>Cancel</button><button className="blue" disabled={g.busy} onClick={()=>apply(pending)}>{pending.locked?"Confirm lock":"Switch to open"}</button></>:<>
 <AccessOptions policy={p} disabled={g.busy} update={patch=>patch.mode==="open"?ask(patch):apply(patch)}/>
 <button disabled={g.busy} onClick={()=>p.locked?apply({locked:false}):ask({locked:true})}><LockKeyhole size={18}/>{p.locked?"Unlock meeting":"Lock meeting"}</button>
 <fieldset disabled={g.busy}><Toggle label="Allow brief reconnects" checked={p.rejoin!==false} onChange={rejoin=>apply({rejoin})}/>
 <Toggle label="Show invite buttons to participants" checked={p.invite!==false} onChange={invite=>apply({invite})}/></fieldset>
 <strong>Host notifications</strong><Toggle label="Join request alerts" checked={prefs.requestAlerts!==false} onChange={requestAlerts=>change({requestAlerts})}/>
 <Toggle label="Request sound" checked={prefs.requestSound} onChange={requestSound=>{change({requestSound});if(requestSound)chime()}}/></>}</Modal>
}

export function RequestAlert({gate:g,review}){
 const many=g.requests.length>1,who=g.requests[0];
 if(!g.visible||!who||g.policy.locked)return null;
 return <section className="requestAlert"><div className="row"><Avatar {...who}/><strong className="cut grower" role="status">{many?g.requests.length+" people are waiting":who.name+" wants to join"}</strong><Icon label="Dismiss requests" onClick={g.hide}><X size={17}/></Icon></div>
 <div className="row"><button disabled={g.busy} onClick={many?review:()=>g.run("deny",[who.id])}>{many?"Review":"Deny"}</button>
 <button className="blue" disabled={g.busy} onClick={()=>g.run("admit",g.requests.map(r=>r.id))}>{many?"Admit all":"Admit"}</button></div></section>
}
export function Queue({gate:g,host,rtc:r,access,query}){
 const [confirm,ask]=useState(null);
 const paused=g.busy||g.policy.locked;
 const hands=r.raisedHands;
 const denied=g.requests.map(x=>x.id);
 return <>
 {host&&<section className="queue">
 <button onClick={access}><ShieldCheck size={17}/> Meeting access {g.policy.locked?"· Locked":""}</button>
 {g.failed&&<p role="alert">Reconnecting to waiting list…</p>}
 {!!g.requests.length&&<><h4>Waiting to join ({g.requests.length})</h4>
 {g.policy.locked?<p>Requests paused until you unlock.</p>:<small>{g.seats} of {g.capacity} places occupied</small>}
 {g.requests.length>1&&!query&&<div className="row"><button disabled={paused} onClick={()=>ask({ids:denied})}>Deny all</button><button className="blue" disabled={paused} onClick={()=>g.run("admit",denied)}>Admit all</button></div>}
 {g.requests.filter(x=>x.name.toLowerCase().includes(query.toLowerCase())).map(x=><div className="row" key={x.id}>
 <Avatar {...x}/><span className="grower copy">{x.name}<small>{new Date(x.at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</small></span>
 {["deny","admit"].map(a=><button key={a} className={a==="admit"?"blue":""} disabled={paused} onClick={()=>g.run(a,[x.id])}>{a==="admit"?"Admit":"Deny"}</button>)}</div>)}</>}
 </section>}
 {!!hands.length&&<section className="queue"><h4>Raised hands ({hands.length})</h4>
 {host&&hands.length>1&&<button onClick={()=>ask({orders:hands.map(h=>h.handOrder)})}>Lower all hands</button>}
 {hands.map((h,i)=>{const person=r.remoteUsers.find(p=>p.socketId===h.socketId);const mic=person?person.audioEnabled:r.audioEnabled;return <div className="row" key={h.socketId}><span>{i+1}</span><Avatar name={h.userName} image={person?.image}/>{mic?<Mic size={16} aria-label="Microphone on"/>:<MicOff size={16} aria-label="Muted"/>}<span className="grower copy">{h.userName}</span>
 {host?<button onClick={()=>r.lower([h.handOrder])}>Lower</button>:h.socketId===r.localSocketId&&<button onClick={r.toggleRaisedHand}>Lower hand</button>}</div>})}</section>}
 {confirm&&<Modal title={confirm.ids?"Deny "+confirm.ids.length+" requests?":"Lower all raised hands?"} onClose={()=>ask(null)}><button onClick={()=>ask(null)}>Cancel</button><button className="red" onClick={()=>{if(confirm.ids)g.run("deny",confirm.ids);else r.lower(confirm.orders);ask(null)}}>Confirm</button></Modal>}
 </>}
