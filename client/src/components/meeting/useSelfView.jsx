import { Move, Maximize2 } from "lucide-react";
import { useRef, useState } from "react";
import { clamp } from "./layout";

export function useSelfView(width, height, ratio, resetId) {
  const [saved, save] = useState({});
  const pos = saved.id === resetId ? saved : {x:1,y:1,size:230};
  const set = value => save({...value,id:resetId});
  const start = useRef(null);
  const max = Math.min(width*.48,height*.52*ratio,440);
  const min = Math.min(Math.max(132,92*ratio),max);
  const w = clamp(pos.size, min, max);
  const h = Math.min(height*.6,Math.max(92,w/ratio));
  const dx = Math.max(1,width-w-20), dy = Math.max(1,height-h-20);
  function adjust(base, x, y, resize) {
    set(resize ? {...base,size:clamp(base.size+x, min,max)}
      : {...base,x:clamp(base.x+x/dx,0,1),y:clamp(base.y+y/dy,0,1)});
  }
  function handle(resizing) {
    return {
      "aria-label": resizing ? "Resize self-view using left and right arrows" : "Move self-view using arrow keys",
      onPointerDown(e) {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = {x:e.clientX,y:e.clientY,base:{...pos,size:w}};
      },
      onPointerMove(e) {
        const a = start.current;
        if (a) adjust(a.base,e.clientX-a.x,e.clientY-a.y,resizing);
      },
      onLostPointerCapture() { start.current = null; },
      onKeyDown(e) {
        const d = {ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[e.key];
        if (!d) return;
        e.preventDefault();
        adjust({...pos,size:w},d[0],d[1],resizing);
      },
    };
  }
  return {
    style:{width:w,height:h,left:10+dx*pos.x,top:10+dy*pos.y,zIndex:2},
    handles: <>
      <button className="moveSelf" {...handle(false)}><Move size={16}/></button>
      <button className="sizeSelf" {...handle(true)}><Maximize2 size={16}/></button>
    </>,
  };
}
