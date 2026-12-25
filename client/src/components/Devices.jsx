import {Entry} from "./meeting/Admission";
import { useState, useEffect, useRef } from "react";
import { Mic, MicOff, Video, VideoOff, Volume2, Eye, SlidersHorizontal, AlertCircle } from "lucide-react";
import toast from "react-hot-toast";
import { Icon, Avatar, Modal } from "./UI";
import { alreadyGranted, startPreview, joinDevices } from "./previewMedia";

const media = globalThis.navigator?.mediaDevices;
const supportsOutput = typeof globalThis.HTMLMediaElement?.prototype.setSinkId === "function";

function useCapture(kind, id, enabled) {
  const [retry, setRetry] = useState(0);
  const [result, update] = useState({});
  const key = JSON.stringify([enabled, id, retry]);
  useEffect(() => {
    if (enabled) return startPreview(media, kind, id, value => update({ key, ...value }));
  }, [key, enabled, kind, id]);
  return {
    ...(enabled && result.key === key && (!result.stream || result.stream.active) ? result : {}),
    retry: () => setRetry(n => n + 1),
  };
}
function Meter({ stream }) {
  const bar = useRef(null);
  useEffect(() => {
    bar.current.style.width = "0%";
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
export function Selectors({ prefs, change, audio, video, mode = "both", meter = true }) {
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
        {kind === "audio" && meter && audio && <Meter stream={audio} />}
        {kind === "speaker" && (
          <button className="plain link" onClick={() => testSound(prefs.speaker)}>
            Test
          </button>
        )}
      </div>
    );
  });
}
export default function Devices(props) {
  return props.join ? <Lobby {...props} /> : <DeviceSettings {...props} />;
}

function DeviceSettings({ prefs, change, name, image, children, mode }) {
  const [mic, setMic] = useState(mode !== "video"),
    [camera, setCamera] = useState(mode !== "audio");
  const audio = useCapture("audio", prefs.audio, mic),
    video = useCapture("video", prefs.video, camera);
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = video.stream || null;
  }, [video.stream]);
  const pending = (mic && !audio.stream && !audio.error) || (camera && !video.stream && !video.error);
  return (
    <div className="stack">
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
      </section>
    </div>
  );
}

function Lobby({ setHeading,access,code,person, prefs, change, name, image, children, join, back }) {
  const wantMic = !prefs.muted;
  const wantCamera = !prefs.cameraOff;
  const [devices, setDevices] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const mic = !!devices?.audio;
  const camera = !!devices?.video;
  const audio = useCapture("audio", prefs.audio, mic);
  const video = useCapture("video", prefs.video, camera);
  const ref = useRef(null);
  const prompt = !devices && (wantMic || wantCamera);
  const pending = (mic && !audio.stream && !audio.error) || (camera && !video.stream && !video.error);
  const failed = [["Microphone", audio], ["Camera", video]].filter(([, device]) => device.error);
  const ready = joinDevices(audio.stream, video.stream);
  const requested = wantMic && wantCamera ? "camera and microphone" : wantMic ? "microphone" : "camera";

  useEffect(() => {
    if (!prompt) return;
    let cancelled = false;
    alreadyGranted(navigator.permissions, wantMic, wantCamera).then(granted => {
      if (granted && !cancelled) setDevices(current => current ?? { audio: wantMic, video: wantCamera });
    });
    return () => { cancelled = true; };
  }, [prompt, wantMic, wantCamera]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.srcObject = video.stream;
    return () => { node.srcObject = null; };
  }, [video.stream]);

  function toggle(kind, label, device, On, Off) {
    const enabled = devices?.[kind];
    const live = ready[kind];
    const action = device.error ? "Retry " + label : enabled ? "Turn " + label + " off" : "Turn " + label + " on";
    return (
      <Icon
        label={action}
        aria-pressed={live}
        className={"circle " + (live ? "deviceLive" : "deviceOff")}
        onClick={() => {
          if (device.error) device.retry();
          else setDevices(current => ({ ...current, [kind]: !current?.[kind] }));
        }}
      >
        {live ? <On size={20} /> : <Off size={20} />}
      </Icon>
    );
  }

  return (
    <div className="lobby">
      <section className="previewGroup" aria-label="Device preview">
        <div className="cam">
          {prompt ? (
            <div className="accessPrompt">
              <div className="row" aria-hidden="true">
                {wantCamera && <Video size={24} />}
                {wantMic && <Mic size={24} />}
              </div>
              <h2>Allow {requested}</h2>
              <p>Check your devices before joining, or join with them off.</p>
              <button className="blue" onClick={() => setDevices({ audio: wantMic, video: wantCamera })}>
                Allow access
              </button>
            </div>
          ) : video.stream ? (
            <>
              <video ref={ref} autoPlay muted playsInline className={prefs.mirror === false ? "" : "mirror"} />
              <span className="private row"><Eye size={15} /> Only you can see this</span>
            </>
          ) : (
            <div className="previewPlaceholder">
              <Avatar name={name} image={image} />
              <span>{video.error ? "Camera unavailable" : camera ? "Waiting for camera access" : "Camera off"}</span>
            </div>
          )}
        </div>
        <div className="deviceTools row" role="group" aria-label="Preview controls">
          {toggle("audio", "microphone", audio, Mic, MicOff)}
          <Meter stream={audio.stream} />
          {toggle("video", "camera", video, Video, VideoOff)}
          <button className="devicePicker" title="Choose camera, microphone and speaker" aria-haspopup="dialog" onClick={() => setShowSettings(true)}>
            <SlidersHorizontal size={17} /> Devices
          </button>
        </div>
      </section>
      <section className="joinPanel" aria-label="Meeting details">
        {children}
        <div className="joinActions">
          {access?<Entry {...{setHeading,access,code,person,ready,join}}/>:<button className="join blue" aria-describedby="join-status" onClick={() => join(joinDevices(audio.stream, video.stream))}>Join meeting</button>}
          <div id="join-status" className="deviceStatus" role="status">
            {failed.length ? (
              <button className="plain" aria-haspopup="dialog" onClick={() => setShowSettings(true)}>
                <AlertCircle size={16} />
                {failed.length === 2 ? "Both devices" : failed[0][0]} unavailable · Fix
              </button>
            ) : pending ? "Waiting for access. Join with ready devices." :
              ready.audio && ready.video ? "Camera and microphone on" :
              ready.audio ? "Camera off · Microphone on" :
              ready.video ? "Camera on · Microphone off" : "Camera and microphone off"}
          </div>
          {back}
        </div>
      </section>
      {showSettings && (
        <Modal title="Device settings" onClose={() => setShowSettings(false)}>
          <Selectors {...{ prefs, change }} audio={audio.stream} video={video.stream} meter={false} />
          {failed.map(([title, device]) => (
            <div key={title} role="alert">
              <strong>{title}</strong>
              <p>{device.error}</p>
              <button className="plain link" onClick={device.retry}>Retry {title.toLowerCase()}</button>
            </div>
          ))}
          {pending && <p role="status">Waiting for device access.</p>}
          <button className="blue" onClick={() => setShowSettings(false)}>Done</button>
        </Modal>
      )}
    </div>
  );
}
