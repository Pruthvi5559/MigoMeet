const problems = {
  NotAllowedError: "Allow access in your browser’s site settings, then retry.",
  SecurityError: "Check this site’s device permissions in your browser.",
  NotFoundError: "No device found. Connect one and retry.",
  NotReadableError: "Device busy. Close other apps using it and retry.",
  AbortError: "The device could not start. Reconnect it and retry.",
  OverconstrainedError: "Saved device unavailable. Select a different device in Devices.",
};

// A rejected microphone request must not discard a working camera, or vice versa.
export function startPreview(media, kind, id, publish) {
  let closed = false;
  let stream;
  function release() {
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    stream = undefined;
  }
  async function start() {
    try {
      stream = await media.getUserMedia({ [kind]: id ? { deviceId: { exact: id } } : true });
      if (closed) {
        release();
        return;
      }
      stream.getTracks()[0].onended = () => {
        release();
        if (!closed) publish({ error: "Device disconnected. Reconnect it or select another device." });
      };
      publish({ stream });
    } catch (error) {
      release();
      if (!closed) publish({
        error: problems[error.name] || "Capture unavailable. Use a secure connection and a supported browser.",
      });
    }
  }
  start();
  return () => {
    closed = true;
    release();
  };
}

// Only start a preview automatically when doing so requires no permission prompt.
export async function alreadyGranted(permissions, mic, camera) {
  const requested = [mic && "microphone", camera && "camera"].filter(Boolean);
  if (!permissions?.query || !requested.length) return false;
  try {
    const results = await Promise.all(requested.map(name => permissions.query({ name })));
    return results.every(result => result.state === "granted");
  } catch {
    return false;
  }
}

export function joinDevices(audio, video) {
  return { audio: !!audio?.active, video: !!video?.active };
}
