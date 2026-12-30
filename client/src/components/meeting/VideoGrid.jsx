import { attachTrack } from "./attachTrack";
import { memo, useCallback, useState, useRef, useEffect, useLayoutEffect } from "react";
import { ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, PinOff, AudioLines } from "lucide-react";
import VideoTile from "./VideoTile";
import { Icon } from "../UI";
import { geometry, selectView } from "./layout";
import { Divider } from "./StageControls";
import { useSelfView } from "./useSelfView";

const AudioTrack = memo(function AudioTrack({ track }) {
  const ref = useRef(null);
  useEffect(() => attachTrack(track, ref.current), [track]);
  return <audio ref={ref} autoPlay />;
});

function useStageSize(ref) {
  const [size, resize] = useState([0, 0]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{contentRect}]) => {
      const w = Math.floor(contentRect.width), h = Math.floor(contentRect.height);
      resize(old => old[0] === w && old[1] === h ? old : [w,h]);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

// Cropping is fine until it costs too much of the picture, such as a phone held upright.
const crops = (source, frame) => Math.min(source/frame,frame/source) > .5;

export default function VideoGrid({ rtc, user, host, options, mirror, pinned, pin, change, resetId, panel }) {
  const ref = useRef(null), swipe = useRef(null);
  const [width, height] = useStageSize(ref);
  const pageKey = JSON.stringify([pinned,options.layout,resetId]);
  const [paging, selectPage] = useState({});
  const page = paging.key === pageKey ? paging.page : 0;
  const setPage = page => selectPage({key:pageKey,page});
  const [peek, setPeek] = useState(null);
  const visit = peek?.pageKey === pageKey ? peek.key : null;
  const setVisit = key => setPeek(key ? {key,pageKey} : null);
  const [speaker, setSpeaker] = useState(null);
  const [preview, setPreview] = useState(null);
  const [dimensions, setDimensions] = useState({});
  const [frames, setFrames] = useState({});
  const framing = frames.id === resetId && frames.fill === options.fill ? frames.values : {};
  const people = [
    { ...user, userName:user.name, socketId:"local", local:true, isHost:host,
      videoTrack:rtc.localVideoTrack, screenShareTrack:rtc.localScreenShareTrack,
      audioEnabled:rtc.audioEnabled, videoEnabled:rtc.videoEnabled,
      speaking:rtc.speaking, quality:rtc.quality },
    ...rtc.remoteUsers,
  ];
  const cameras = people.map(p => ({...p,key:p.socketId}));
  const shares = cameras.filter(p => p.screenShareTrack).map(p => ({...p,screen:true,key:"screen-"+p.key}));
  const tiles = [...shares,...cameras];
  const candidate = cameras.find(p => p.speaking && p.key === speaker)?.key ||
    cameras.find(p => p.speaking)?.key;
  useEffect(() => {
    if (!candidate || candidate === speaker) return;
    const timer = setTimeout(() => setSpeaker(candidate), 850);
    return () => clearTimeout(timer);
  }, [candidate,speaker]);
  const { focus, share, manual, rest, pip } = selectView(tiles,options,pinned,visit,speaker);
  const visiting = !!visit && visit === focus?.key;
  const missingPin = pinned && !manual;
  useEffect(() => {
    if (missingPin) pin(null);
  }, [missingPin,pin]);
  if (peek && (!visiting || !share)) setPeek(null);
  const measure = useCallback((key, ratio) => {
    if (ratio > 0 && Number.isFinite(ratio))
      setDimensions(old => old[key] === ratio ? old : {...old,[key]:ratio});
  }, []);
  const pinTile = useCallback(key => {
    setPeek(null);
    pin(key);
  }, [pin]);
  const setFill = useCallback((key,value) => {
    setFrames(old => {
      const previous = old.id === resetId && old.fill === options.fill ? old.values : {};
      return {id:resetId,fill:options.fill,values:{...previous,[key]:value}};
    });
  }, [resetId,options.fill]);
  const ratio = p => (p && (p.screen || p.videoEnabled) && dimensions[p.key]) || 16/9;
  // On phones the frame's buttons get a row of their own instead of covering it.
  const row = focus && !pip && width < 600 && height >= 240 ? 46 : 0;
  const plan = geometry(width,height-row,rest.map(ratio),
    {...options,sidebarWidth:preview ?? options.sidebarWidth},!!focus,pip,ratio(focus));
  if (row) for (const box of [plan.main,...plan.slots,plan.nav]) if (box) box.top += row;
  const self = useSelfView(width,height,ratio(cameras[0]),resetId);
  const capacity = plan.slots.length;
  const pages = capacity ? Math.ceil(rest.length / capacity) : 1;
  const index = Math.min(page,Math.max(0,pages-1));
  const from = index * capacity;
  const visible = rest.slice(from,from+capacity);
  const talking = rest.findIndex(t => !t.screen && t.key === speaker && t.speaking);
  const jump = capacity && talking >= 0 ? Math.floor(talking/capacity) : -1;
  // Tiles glide to their places when the arrangement changes, but follow the
  // pointer directly while someone resizes or drags.
  const shape = JSON.stringify([focus?.key,visible.map(p => p.key),!!plan.divider,panel,resetId]);
  const [motion, setMotion] = useState({shape,moving:false});
  if (motion.shape !== shape) setMotion({shape,moving:true});
  useEffect(() => {
    if (!motion.moving) return;
    const timer = setTimeout(() => setMotion(old => ({...old,moving:false})), 420);
    return () => clearTimeout(timer);
  }, [motion]);
  function toggleStrip() {
    if (options.layout === "Focus only") change({layout: "Automatic", hideStrip:false});
    else change({hideStrip:!!capacity});
  }
  function tile(p, style, floating = false) {
    const track = p.screen ? p.screenShareTrack : p.videoTrack;
    return (
      <VideoTile key={p.key} {...style} mirror={mirror} pinned={p.key === pinned}
        pin={pinTile} tileKey={p.key}
        name={p.userName} local={p.local} image={p.image} screen={p.screen}
        camera={p.screen || p.videoEnabled} track={track} host={p.isHost} delegate={p.delegate} away={p.away}
        muted={!p.audioEnabled} speaking={p.speaking} quality={p.quality}
        hand={1+rtc.raisedHands.findIndex(h => h.socketId === (p.local ? rtc.localSocketId : p.socketId))}
        measure={measure} fill={framing[p.key] ?? (options.fill && crops(ratio(p),style.width/style.height))}
        setFill={setFill}
        resetId={resetId}>
        {floating && self.handles}
      </VideoTile>
    );
  }
  const controls = focus && !pip && plan.main && plan.main.height >= 145;
  const showShare = manual && share && !manual.screen && !visiting;
  const lastRow = visible.length && visible.length < capacity && !plan.divider
    ? visible.filter((_,i) => plan.slots[i].top === plan.slots[visible.length-1].top).length : 0;
  const shift = lastRow ? (width - plan.slots[visible.length-1].left - plan.slots[visible.length-1].width -
    plan.slots[visible.length-lastRow].left) / 2 : 0;
  return (
    <div className={"gridArea" + (motion.moving && preview === null ? " moving" : "")} ref={ref}
      onTouchStart={e => {
        swipe.current = e.touches.length === 1 && !e.target.closest("button, .presentationView, [role=separator]")
          ? e.touches[0] : null;
      }}
      onTouchEnd={e => {
        const start = swipe.current, end = e.changedTouches[0];
        swipe.current = null;
        if (!start || pages < 2 || !end) return;
        const dx = start.clientX-end.clientX;
        if (Math.abs(dx) > Math.max(48,Math.abs(start.clientY-end.clientY)*1.5))
          setPage(Math.max(0,Math.min(pages-1,index+Math.sign(dx))));
      }}>
      {rtc.remoteUsers.map(p => p.audioTrack && <AudioTrack key={p.socketId} track={p.audioTrack}/>)}
      {controls && (
        <div className={"focusTools row" + (row ? " ownRow" : "")}
          style={{left:plan.main.left,top:plan.main.top-row,width:row ? plan.main.width : undefined}}>
          {showShare && <button onClick={() => setVisit(share.key)}>View share</button>}
          {visiting && <button onClick={() => setVisit(null)}>{manual ? "Back to pin" : "View share"}</button>}
          {focus.screen && !visiting &&
            <button onClick={() => setVisit(focus.socketId)}>Presenter</button>}
          {manual && <Icon label="Unpin" onClick={() => { setVisit(null); pin(null); }}><PinOff size={17}/></Icon>}
          {!!rest.length && !plan.collapsed && <Icon label={capacity ? "Hide participants" : "Show participants"}
            onClick={toggleStrip}>{capacity ? <PanelRightClose/> : <PanelRightOpen/>}</Icon>}
        </div>
      )}
      {[
        ...(focus && plan.main ? [tile(focus,plan.main)] : []),
        ...(pip && plan.main ? [tile(cameras[0],self.style,true)] : []),
        ...visible.map((p,i) => tile(p,i < visible.length-lastRow ? plan.slots[i] :
          {...plan.slots[i],left:plan.slots[i].left+shift})),
      ]}
      {plan.divider && <Divider divider={plan.divider} change={change} preview={setPreview}/>}
      {!!plan.nav && (
        <div className="pageTools row" style={plan.nav}>
          <Icon label="Previous participants" disabled={!index} onClick={() => setPage(index-1)}><ChevronLeft/></Icon>
          {jump >= 0 && jump !== index ?
            <Icon label={"Page " + (index+1) + " of " + pages + ". Show speaker " + rest[talking].userName + " on page " + (jump+1)}
              onClick={() => setPage(jump)}><AudioLines size={18}/></Icon> :
            <span aria-live="polite">{index+1} / {pages}</span>}
          <Icon label="Next participants" disabled={index+1>=pages} onClick={() => setPage(index+1)}><ChevronRight/></Icon>
        </div>
      )}
    </div>
  );
}
