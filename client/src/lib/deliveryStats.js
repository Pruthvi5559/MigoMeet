// How much of someone's audio decoded cleanly on this device. It shows that
// audio arrived, not that a speaker was on or that anyone heard it.
export function readSample(report) {
  for (const stat of report?.values() || []) {
    if (stat.type !== "inbound-rtp" || stat.kind !== "audio") continue;
    const { totalSamplesReceived: total, concealedSamples: concealed, silentConcealedSamples: silent } = stat;
    return [total, concealed, silent].every(Number.isFinite) ? { total, concealed, silent } : null;
  }
  return null;
}

// Concealment during natural silence is not loss, so it is taken back out.
// Null means unknown, which can never count against anyone.
export function audioQuality(from, to) {
  if (!from || !to) return null;
  const total = to.total - from.total;
  if (!(total > 0)) return null;
  const lost = to.concealed - from.concealed - (to.silent - from.silent);
  return Math.round(Math.min(1, Math.max(0, 1 - lost / total)) * 1000) / 1000;
}

// The samples just before and just after a moment in time. Null when they do
// not reach that far, so an interval that was not measured stays unknown.
export function samplesAround(samples, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
  return [samples.findLast((s) => s.at <= from), samples.find((s) => s.at >= to)];
}

// A spoken question is heard before the host sends it, so keep recent samples.
export function audioMonitor(getTrack, { every = 2000, keep = 100 } = {}) {
  let samples = [], current;
  async function sample() {
    const track = getTrack();
    if (track !== current) {
      samples = [];
      current = track;
    }
    if (!track?.getRTCStatsReport) return;
    const next = readSample(await track.getRTCStatsReport().catch(() => null));
    if (next && track === current) samples = [...samples, { ...next, at: Date.now() }].slice(-keep);
  }
  const timer = setInterval(sample, every);
  return {
    async quality(from, to) {
      await sample();
      return audioQuality(...samplesAround(samples, from, to));
    },
    stop: () => clearInterval(timer),
  };
}
