import { memo, useRef, useEffect, useState } from "react";
import { MicOff, Mic, AudioLines, Hand, Ellipsis, SignalLow, MonitorUp } from "lucide-react";
import { Avatar, Icon, Modal } from "../UI";
import toast from "react-hot-toast";
function VideoTile({
  track,
  name,
  image,
  local,
  screen,
  mirror,
  hand,
  host,
  speaking,
  quality,
  muted,
  camera,
  pin,
  tileKey,
  pinned,
}) {
  const ref = useRef(null),
    box = useRef(null);
  const [open, set] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!track || !node) return;
    track.attach(node);
    return () => track.detach(node);
  }, [track, camera]);
  async function expand() {
    set(false);
    try {
      if (document.fullscreenElement === box.current) await document.exitFullscreen();
      else await box.current.requestFullscreen();
    } catch {
      toast.error("Fullscreen unavailable.");
    }
  }
  return (
    <div className={"tile " + (speaking && !screen ? "speaking" : "")} ref={box}>
      {track && camera ? (
        <video
          ref={ref}
          muted
          autoPlay
          playsInline
          className={screen ? "presentation" : local && mirror ? "mirror" : ""}
        />
      ) : (
        <div className="stack justify-items-center">
          <Avatar name={name} image={image} />
          <span>{camera ? "Connecting video…" : "Camera Off"}</span>
        </div>
      )}
      <div className="tag row">
        {screen ? <MonitorUp /> : muted ? <MicOff /> : speaking ? <AudioLines /> : <Mic />}
        <span className="cut">
          {name}
          {local ? " (you)" : ""}
          {screen ? " · Screen" : host ? " · Host" : ""}
        </span>
        {["poor", "lost"].includes(quality) && <SignalLow aria-label="Weak connection" />}
      </div>
      {hand && !screen && (
        <span role="img" className="hand" aria-label="Hand raised">
          <Hand size={18} />
        </span>
      )}
      <Icon
        label={"Options for " + name + (screen ? " screen" : "")}
        className="opts"
        onClick={() => set(true)}
      >
        <Ellipsis size={18} />
      </Icon>
      {open && (
        <Modal title={name} onClose={() => set(false)}>
          <button
            onClick={() => {
              set(false);
              pin(pinned ? null : tileKey);
            }}
          >
            {pinned ? "Unpin" : "Pin"}
          </button>
          {document.fullscreenEnabled && (
            <button onClick={expand}>
              {document.fullscreenElement?.classList.contains("tile") ? "Exit fullscreen" : "Fullscreen"}
            </button>
          )}
        </Modal>
      )}
    </div>
  );
}
export default memo(VideoTile);
