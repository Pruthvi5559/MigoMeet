import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Mic,
  Video,
  MonitorUp,
  MessageSquare,
  Ellipsis,
  PhoneOff,
  Signal,
  MicOff,
  AudioLines,
  ArrowDown,
  ArrowUpRight,
  ArrowRight,
  History,
  MessagesSquare,
  Check,
} from "lucide-react";
import Navbar from "../components/Navbar";
import Join from "../components/Join";
import { Modal, FAQ, Logo } from "../components/UI";
function Preview() {
  return (
    <div className="demo" role="img" aria-label="Four-person meeting preview with speaker highlighting">
      <div className="mini" aria-hidden="true">
        <div className="minihead row">
          <Video size={19} /> Design check-in
          <span className="grower" />
          <Signal size={16} />
          12:48
        </div>
        <div className="tiles">
          {["Maya (you)", "Marcus · Host", "Hana", "Oliver"].map((name, i) => (
            <div className={"tile " + (i === 1 ? "speaking" : "")} key={name}>
              <div className={"photo p" + i} />
              <div className="tag row">
                {i === 0 ? <Mic /> : i === 1 ? <AudioLines /> : <MicOff />}
                {name}
              </div>
            </div>
          ))}
        </div>
        <div className="row minibar">
          {[Mic, Video, MonitorUp, MessageSquare, Ellipsis, PhoneOff].map((Symbol, i) => (
            <span key={i} className={i === 5 ? "circle red" : "circle"}>
              <Symbol />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
export default function Landing() {
  const [open, set] = useState(false);
  const start = (
    <Link className="btn blue" to="/register">
      Get started <ArrowRight size={18} />
    </Link>
  );
  return (
    <div className="landing">
      <div className="skyHero">
        <Navbar marketing />
        <main className="hero wrap">
          <section>
            <h1>
              One link.
              <br />
              <em>See you there.</em>
            </h1>
            <p>
              Start a video call, share your screen and catch up with your team, right in your browser.
            </p>
            <div className="row ctas">
              {start}
              <button onClick={() => set(true)}>
                Join a meeting <ArrowUpRight size={19} />
              </button>
            </div>
          </section>
          <Preview />
        </main>
        <a className="heroMore row" href="#how"><ArrowDown size={18} /> How it works</a>
      </div>
      <section id="features" className="benefits wrap">
        <div>
          <MonitorUp size={26} />
          <h3>Share your screen</h3>
          <p>Walk through a design or demo with a focused presentation view.</p>
        </div>
        <div>
          <MessagesSquare size={26} />
          <h3>Talk it through</h3>
          <p>Send links, react to messages, or raise your hand without interrupting.</p>
        </div>
        <div>
          <History size={26} />
          <h3>Pick up where you left off</h3>
          <p>Find past conversations and see who joined in your session history.</p>
        </div>
      </section>
      <div id="how" className="guide">
        <div className="wrap">
          <h2>From link to live call</h2>
          <div className="steps">
            <article>
              <b>01</b>
              <h3>Start or join</h3>
              <p>Sign in to create a meeting or open an invitation link.</p>
            </article>
            <article>
              <b>02</b>
              <h3>Check your setup</h3>
              <p>Preview your camera and test your audio before joining.</p>
            </article>
            <article>
              <b>03</b>
              <h3>Meet your team</h3>
              <p>Share a screen, ask questions, and revisit the chat in Sessions.</p>
            </article>
          </div>
        </div>
      </div>
      <div id="plans" className="plans wrap">
        <h2>Choose your plan</h2>
        <section>
          <article>
            <h3>Free</h3>
            <div className="row ">
              <Check size={18} />
              30 meetings per month
            </div>
            <div className="row ">
              <Check size={18} />
              Up to 10 people per meeting
            </div>
            <Link to="/register" className="btn">
              Get started
              <ArrowRight size={18} />
            </Link>
          </article>
          <article>
            <h3>Premium</h3>
            <div className="row ">
              <Check size={18} />
              Unlimited monthly meetings
            </div>
            <div className="row ">
              <Check size={18} />
              Up to 100 people per meeting
            </div>
            <Link to="/pricing" className="btn blue">
              See pricing
              <ArrowRight size={18} />
            </Link>
          </article>
        </section>
      </div>
      <FAQ
        items={[
          [
            "Do I need to download an app?",
            "Open your meeting link in a supported browser and sign in to MigoMeet. No desktop app is required.",
          ],
          [
            "Can I join with my camera off?",
            "Yes. Turn off your camera on the preview screen before joining.",
          ],
          [
            "How do I invite someone?",
            "Copy the link in the meeting and send it to your team. Everyone signs in to join.",
          ],
          ["Where can I find messages after a call?", "Open Sessions, choose a meeting and select Chat."],
        ]}
      />
      <div className="ctafoot">
        <div className="wrap row spread">
          <h2>Ready to meet?</h2>
          <Link className="btn" to="/register">
            Get started <ArrowRight />
          </Link>
        </div>
      </div>
      <footer className="row wrap bottom spread">
        <Logo />© 2026 MigoMeet
      </footer>
      {open && (
        <Modal title="Join a meeting" onClose={() => set(false)}>
          <Join />
        </Modal>
      )}
    </div>
  );
}
