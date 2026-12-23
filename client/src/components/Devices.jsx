import { useState, useEffect, useRef } from "react";
import { Mic, MicOff, Video, VideoOff, Volume2, Eye } from "lucide-react";
import toast from "react-hot-toast";
import { Icon, Avatar } from "./UI";

const media = navigator.mediaDevices;
const supportsOutput = typeof HTMLMediaElement.prototype.setSinkId === "function";
const problems = {
  NotAllowedError: "Permission denied. Allow access in your browser settings, then retry.",
  NotFoundError: "No device found. Connect a device and retry.",
  NotReadableError: "Device busy. Close other apps using it and retry.",
  OverconstrainedError: "Selected device unavailable. Choose another device.",
};

function useCapture(kind, id, enabled) {
  const [retry, set] = useState(0),
    [result, update] = useState({});
  const key = JSON.stringify([enabled, id, retry]);
  useEffect(() => {
    if (!enabled) return;
    let closed = false,
      stream;
    function stop() {
      stream?.getTracks().forEach((t) => t.stop());
    }
    async function start() {
      try {
        if (!media?.getUserMedia) throw new Error();
        stream = await media.getUserMedia({ [kind]: id ? { deviceId: { exact: id } } : true });
        if (closed) {
          stop();
          return;
        }
        const track = stream.getTracks()[0];
        track.onended = () => {
          if (!closed) update({ key, error: "Device disconnected. Reconnect or choose another device." });
        };
        update({ key, stream });
      } catch (e) {
        if (!closed)
          update({
            key,
            error: problems[e.name] || "Capture unavailable. Use HTTPS and a supported browser.",
          });
      }
    }
    start();
    return () => {
      closed = true;
      stop();
    };
  }, [key, enabled, kind, id]);
  return {
    ...(result.key === key && (!result.stream || result.stream.active) ? result : {}),
    retry: () => set((n) => n + 1),
  };
}
function Meter({ stream }) {
  const bar = useRef(null);
  useEffect(() => {
    if (!stream || !window.AudioContext) return;
    const context = new AudioContext(),
      analyzer = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyzer);
    const samples = new Uint8Array(256);
    const resume = () => context.resume().catch(() => {});
    document.addEventListener("pointerdown", resume);
    const timer = setInterval(() => {
      analyzer.getByteTimeDomainData(samples);
      const peak = samples.reduce((p, v) => Math.max(p, Math.abs(v - 128)), 0);
      bar.current.style.width = Math.min(100, peak * 3) + "%";
    }, 100);
    return () => {
      clearInterval(timer);
      document.removeEventListener("pointerdown", resume);
      context.close();
    };
  }, [stream]);
  return (
    <div title="Microphone activity" className="meter">
      <div ref={bar} className="level" />
    </div>
  );
}
async function testSound(id) {
  let ctx;
  try {
    ctx = new AudioContext();
    const oscillator = ctx.createOscillator(),
      gain = ctx.createGain();
    gain.gain.value = 0.09;
    oscillator.connect(gain);
    let speaker;
    if (id && supportsOutput) {
      speaker = new Audio();
      const dest = ctx.createMediaStreamDestination();
      gain.connect(dest);
      speaker.srcObject = dest.stream;
      await speaker.setSinkId(id);
      await speaker.play();
    } else gain.connect(ctx.destination);
    await ctx.resume();
    oscillator.onended = () => {
      speaker?.pause();
      ctx.close();
    };
    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.55);
  } catch {
    ctx?.close();
    toast.error("Could not test speaker. Check the selected output.");
  }
}
export function Selectors({ prefs, change, audio, video, mode = "both" }) {
  const [list, set] = useState([]);
  useEffect(() => {
    let closed = false;
    async function refresh() {
      try {
        const items = await media?.enumerateDevices();
        if (!closed) set(items || []);
      } catch {
        if (!closed) toast.error("Device list unavailable.");
      }
    }
    refresh();
    media?.addEventListener("devicechange", refresh);
    return () => {
      closed = true;
      media?.removeEventListener("devicechange", refresh);
    };
  }, [audio, video]);
  return [
    ["video", "Camera", Video, "videoinput"],
    ["audio", "Microphone", Mic, "audioinput"],
    ["speaker", "Speaker", Volume2, "audiooutput"],
  ].map(([kind, name, Symbol, type]) => {
    if (kind === "speaker" && (!supportsOutput || mode === "video")) return null;
    if ((mode === "audio" && kind === "video") || (mode === "video" && kind === "audio")) return null;
    const devices = list.filter((item) => item.kind === type && item.deviceId);
    return (
      <div key={kind} className="select row">
        <Symbol size={19} />
        <select
          aria-label={name}
          value={prefs[kind] || ""}
          onChange={(e) => change({ [kind]: e.target.value })}
        >
          <option value="">Default {name.toLowerCase()}</option>
          {prefs[kind] && !devices.some((d) => d.deviceId === prefs[kind]) && (
            <option value={prefs[kind]}>Saved {name.toLowerCase()}</option>
          )}
          {devices.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || name + " " + (i + 1)}
            </option>
          ))}
        </select>
        {kind === "audio" && audio && <Meter stream={audio} />}
        {kind === "speaker" && (
          <button className="plain link" onClick={() => testSound(prefs.speaker)}>
            Test
          </button>
        )}
      </div>
    );
  });
}
export default function Devices({ prefs, change, name, image, children, join, mode = "both" }) {
  const [mic, setMic] = useState(mode !== "video" && (!prefs.muted || !join)),
    [camera, setCamera] = useState(mode !== "audio" && (!prefs.cameraOff || !join));
  const audio = useCapture("audio", prefs.audio, mic),
    video = useCapture("video", prefs.video, camera);
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = video.stream || null;
  }, [video.stream]);
  const pending = (mic && !audio.stream && !audio.error) || (camera && !video.stream && !video.error);
  return (
    <div className={join ? "lobby" : "stack"}>
      <div className="cam">
        {video.stream ? (
          <video ref={ref} autoPlay muted playsInline className={prefs.mirror === false ? "" : "mirror"} />
        ) : (
          <Avatar name={name} image={image} />
        )}
        <span className="private row">
          <Eye size={16} />
          Only you can see this
        </span>
        <div className="switches row">
          {mode !== "video" && (
            <Icon
              label={mic ? "Turn microphone off" : "Turn microphone on"}
              className={"circle " + (!mic || audio.error ? "red" : "")}
              onClick={() => setMic(!mic)}
            >
              {mic && !audio.error ? <Mic /> : <MicOff />}
            </Icon>
          )}
          {mode !== "audio" && (
            <Icon
              label={camera ? "Turn camera off" : "Turn camera on"}
              className={"circle " + (!camera || video.error ? "red" : "")}
              onClick={() => setCamera(!camera)}
            >
              {camera && !video.error ? <Video /> : <VideoOff />}
            </Icon>
          )}
        </div>
      </div>
      <section>
        {children}
        <Selectors {...{ prefs, change, mode }} audio={audio.stream} video={video.stream} />
        {[
          ["Microphone", audio],
          ["Camera", video],
        ].map(
          ([title, device]) =>
            device.error && (
              <div role="alert" key={title}>
                <p className="error">
                  {title} — {device.error}
                </p>
                <button className="plain link" onClick={device.retry}>
                  Retry {title.toLowerCase()}
                </button>
              </div>
            ),
        )}
        {pending && (
          <p role="status">Waiting for device access. Turn devices off to continue without them.</p>
        )}
        {join && (
          <>
            <button
              className="join blue"
              disabled={pending}
              onClick={() => join({ audio: !!audio.stream, video: !!video.stream })}
            >
              Join meeting
            </button>
            <small>No one can see or hear you until you join.</small>
          </>
        )}
      </section>
    </div>
  );
}
