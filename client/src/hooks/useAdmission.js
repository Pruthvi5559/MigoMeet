import {useState,useEffect,useRef} from "react";import toast from "react-hot-toast";import {socket} from "../config/socket";
const request=(roomId,event,data)=>socket.connected?socket.timeout(8000).emitWithAck(event,{roomId,...data}).catch(()=>false):Promise.resolve(false);
export function chime(){
 try{const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain();
 gain.gain.value=.035;gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.26);osc.frequency.value=720;
 osc.connect(gain).connect(ctx.destination);osc.onended=()=>ctx.close();osc.start();osc.stop(ctx.currentTime+.28)}catch{/* optional */}
}
export function useAdmission(room,host,connected,prefs){
 const [info,set]=useState({policy:room.access,requests:[]}),[busy,wait]=useState(false),[dismiss,hide]=useState(""),[failed,fail]=useState(false);
 const id=room.meetingId,revision=useRef(0),seen=useRef("");
 useEffect(()=>{
 function policy(policy){revision.current++;set(old=>({...old,policy}))}
 socket.on("access-policy",policy);
 return ()=>socket.off("access-policy",policy);
 },[]);
 useEffect(()=>{
 if(!host||!connected)return;
 let alive=true,timer;
 async function refresh(){
 const rev=revision.current;
 const next=await request(id,"admission-list");
 if(!alive)return;
 if(rev===revision.current){
 fail(!next);
 if(next){
 const last=next.requests.at(-1)?.id;
 if(last&&+last>+seen.current){seen.current=last;if(prefs.requestSound)chime()}
 set(old=>JSON.stringify(next)===JSON.stringify(old)?old:next);
 }}
 timer=setTimeout(refresh,3000)
 }
 refresh();return ()=>{alive=false;clearTimeout(timer)}
 },[id,host,connected,prefs.requestSound]);
 async function run(action,ids,patch){
 if(busy)return;
 wait(true);revision.current++;
 const result=await request(id,"admission-update",{action,ids,patch});
 if(!result)toast.error("Couldn’t confirm. Check meeting access and retry.");
 else if(!patch)toast(result.changed? (action==="admit"?"Approved ":"Denied ")+result.changed+" of "+ids.length:"No changes. Check available places and pending requests.",{id:"presence"});
 const next=await request(id,"admission-list");revision.current++;
 if(next)set(next);fail(!next);wait(false)
 }
 const last=info.requests.at(-1)?.id;
 return {...info,run,busy:busy||!connected,failed,visible:connected&&last&&last!==dismiss&&prefs.requestAlerts!==false,hide:()=>hide(last)};
}
