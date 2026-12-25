import {ReactionLayer} from "../components/meeting/Reactions";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import { useUser, useAuth } from "@clerk/react";
import { ArrowLeft, Copy, Info, Signal, Maximize, Users, LayoutGrid, Link2 } from "lucide-react";
import toast from "react-hot-toast";
import { useLoad, useClock, usePreferences } from "../hooks/workspace";
import { useChat } from "../hooks/useChat";
import { useWebRTC } from "../hooks/useWebRTC";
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
import {AccessDialog,RequestAlert} from "../components/meeting/Admission";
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
    <Prejoin access={meeting.host.id===person.id?null:meeting.access} {...{ prefs, change, join, person, code, back }} title={meeting.title}>
      <Navbar simple />
    </Prejoin>
  );
}

export function Prejoin({ prefs, change, join, person, code, back, access, title, children }) {
  const [heading,setHeading]=useState("");
  return (
    <div className="prejoin screen">
      {children}
      <main className="lobbyStage">
        <Devices {...{ prefs, change, join, back, access, code, person,setHeading }} name={person.name} image={person.image}>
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
    [people, setPeople] = useState(false);
  const timer = useRef(null),
    root = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const done = useCallback((message) => finish(message || "Meeting unavailable"), [finish]);
  const r = useWebRTC(id, user, done, initial, getToken, prefs);
  const gate=useAdmission(meeting,host,r.admitted,prefs);
 const invite=host||gate.policy?.invite!==false;
 const chat = useChat(id, user, prefs.chat);
  function togglePeople() {
    if (chat.isChatOpen) chat.toggleChat();
    setPeople(!people);
  }
  function toggleChat() {
    setPeople(false);
    chat.toggleChat();
  }
  const link = location.origin + "/meeting/" + id;
  const options = { ...defaults, ...prefs };
  function update(patch) {
    if ((patch.layout && patch.layout !== "Focus only") || (patch.hideSelf && pinned === "local")) pin(null);
    change(patch);
  }
  const layoutSelect = (
    <button onClick={() => setMenu("Meeting layout")} aria-haspopup="dialog">
      <LayoutGrid size={18} /> Layout
    </button>
  );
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
  const panelOpen = people || chat.isChatOpen;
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
  }, [panelOpen, people]);
  return (
    <main
      className={"room call" + (compact && !panelOpen && !menu ? " compactRoom" : "")}
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.target.closest("dialog") && !menu && !e.defaultPrevented) {
          setPeople(false);
          if (chat.isChatOpen) chat.toggleChat();
        }
      }}
    >
      <button className="compactToggle" aria-pressed={compact} onClick={() => setCompact(!compact)}>
        {compact ? "Show controls" : "Hide controls"}
      </button>
      <div className="row top">
        <h1 className="sr-only">{meeting.title}</h1>
        <div className="desk">
          <img src="/favicon.svg" className="h-9 w-auto" alt="MigoMeet" />
        </div>
        <strong aria-hidden="true" className="cut">
          {meeting.title}
        </strong>
        <Icon label="Meeting information" onClick={() => setMenu("Meeting information")}>
          <Info size={18} />
        </Icon>
        <span
          role="img"
          className={"signal " + quality}
          title={"Connection: " + quality}
          aria-label={"Connection " + quality}
        >
          <Signal size={19} />
        </span>
        <Timer start={meeting.createdAt} />
        <span className="grower" />
        {r.screenShareEnabled && (
          <button className="red" disabled={r.pending.share} onClick={r.toggleScreenShare}>
            Stop sharing
          </button>
        )}
        <div className="desk row tools">
          {invite&&<button onClick={() => copy(link)}>
            <Link2 size={17} />
            Copy link
          </button>}
 {host&&<button onClick={()=>setMenu("Meeting access")}>Access</button>}
          {layoutSelect}
          {document.fullscreenEnabled && (
            <Icon
              label="Toggle fullscreen"
              onClick={() =>
                (document.fullscreenElement
                  ? document.exitFullscreen()
                  : root.current.requestFullscreen()
                ).catch(() => toast.error("Fullscreen unavailable."))
              }
            >
              <Maximize size={18} />
            </Icon>
          )}
        </div>
        <button aria-label="People" className="mob" onClick={togglePeople}>
          <Users size={17} />
          {1 + r.remoteUsers.length}{gate.requests.length>0&&<span className="entryCount">+{gate.requests.length}</span>}
        </button>
      </div>
      {r.status !== "Connected" && (
        <div role="status" className="banner">
          {r.status}…
        </div>
      )}
      {r.blocked && <button onClick={r.resume}>Enable audio playback</button>}
      <div className="stage">
        {prefs.reactions!==false&&<ReactionLayer/>}
 <VideoGrid rtc={r} {...{ user, host, options, pinned, pin, resetId, change }} mirror={prefs.mirror !== false} />
        <ChatPanel
          {...chat}
          isOpen={chat.isChatOpen}
          onClose={toggleChat}
          onSendMessage={chat.sendMessage}
          onToggleMessageReaction={chat.toggleMessageReaction}
          currentUser={user}
          peers={r.remoteUsers}
        />
        {people && <ParticipantList gate={gate} access={()=>setMenu("Meeting access")} rtc={r} user={user} host={host} onClose={togglePeople} />}
      </div>
      {host&&!panelOpen&&!menu&&<RequestAlert gate={gate} review={togglePeople}/>}
 {host&&menu==="Meeting access"&&<AccessDialog gate={gate} close={()=>setMenu("")} {...{prefs,change}}/>}
 <ControlBar waiting={gate.requests.length}
        rtc={r}
        chat={{ ...chat, toggleChat }}
        {...{ people, togglePeople, menu, setMenu, prefs, change, leave, layoutSelect }}
      />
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
