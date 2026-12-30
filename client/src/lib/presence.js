// Turns single camera observations into slow, cautious changes. It only ever
// knows whether someone is in the picture, never what they are doing.
export const presenceTimes = { short: 30_000, long: 90_000, gap: 10_000 };

export function presenceTracker(times = presenceTimes) {
  let status = null,
    since = null,
    last = null;
  // `seen` is "person", "no_person", "camera_off" or "detector_unavailable".
  // Returns a change worth sending, or null.
  return function see(seen, now) {
    // After a pause, for example a sleeping laptop, time away is unknown.
    if (last !== null && now - last > times.gap) since = null;
    last = now;
    let next;
    if (seen === "no_person") {
      since ??= now;
      const gone = now - since;
      if (gone < times.short) return null;
      next = gone < times.long ? "away_short" : "away_long";
    } else {
      since = null;
      next = seen === "person" ? "seen" : "unknown";
    }
    if (next === status) return null;
    status = next;
    return { status, reason: seen === "person" ? "person_seen" : seen };
  };
}
