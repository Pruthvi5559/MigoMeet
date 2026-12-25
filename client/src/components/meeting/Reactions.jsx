import {useState,useEffect,useRef,useLayoutEffect} from "react";
import {createPortal} from "react-dom";
import {socket} from "../../config/socket";
const symbols=["👍","❤️","😂","👏","🎉","😮","🔥","🙌"];
const names=["Like","Love","Laugh","Clap","Celebrate","Surprise","Fire","Appreciation"];
export function Palette({close,send,children,anchor,selected=[]}){
 const ref=useRef(null);
 useLayoutEffect(()=>{
 const d=ref.current;
 function place(){
 if(!anchor||innerWidth<=600){d.removeAttribute("style");return}
 const rect=anchor.getBoundingClientRect();
 d.style.top=Math.max(8,Math.min(innerHeight-d.offsetHeight-8,rect.top-d.offsetHeight-6))+"px";
 d.style.left=Math.max(8,Math.min(innerWidth-d.offsetWidth-8,rect.right-d.offsetWidth))+"px";
 d.style.margin="0";
 }
 d.showModal();place();window.addEventListener("resize",place);
 return ()=>{window.removeEventListener("resize",place);d.close()}
 },[anchor]);
 return <dialog className="palette" ref={ref} aria-label={children?"Message actions":"Reactions"} onClick={e=>{if(e.target===ref.current)close()}} onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>{
 const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-4,ArrowDown:4}[e.key];
 if(step){e.preventDefault();const options=[...ref.current.querySelectorAll("button")];options[(options.indexOf(e.target)+step+options.length)%options.length].focus()}
 }}>
 <div>{symbols.map((emoji,i)=><button type="button" key={emoji} aria-label={names[i]} title={names[i]} aria-pressed={children?selected.includes(emoji):undefined} onClick={()=>{send(emoji);close()}}>{emoji}</button>)}</div>
 {children}</dialog>
}
export function ReactionLayer(){
 const [items,set]=useState([]);
 useEffect(()=>{

 let serial=0,timer;
 function clear(){const now=performance.now();set(list=>list.length?list.filter(a=>a.until>now):list)}
 function receive(a){
 const now=performance.now();
 const item={...a,id:++serial,until:now+2250};
 set(list=>{
 const active=list.filter(x=>x.until>now);
 const same=active.find(x=>x.emoji===item.emoji);
 if(same&&active.length>=4)return [...active.filter(x=>x!==same),{...item,count:(same.count||1)+1}];
 return [...active.filter(x=>x.socketId!==a.socketId).slice(-5),item]
 });
 clearTimeout(timer);timer=setTimeout(clear,2260);
 }
 socket.on("meeting-reaction",receive);
 return ()=>{socket.off("meeting-reaction",receive);clearTimeout(timer)}
 },[]);
 return <div className="reactionLane" aria-label="Meeting reactions" role="group">{items.map(a=>{
 const tile=!a.count&&!matchMedia("(max-width:600px)").matches&&document.querySelector('[data-camera="'+CSS.escape(a.socketId===socket.id?"local":a.socketId)+'"]');
 const node=<span className={"bubble react"+symbols.indexOf(a.emoji)} key={a.id}><b>{a.emoji}</b><small>{a.count?"×"+a.count:a.userName}</small></span>;
 return tile?createPortal(node,tile,a.id):node
 })}</div>
}
