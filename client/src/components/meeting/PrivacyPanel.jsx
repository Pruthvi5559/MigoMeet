import { delegates } from "../../lib/participation";
import Limits from "./Limits";
import Switch from "./Switch";

export default function PrivacyPanel({ participation: p, hostName, rtc }) {
  const { policy, consents, flags, listening } = p;
  return (
    <>
      <div className="group">
        <Switch label="I’m on a break" checked={flags.away} onChange={(away) => p.setFlag({ away })}>
          {hostName} sees this, and questions to you pause until you are back.
        </Switch>
      </div>
      <label className="group field">
        AI help in this meeting
        <select value={flags.delegate || ""} onChange={(e) => p.setFlag({ delegate: e.target.value || false })}>
          <option value="">None. I reply myself</option>
          {Object.entries(delegates).map(([key, [, text]]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
        <small>Everyone sees a label next to your name. A representative’s replies are never counted as yours.</small>
      </label>
      <section className="group">
        <h4>What you allow</h4>
        {!policy?.speech && !policy?.camera && <p>{hostName} has not turned on anything that needs your permission.</p>}
        {policy?.speech && (
          <>
            <Switch label={`${hostName} can use speech pick-up`} checked={consents.listening}
              onChange={(granted) => p.consent({ listening: granted })}>
              It only works while everyone agrees. Turning it off stops it for the whole meeting.
            </Switch>
            <Switch label="Include what I say" checked={consents.microphone} disabled={!listening.supported}
              onChange={(granted) => p.consent({ microphone: granted })}>
              {listening.supported
                ? listening.blocked
                  ? "Your browser blocked speech recognition. Check microphone permission."
                  : "Your browser turns your unmuted speech into text. The text is used for up to two minutes, then forgotten."
                : "This browser has no speech recognition."}
            </Switch>
          </>
        )}
        {policy?.camera && (
          <Switch label="Camera check-ins" checked={consents.camera} onChange={(granted) => p.consent({ camera: granted })}>
            If you leave the picture for over 90 seconds, you get a private “still here?”. {hostName} is not told. Pictures stay
            on this device. {consents.camera && !rtc.videoEnabled && "Paused while your camera is off."}
          </Switch>
        )}
      </section>
      <Limits />
    </>
  );
}
