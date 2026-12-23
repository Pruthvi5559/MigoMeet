import { useState } from "react";
import { useUser } from "@clerk/react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Video, AudioLines, ChevronDown, ChevronRight, Users } from "lucide-react";
import { useApi, useLoad, useClock } from "../hooks/workspace";
import { Wave, State, Modal } from "../components/UI";
import Usage from "../components/Usage";
import Join from "../components/Join";
import { time, date, duration, copy, errorText } from "../utils";
export default function Dashboard() {
  const { user } = useUser(),
    now = useClock(),
    call = useApi(),
    go = useNavigate();
  const [version, refresh] = useState(0);
  const { data, error, retry } = useLoad("/sessions?recent=1");
  const [open, set] = useState(false),
    [busy, wait] = useState(false),
    [failure, fail] = useState(""),
    [url, show] = useState("");
  const name = user?.firstName || user?.fullName || "there";
  async function create(e) {
    e.preventDefault();
    if (busy) return;
    wait(true);
    fail("");
    const title =
      new FormData(e.currentTarget).get("title")?.trim() ||
      ((user?.fullName || name) + "’s meeting").slice(0, 255);
    const later = e.nativeEvent.submitter?.value === "later";
    try {
      const { meeting } = await call("", { method: "POST", data: { title } });
      const path = "/meeting/" + meeting.meetingId;
      if (later) show(location.origin + path);
      else go(path);
    } catch (err) {
      fail(errorText(err));
    } finally {
      wait(false);
    }
  }
  function close() {
    if (busy) return;
    if (url) {
      retry();
      refresh((v) => v + 1);
      show("");
    }
    set(false);
  }
  return (
    <main className="home wrap">
      <h1>
        Good {now.getHours() < 12 ? "morning" : now.getHours() < 18 ? "afternoon" : "evening"}, {name}
      </h1>
      <p>
        {now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })} · {time(now)}
      </p>
      <section className="actions">
        <article>
          <Wave />
          <h2>Start a meeting</h2>
          <p>Create a room and invite others.</p>
          <button className="new" onClick={() => set(true)}>
            <Video size={20} />
            New meeting <ChevronDown size={16} />
          </button>
        </article>
        <article>
          <h2>Join a meeting</h2>
          <p>Use a meeting code or invitation link.</p>
          <Join />
        </article>
      </section>
      <section className="history">
        <div>
          <div className="row spread heading">
            <h2>Recent meetings</h2>
            <Link className="link row" to="/sessions">
              View all <ArrowRight size={18} />
            </Link>
          </div>
          {!data ? (
            <State error={error} retry={retry} />
          ) : !data.meetings.length ? (
            <div className="panel">
              <h3>No meetings yet</h3>
              <p>Your recent meetings will appear here after you host or join one.</p>
            </div>
          ) : (
            <div className="list">
              {data.meetings.slice(0, 4).map((m) => {
                const live = m.status !== "ended",
                  details = "/sessions?meeting=" + m.meetingId;
                return (
                  <div key={m.id} className="row record">
                    <span className="box">{live ? <AudioLines size={20} /> : <Video size={20} />}</span>
                    <Link to={details} className="grower cut">
                      <strong>{m.title || "Instant meeting"}</strong>
                      <small>
                        {date(m.createdAt)} · {time(m.createdAt)}
                      </small>
                    </Link>
                    <span
                      role="img"
                      className="people row"
                      aria-label={m.participantCount + " participants"}
                    >
                      <Users size={16} />
                      {m.participantCount}
                    </span>
                    {live ? (
                      <>
                        <span className="active row">
                          <u />
                          Active
                        </span>
                        {m.canRejoin !== false && (
                          <Link className="pale btn" to={"/meeting/" + m.meetingId}>
                            Rejoin
                          </Link>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="duration" title="Ended">
                          {duration(m.durationSeconds)}
                        </span>
                        <Link className="desk" to={details}>
                          Details
                        </Link>
                      </>
                    )}
                    <Link to={details} aria-label={"Details for " + m.title}>
                      <ChevronRight size={16} />
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <Usage key={version} upgrade />
      </section>
      {open && (
        <Modal title="New meeting" onClose={close}>
          {url ? (
            <>
              <label>
                Invitation link
                <input readOnly onFocus={(e) => e.target.select()} value={url} />
              </label>
              <button className="blue" onClick={() => copy(url)}>
                Copy link
              </button>
              <Link className="link" to={new URL(url).pathname}>
                Open preview
              </Link>
            </>
          ) : (
            <form className="stack" onSubmit={create}>
              <label>
                Meeting title (optional)
                <input name="title" maxLength={255} placeholder="Team check-in" />
              </label>
              <p>Creating a room counts toward your monthly usage, even if you join later.</p>
              {failure && (
                <p role="alert" className="error">
                  {failure} <Link to="/pricing">View plans</Link>
                </p>
              )}
              <button className="blue" disabled={busy}>
                {busy ? "Creating…" : "Start now"}
              </button>
              <button value="later" disabled={busy}>
                Create a link for later
              </button>
            </form>
          )}
        </Modal>
      )}
    </main>
  );
}
