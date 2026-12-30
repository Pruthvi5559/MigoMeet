import toast from "react-hot-toast";
export function meetingCode(raw, origin = location.origin) {
  let value = raw.trim();
  if (/^https?:\/\//i.test(value)) {
    try {
      const u = new URL(value);
      if (u.origin !== origin || u.username || u.password || !/^\/meeting\/[a-z-]+\/?$/i.test(u.pathname))
        return "";
      value = u.pathname.split("/")[2];
    } catch {
      return "";
    }
  }
  return /^[a-z]{3}(-[a-z]{3}){2}$/i.test(value) ? value.toLowerCase() : "";
}
export async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  } catch {
    toast.error("Copy failed. Select the text to copy it manually.");
  }
}
// A steady colour for each person, so they are easy to find without a camera.
const tones = ["#3565c9", "#1f7f78", "#a8562f", "#a63f58", "#5b7a34", "#3f7696", "#8a6a1f"];
export const tone = (name = "") => tones[[...name].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 9973, 7) % tones.length];
export const time = (value) =>
  new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const date = (value) =>
  new Date(value).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
export function duration(sec) {
  if (sec == null) return "Active";
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map((n) => String(n).padStart(2, "0"))
    .slice(sec < 3600 ? 1 : 0)
    .join(":");
}
export function read(key, fallback) {
  try {
    return localStorage.getItem("migo." + key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function save(key, value) {
  try {
    localStorage.setItem("migo." + key, value);
  } catch {
    toast.error("Preferences cannot be saved on this device.", { id: "storage" });
  }
}
export function errorText(e) {
  return (
    {
      401: "Session expired. Sign in again.",
      403: "Access denied or monthly meeting limit reached.",
      404: "Meeting not found or unavailable.",
      400: "Check the meeting code. The meeting may have ended.",
    }[e.response?.status] || "Could not reach MigoMeet. Check your connection and try again."
  );
}
