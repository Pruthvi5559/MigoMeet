import { Link } from "react-router-dom";
export default function EmptySessions() {
  return (
    <div className="panel stack">
      <h2>No meetings yet</h2>
      <p>Meetings you host or join will appear here.</p>
      <Link className="link" to="/dashboard">
        Start a meeting
      </Link>
    </div>
  );
}
