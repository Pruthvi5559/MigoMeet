import { useState } from "react";
import { modes } from "../../lib/participation";
import Limits from "./Limits";
import Switch from "./Switch";

const asking = {
  off: "Only when I ask",
  suggest: "Suggest questions to me",
  send: "Send clear ones for me",
};

export default function SettingsPanel({ participation: p }) {
  const { policy, listening: l } = p;
  const [busy, wait] = useState(false);
  if (!policy) return <p>Loading settings…</p>;
  async function change(patch) {
    wait(true);
    await p.change(patch);
    wait(false);
  }
  const speech = !policy.speech
    ? "Notices questions, decisions and tasks said out loud. Everyone must agree first."
    : l.agreed < l.total
      ? `${l.agreed} of ${l.total} people have agreed. It starts when everyone does.`
      : l.blocked
        ? "Your browser blocked speech recognition. Check microphone permission."
        : l.running
          ? "Listening to your microphone. Ask someone by name to try it."
          : l.supported
            ? "Paused while you are muted or alone."
            : "This browser has no speech recognition. Questions you type in chat are still picked up.";
  return (
    <fieldset className="meetingSettings" disabled={busy}>
      <label className="group field">
        Type of meeting
        <select value={policy.mode} onChange={(e) => change({ mode: e.target.value })}>
          {Object.entries(modes).map(([key, [name]]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        <small>{policy.asking === "off" ? "Used when questions are suggested or sent for you." : modes[policy.mode][1]}</small>
      </label>
      <div className="group field">
        <span id="asking">Questions during the meeting</span>
        <div className="choices" role="radiogroup" aria-labelledby="asking">
          {Object.entries(asking).map(([key, name]) => (
            <label key={key}>
              <input type="radio" name="asking" checked={policy.asking === key} onChange={() => change({ asking: key })} />
              {name}
            </label>
          ))}
        </div>
        <small>
          They follow decisions, topics, tasks and roles. Nobody is asked while on a break, presenting or cut off.
        </small>
        {policy.asking !== "off" && (
          <label className="inline">
            Leave at least
            <select value={policy.gapMinutes} onChange={(e) => change({ gapMinutes: Number(e.target.value) })}>
              {[...new Set([5, 10, 15, 30, 60, policy.gapMinutes])].sort((a, b) => a - b).map((n) => (
                <option key={n} value={n}>
                  {n} minutes
                </option>
              ))}
            </select>
            between questions to one person
          </label>
        )}
      </div>
      <section className="group">
        <h4>Optional help</h4>
        <Switch label="Speech pick-up" checked={policy.speech}
          onChange={(on) => { l.retry(); change({ speech: on }); }}>
          {speech}
        </Switch>
        <Switch label="AI suggestions" checked={policy.ai} disabled={!policy.aiReady} onChange={(ai) => change({ ai })}>
          {policy.aiReady
            ? "Sends agreed speech and first names to the AI service, which only suggests things to you. Everyone is asked again."
            : "No AI service is connected. Everything else works without it."}
        </Switch>
        <Switch label="Camera check-ins" checked={policy.camera} onChange={(camera) => change({ camera })}>
          People who agree get a private “still here?” when they leave the picture for a while. You are never told.
        </Switch>
        <Switch label="Device check" checked={policy.device} onChange={(device) => change({ device })}>
          After three missed questions you can offer an optional device unlock. Declining it changes nothing.
        </Switch>
      </section>
      <label className="group field">
        Delete questions after
        <select value={policy.retentionDays} onChange={(e) => change({ retentionDays: Number(e.target.value) })}>
          {[...new Set([1, 7, 14, 30, policy.retentionDays])].sort((a, b) => a - b).map((n) => (
            <option key={n} value={n}>
              {n === 1 ? "1 day" : n + " days"}
            </option>
          ))}
        </select>
      </label>
      <Limits />
    </fieldset>
  );
}
