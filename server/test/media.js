export const RoomEvent = new Proxy({}, { get: (_, key) => key });
export const Track = { Source: { Camera: "camera", Microphone: "mic", ScreenShare: "screen" } };
window.stopped = [];
// A local illustration stands in for pixels on fixture camera tracks only.
function poster(video, index) {
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width / 2;
    canvas.height = img.height / 2;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, -(index % 2) * canvas.width, -Math.floor(index / 2) * canvas.height);
    video.poster = canvas.toDataURL("image/jpeg");
  };
  img.src = "/team.jpg";
}
const guests = ["Marcus", "Hana", "Oliver"];
export class Room {
  remoteParticipants = {
    get(identity) {
      const index = guests.indexOf(identity.split(":")[0]);
      if (index < 0) return;
      return {
        isSpeaking: index === 0,
        getTrackPublication(source) {
          if (source === "screen") return;
          return {
            track: {
              attach(el) {
                if (source === "camera") poster(el, index + 1);
              },
              detach(el) {
                el.removeAttribute("poster");
              },
            },
          };
        },
      };
    },
  };
  listeners = {};
  on(name, listener) {
    this.listeners[name] = listener;
  }
  removeAllListeners() {
    this.listeners = {};
  }
  async connect() {
    window.currentRoom = this;
  }
  async disconnect() {
    window.disconnected = true;
  }
  localParticipant = {
    connectionQuality: "excellent",
    permissions: { canPublish: true },
    trackPublications: new Map(),
    getTrackPublication(source) {
      return this.trackPublications.get(source);
    },
    async setMicrophoneEnabled(value) {
      this.isMicrophoneEnabled = value;
      this.publish("mic", value);
    },
    async setCameraEnabled(value) {
      if (value && sessionStorage.denyCamera) throw new Error("Denied");
      this.isCameraEnabled = value;
      this.publish("camera", value);
    },
    async setScreenShareEnabled(value) {
      this.publish("screen", value);
    },
    publish(source, value) {
      if (!value) {
        this.trackPublications.delete(source);
        return;
      }
      this.trackPublications.set(source, {
        track: {
          attach(element) {
            element.dataset.source = source;
            if (source === "camera") poster(element, 0);
          },
          detach(element) {
            delete element.dataset.source;
          },
          stop() {
            window.stopped.push(source);
          },
        },
      });
    },
  };
}
export const video = {};
export const createRoom = () => new Room();
