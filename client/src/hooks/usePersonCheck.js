import { useEffect } from "react";
import { presenceTracker } from "../lib/presence";

const every = 2000;

// Optional camera check-ins. Uses the camera picture that is already on and
// never turns a camera on. Only a change such as "away for a while" is sent.
export function usePersonCheck(enabled, track, send) {
  const media = track?.mediaStreamTrack;
  useEffect(() => {
    if (!enabled) return;
    const see = presenceTracker();
    const report = (seen) => {
      const change = see(seen, Date.now());
      if (change) send(change);
    };
    if (!media) return void report("camera_off");
    const worker = new Worker(new URL("../workers/presence.worker.js", import.meta.url), { type: "module" });
    const video = document.createElement("video");
    video.muted = video.playsInline = true;
    video.srcObject = new MediaStream([media]);
    video.play().catch(() => {});
    let busy = true;
    worker.onmessage = ({ data }) => {
      busy = data === "detector_unavailable";
      if (data !== "ready") report(data);
      if (busy) worker.terminate();
    };
    worker.onerror = () => worker.onmessage({ data: "detector_unavailable" });
    const timer = setInterval(async () => {
      if (busy || video.readyState < 2) return;
      busy = true;
      try {
        const picture = await createImageBitmap(video, { resizeWidth: 320 });
        worker.postMessage(picture, [picture]);
      } catch {
        busy = false;
      }
    }, every);
    return () => {
      clearInterval(timer);
      worker.terminate();
      video.srcObject = null;
    };
  }, [enabled, media, send]);
}
