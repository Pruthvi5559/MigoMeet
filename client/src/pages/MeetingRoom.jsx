import {ReactionLayer} from "../components/meeting/Reactions";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import { useUser, useAuth } from "@clerk/react";
import { ArrowLeft, Copy, Info, Signal, Users, Link2, MonitorUp } from "lucide-react";
import toast from "react-hot-toast";
import { useLoad, useClock, usePreferences } from "../hooks/workspace";
import { useChat } from "../hooks/useChat";
import { useWebRTC } from "../hooks/useWebRTC";
import { clearResume, readResume } from "../lib/meetingResume";
import Navbar from "../components/Navbar";
import Devices from "../components/Devices";
import { Icon, Modal, Avatar, State } from "../components/UI";
import ControlBar from "../components/ControlBar";
import LayoutMenu from "../components/meeting/LayoutMenu";
import { defaults } from "../components/meeting/layout";
import VideoGrid from "../components/meeting/VideoGrid";
import ParticipantList from "../components/meeting/ParticipantList";
import ChatPanel from "../components/meeting/ChatPanel";
import Loader from "../components/Loader";
import { duration, copy, meetingCode } from "../utils";
import "./room.css";
import "./lobby.css";
import {useAdmission} from "../hooks/useAdmission";
import { useAutoHide, useMedia } from "../hooks/useAutoHide";
import {AccessDialog,RequestAlert} from "../components/meeting/Admission";
import {useParticipation} from "../hooks/useParticipation";
import QuestionsPanel from "../components/meeting/QuestionsPanel";
import ParticipationNotices from "../components/meeting/ParticipationNotices";
import HostReviewDialog from "../components/meeting/HostReviewDialog";
function Timer({ start }) {
  const now = useClock(1000);
  return (
    <span title="Time since creation">
      {duration(Math.max(0, Math.floor((now - new Date(start)) / 1000)))}
    </span>
  );
}
export default function MeetingRoom() {
  const { meetingId } = useParams(),
    { user } = useUser();
  const code = meetingCode(meetingId);
  const { data, error, status, retry } = useLoad(code ? "/" + code : null);
  const [prefs, change] = usePreferences();
  const [initial, join] = useState(null),
    [outcome, finish] = useState("");
  const person = useMemo(
    () => ({ id: user?.id, name: user?.fullName || user?.firstName || "You", image: user?.imageUrl }),
    [user],
  );
  const meeting = data?.meeting;
  const back = (
    <Link className="row back" to="/dashboard">
      <ArrowLeft size={18} />
      Back to dashboard
    </Link>
  );
  if (!code || error || (meeting?.blocked&&!meeting.full))
    return (
      <main className="center">
        <div className="stack">
          <h1>Unable to join</h1>
          <State
            error={
              !code
                ? "Invalid meeting code."
                : meeting?.blocked || (status === 400 ? "This meeting has ended." : error)
            }
            retry={code ? retry : null}
          >
            {back}
          </State>
        </div>
      </main>
    );
  if (!meeting || !person.id) return <Loader text="Checking meeting…" />;
  if (outcome)
    return (
      <main className="center">
        <section className="panel stack">
          <h1>{outcome}</h1>
          <h2>{meeting.title}</h2>
          <Summary meeting={meeting} />
          {(outcome === "You left the meeting" || outcome === "Media connection failed."||outcome.includes("admission")) && (
            <a className="btn blue" href={"/meeting/" + code}>
              Check availability and rejoin
            </a>
          )}
          {outcome.includes("expired") && <Link to="/login">Sign in again</Link>}
          {back}
          <Link className="link" to={"/sessions?meeting=" + code}>
            View meeting history
          </Link>
        </section>
      </main>
    );
  if (initial) return <Call {...{ meeting, initial, prefs, change, finish }} user={person} />;
  return (
    <Prejoin host={meeting.host.id === person.id} access={meeting.access} {...{ prefs, change, join, person, code, back }} title={meeting.title}>
      <Navbar simple />
    </Prejoin>
  );
}

export function Prejoin({ prefs, change, join, person, code, back, host, access, title, children }) {
  const [heading,setHeading]=useState("");
  const [attempt] = useState(() =>
    (host || !access.locked) && access.rejoin !== false && readResume(code, person.id)
  );
  useEffect(() => {
    // Keep the key until admission rotates it or the attempt definitively ends.
    if (attempt) join({ attempt, resuming: true, audio: false, video: false });
    else clearResume(code, person.id);
  }, [attempt, code, person.id, join]);
  if (attempt) return <Loader text="Reconnecting to meeting…" />;
  return (
    <div className="prejoin screen">
      {children}
      <main className="lobbyStage">
        <Devices access={host ? null : access} {...{ prefs, change, join, back, code, person,setHeading }} name={person.name} image={person.image}>
          <h1>{heading||"Ready to join?"}</h1>
          <div className="meetingSummary">
            <h2 title={title}>{title}</h2>
            <div className="row meetingCode">
              <code>{code}</code>
              {access?.invite!==false&&<Icon label="Copy meeting link" onClick={() => copy(location.origin + "/meeting/" + code)}>
                <Copy size={17} />
              </Icon>}
            </div>
          </div>
          <div className="identity row">
            <Avatar {...person} />
            <div>
              <span>Joining as</span>
              <strong className="cut" title={person.name}>{person.name}</strong>
            </div>
          </div>
        </Devices>
      </main>
    </div>
  );
}
function Call({ meeting, initial, prefs, change, user, finish }) {
  const { getToken } = useAuth(),
    id = meeting.meetingId,
    host = meeting.host.id === user.id;
  const [menu, setMenu] = useState(""),
    [resetId, setResetId] = useState(0),
    [compact, setCompact] = useState(false),
    [pinned, pin] = useState(null),
    [people, setPeople] = useState(false),
    [asking, setAsking] = useState(false),
    [draft, setDraft] = useState(null),
    [reviewing, setReviewing] = useState(null);
  const timer = useRef(null),
    root = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const done = useCallback((message) => finish(message || "Meeting unavailable"), [finish]);
  const r = useWebRTC(id, user, done, initial, getToken, prefs);
  const gate=useAdmission(meeting,host,r.admitted,prefs);
 const invite=host||gate.policy?.invite!==false;
 const chat = useChat(id, user, prefs.chat);
  const participation = useParticipation(id, { host, user, rtc: r });
  const guests = [...new Map(r.remoteUsers.filter((p) => !p.isHost).map((p) => [p.userId, p])).values()];
  function togglePeople() {
    if (chat.isChatOpen) chat.toggleChat();
    setAsking(false);
    setPeople(!people);
  }
  function toggleChat() {
    setPeople(false);
    setAsking(false);
    chat.toggleChat();
  }
  function toggleQuestions(next = !asking) {
    if (chat.isChatOpen) chat.toggleChat();
    setPeople(false);
    setAsking(next);
  }
  function ask(question) {
    setDraft({ key: crypto.randomUUID(), ...question });
    toggleQuestions(true);
  }
  const link = location.origin + "/meeting/" + id;
  const options = { ...defaults, ...prefs };
  function update(patch) {
    if ((patch.layout && patch.layout !== "Focus only") || (patch.hideSelf && pinned === "local")) pin(null);
    change(patch);
  }
  const leave = {
    host,
    exit: () => finish("You left the meeting"),
    timeout: (fn) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(fn, 15000);
    },
  };
  const quality = r.quality;
 const presenter=r.remoteUsers.find(p=>p.screenShareTrack)?.userName;
 const reconnecting=useRef(false);
 useEffect(()=>{
 if(presenter)toast(presenter+" is sharing their screen",{id:"presenting"});
 return ()=>toast.dismiss("presenting");
 },[presenter]);
 useEffect(()=>{
 if(r.status==="Reconnecting")reconnecting.current=true;
 if(r.status==="Connected"&&reconnecting.current){
 reconnecting.current=false;toast.success("Connection restored",{id:"connection"})
 }
 },[r.status]);
  const panelOpen = people || asking || chat.isChatOpen;
  // While someone shares, the picture gets the whole height and the bar waits below it.
  const bar = useRef(null);
  const roomy = useMedia("(min-width:901px) and (hover:hover) and (pointer:fine)");
  const overlay = (r.screenShareEnabled || !!presenter) && roomy && options.autoHide;
  const tucked = useAutoHide(bar, overlay, !!menu || r.status !== "Connected" || r.blocked);
  const news = chat.unreadCount > 0 || gate.requests.length > 0 || r.raisedHands.length > 0;
  const status = (
    <span role="img" className={"signal " + quality} title={"Connection: " + quality} aria-label={"Connection " + quality}>
      <Signal size={17} />
    </span>
  );
  useEffect(() => {
    if (!panelOpen) return;
    const previous = document.activeElement;
    const grid = root.current.querySelector(".gridArea");
    const panel = root.current.querySelector(".chat");
    const compact = matchMedia("(max-width:900px), (max-height:510px)");
    function update() {
      grid.inert = compact.matches;
    }
    update();
    compact.addEventListener("change", update);
    panel?.querySelector("button")?.focus();
    return () => {
      grid.inert = false;
      compact.removeEventListener("change", update);
      previous?.focus();
    };
  }, [panelOpen, people, asking]);
  return (
    <main
      className={"room call" + (compact && !panelOpen && !menu ? " compactRoom" : "") + (overlay ? " overlayBar" : "")}
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.target.closest("dialog") && !menu && !e.defaultPrevented) {
          setPeople(false);
          setAsking(false);
          if (chat.isChatOpen) chat.toggleChat();
        }
      }}
    >
      <button className="compactToggle" aria-pressed={compact} onClick={() => setCompact(!compact)}>
        {compact ? "Show controls" : "Hide controls"}
      </button>
      <h1 className="sr-only">{meeting.title}</h1>
      <div className="row top">
        <strong aria-hidden="true" className="cut">
          {meeting.title}
        </strong>
        <Icon label="Meeting information" onClick={() => setMenu("Meeting information")}>
          <Info size={18} />
        </Icon>
        {status}
        <Timer start={meeting.createdAt} />
        <span className="grower" />
        {r.screenShareEnabled && (
          <button className="red" disabled={r.pending.share} onClick={r.toggleScreenShare}>
            Stop sharing
          </button>
        )}
        <button aria-label="People" className="peopleKey" onClick={togglePeople}>
          <Users size={17} />
          {1 + r.remoteUsers.length}{gate.requests.length>0&&<span className="entryCount">+{gate.requests.length}</span>}
        </button>
      </div>
      {r.status !== "Connected" && (
        <div role="status" className="banner">
          {r.status}…
        </div>
      )}
      {r.blocked && <button className="resume" onClick={r.resume}>Enable audio playback</button>}
      <div className="stage">
        {prefs.reactions!==false&&<ReactionLayer/>}
 <VideoGrid rtc={r} user={{ ...user, delegate: participation.flags.delegate, away: participation.flags.away }} {...{ host, options, pinned, pin, resetId, change }} panel={panelOpen} mirror={prefs.mirror !== false} />
        {r.screenShareEnabled && (
          <div className="sharing" role="status">
            <MonitorUp size={17} />
            You’re sharing your screen
            <button disabled={r.pending.share} onClick={r.toggleScreenShare}>
              Stop
            </button>
          </div>
        )}
        {r.admitted && !r.remoteUsers.length && !r.screenShareEnabled && invite && !panelOpen && (
          <div className="alone">
            <span>
              <strong>You’re the only one here</strong>
              Send the link to bring people in.
            </span>
            <button className="blue" onClick={() => copy(link)}>
              <Link2 size={17} />
              Copy invite link
            </button>
          </div>
        )}
        <ChatPanel
          {...chat}
          isOpen={chat.isChatOpen}
          onClose={toggleChat}
          onSendMessage={chat.sendMessage}
          onToggleMessageReaction={chat.toggleMessageReaction}
          currentUser={user}
          peers={r.remoteUsers}
        />
        {people && <ParticipantList gate={gate} access={()=>setMenu("Meeting access")} rtc={r} user={user} flags={participation.flags} host={host} onClose={togglePeople} ask={(targetId) => ask({ targetId })} />}
        {asking && (
          <QuestionsPanel participation={participation} hostName={meeting.host.name} people={guests} rtc={r}
            {...{ host, draft, setDraft }} review={setReviewing} onClose={() => toggleQuestions(false)} />
        )}
        {!menu && !reviewing && (
          <ParticipationNotices participation={participation} hostName={meeting.host.name} rtc={r} people={guests}
            host={host} edit={ask} review={setReviewing} />
        )}
      </div>
      {host&&!panelOpen&&!menu&&<RequestAlert gate={gate} review={togglePeople}/>}
 {host&&menu==="Meeting access"&&<AccessDialog gate={gate} close={()=>setMenu("")} {...{prefs,change}}/>}
      {overlay && <span className={"peek" + (tucked ? " waiting" : "") + (news ? " news" : "")} aria-hidden="true" />}
      <ControlBar
        ref={bar}
        waiting={gate.requests.length}
        info={
          <>
            <strong className="cut">{meeting.title}</strong>
            <span className="row">
              <Timer start={meeting.createdAt} />
              {status}
            </span>
          </>
        }
        copyLink={() => copy(link)}
        fullscreen={
          document.fullscreenEnabled &&
          (() =>
            (document.fullscreenElement ? document.exitFullscreen() : root.current.requestFullscreen()).catch(() =>
              toast.error("Fullscreen unavailable."),
            ))
        }
        rtc={r}
        chat={{ ...chat, toggleChat }}
        questions={{ open: asking, toggle: () => toggleQuestions(), waiting: participation.latest?.state === "open" }}
        {...{ people, togglePeople, menu, setMenu, prefs, change, leave, invite, tucked }}
      />
      {reviewing && (
        <HostReviewDialog key={reviewing} userId={reviewing} participation={participation} rtc={r} close={() => setReviewing(null)} />
      )}
      {menu === "Meeting layout" && (
        <LayoutMenu options={options} update={update} close={() => setMenu("")}
          reset={() => { update(defaults); setResetId(i => i + 1); }} />
      )}
      {menu === "Meeting information" && (
        <Modal title={meeting.title} onClose={() => setMenu("")}>
          <code>{id}</code>
          <span>Host · {meeting.host.name}</span>
          <span>Connection · {quality}</span>
          {invite&&<><input aria-label="Invitation link" readOnly value={link} />
          <button onClick={() => copy(link)}>Copy link</button></>}
        </Modal>
      )}
    </main>
  );
}

function Summary({ meeting }) {
  const { data } = useLoad("/sessions?q=" + encodeURIComponent(meeting.meetingId));
  const item = data?.meetings.find((m) => m.meetingId === meeting.meetingId);
  return (
    <p>
      {item?.endedAt ? "Ended · " + duration(item.durationSeconds) : item ? "Active · " : ""} Created{" "}
      {new Date(meeting.createdAt).toLocaleString()}
    </p>
  );
}
