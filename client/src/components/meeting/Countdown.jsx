import { useClock } from "../../hooks/workspace";
import { timeLeft } from "../../lib/participation";
import { time } from "../../utils";

// The server's deadline, counted down on this device. Both people see the same one.
export default function Countdown({ request: r, offset = 0 }) {
  const now = useClock(1000);
  const { seconds, text } = timeLeft(r.deadline, now.getTime() + offset);
  const whole = r.seconds * (1 + (r.extensions || 0));
  return (
    <div className="countdown">
      <span>
        Reply by <time dateTime={r.deadline}>{time(r.deadline)}</time>
        {r.extensions > 0 && ", more time added"}
      </span>
      <b aria-hidden="true">{text}</b>
      <i aria-hidden="true" style={{ "--left": Math.min(1, seconds / whole) }} />
    </div>
  );
}
