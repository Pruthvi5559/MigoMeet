import { delegateLabel } from "../../lib/participation";
import { attachTrack } from "./attachTrack";
import { memo, useRef, useEffect, useState } from "react";
import { MicOff, Ellipsis, SignalLow, MonitorUp, Pin, PinOff, Maximize, Minimize, RotateCcw, Scan, Crop } from "lucide-react";
import { Avatar, Icon } from "../UI";
import { tone } from "../../utils";
import HandBadge from "./HandBadge";
import { Menu } from "./Popover";
import { clamp } from "./layout";
import toast from "react-hot-toast";

const origin = {scale:1,x:0,y:0};

function useZoom(resetId, track) {
  const [saved, save] = useState({});
  const view = saved.track === track && saved.id === resetId ? saved.view : origin;
  const set = view => save({view,track,id:resetId});
  const gesture = useRef(null);
  function points(e) {
    const [a,b=a] = e.touches;
    return {
      x:(a.clientX+b.clientX)/2, y:(a.clientY+b.clientY)/2,
      span:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),
    };
  }
  function start(e) {
    if (!e.touches.length) { gesture.current = null; return; }
    gesture.current = {...points(e),view};
  }
  function move(e) {
    const base = gesture.current;
    if (!base || !e.touches.length) return;
    const next = points(e);
    const {width,height,left,top} = e.currentTarget.getBoundingClientRect();
    const scale = clamp(base.view.scale*(base.span ? next.span/base.span : 1),1,5);
    const factor = scale/base.view.scale;
    function pan(length, offset, initial, now, prior) {
      const limit = (scale-1)/2;
      return clamp(prior*factor+(now-initial+(initial-offset-length/2)*(1-factor))/length,-limit,limit);
    }
    set({scale,x:pan(width,left,base.x,next.x,base.view.x),y:pan(height,top,base.y,next.y,base.view.y)});
  }
  return {
    handlers:{onTouchStart:start,onTouchMove:move,onTouchEnd:start,onTouchCancel:() => { gesture.current=null; }},
    transform:"translate("+view.x*100+"%,"+view.y*100+"%) scale("+view.scale+")",
    zoomed:view.scale>1,
    reset:() => set(origin),
  };
}

function VideoTile({
  track, name, image, delegate, away, local, mirror, screen, camera, hand, host, speaking, quality,
  muted, pin, tileKey, pinned, measure, fill, setFill, left, top, width, height, zIndex, children, resetId,
}) {
  const ref = useRef(null), box = useRef(null);
  const [open, set] = useState(null);
  const [full, setFull] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const zoom = useZoom(resetId,track);
  useEffect(() => {
    const node = ref.current;
    if (!track || !node) return;
    return attachTrack(track, node, ratio => measure(tileKey,ratio));
  }, [track, camera, measure, tileKey]);
  useEffect(() => {
    if (!full) return;
    const sync = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange",sync);
    return () => document.removeEventListener("fullscreenchange",sync);
  }, [full]);
  useEffect(() => {
    if (!expanded) return;
    const exit = e => {
      if (e.key === "Escape" && !e.target.closest("dialog")) setExpanded(false);
    };
    document.addEventListener("keydown",exit);
    return () => document.removeEventListener("keydown",exit);
  }, [expanded]);
  async function expand() {
    if (expanded || !document.fullscreenEnabled) { setExpanded(!expanded); return; }
    try {
      if (document.fullscreenElement === box.current) await document.exitFullscreen();
      else { await box.current.requestFullscreen(); setFull(true); }
    } catch {
      setExpanded(true);
      toast("Using the expanded meeting view.");
    }
  }
  const activity = screen ? "Screen" : muted ? "Muted" : speaking ? "Speaking" : "Microphone on";
  return (
    <div data-camera={screen?undefined:tileKey} className={"tile " + (speaking && !screen ? "speaking " : "") + (children ? "floatingSelf " : "") + (expanded ? "expandedTile" : "")}
      ref={box} style={{left,top,width,height,zIndex,"--tone":tone(name)}}>
      {track && camera ? (
        <div className={screen ? "presentationView" : "cameraView"} {...(screen ? zoom.handlers : {})}>
          <video ref={ref} muted autoPlay playsInline
            className={screen ? "presentation" : local && mirror ? "mirror" : ""}
            style={screen ? {transform:zoom.transform} : {objectFit:fill ? "cover" : "contain"}}/>
        </div>
      ) : (
        <div className="noVideo">
          <Avatar name={name} image={image}/>
          <span className={camera ? "" : "sr-only"}>{camera ? "Connecting video" : "Camera Off"}</span>
        </div>
      )}
      <div className="tag row">
        {pinned && <Pin aria-label="Pinned"/>}
        <span className="sr-only">{activity}</span>
        {screen ? <MonitorUp/> : muted ? <MicOff className="muted"/> :
          speaking && <span className="voice" aria-hidden="true"><i/><i/><i/></span>}
        <span className="cut">{name}{local ? " (you)" : ""}{screen ? " · Screen" : host ? " · Host" : delegate ? " · " + delegateLabel(delegate) : ""}{!screen && away ? " · On a break" : ""}</span>
        {["poor","lost"].includes(quality) && <SignalLow aria-label="Weak connection"/>}
      </div>
      {!screen && <HandBadge order={hand}/>}
      <Icon label={"Options for " + name + (screen ? " screen" : "")} className="opts" aria-haspopup="dialog" onClick={e => set(e.currentTarget)}>
        <Ellipsis size={18}/>
      </Icon>
      {screen && <div className="shareActions row">
        {zoom.zoomed && <Icon label="Reset zoom" onClick={zoom.reset}><RotateCcw size={17}/></Icon>}
        <Icon label={full || expanded ? "Exit fullscreen" : "Expand screen"} onClick={expand}><Maximize size={17}/></Icon>
      </div>}
      {!full && !expanded && children}
      {open && (
        <Menu label={name} anchor={open} close={() => set(null)} items={[
          [pinned ? PinOff : Pin, pinned ? "Unpin" : "Pin", () => pin(pinned ? null : tileKey)],
          !screen && [fill ? Scan : Crop, fill ? "Fit to frame" : "Fill frame", () => setFill(tileKey,!fill)],
          [full || expanded ? Minimize : Maximize, full || expanded ? "Exit fullscreen" : "Fullscreen", expand],
        ]}/>
      )}
    </div>
  );
}
export default memo(VideoTile);
