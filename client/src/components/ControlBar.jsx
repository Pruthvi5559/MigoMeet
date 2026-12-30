import { useState } from "react";
import {
  Mic, MicOff, Video, VideoOff, MonitorUp, MonitorX, Hand, SmilePlus, Users, MessageSquareText, Ellipsis,
  PhoneOff, ChevronUp, Lock, MessageCircleQuestionMark, LayoutGrid, Link2, Maximize, Settings2, Info, ShieldCheck,
} from "lucide-react";
import toast from "react-hot-toast";
import { Modal } from "./UI";
import { Selectors } from "./Devices";
import { Palette } from "./meeting/Reactions";
import Popover, { Menu } from "./meeting/Popover";

// One button of the bar. The tooltip is short, the label is what screen readers say.
function Key({ symbol: Symbol, label, tip = label, className = "", badge, children, ...rest }) {
  return (
    <button type="button" aria-label={label} data-tip={tip} className={"key " + className} {...rest}>
      <Symbol size={21} />
      {children}
      {!!badge && <span className="badge">{badge}</span>}
    </button>
  );
}

export default function ControlBar({
  ref, rtc: r, chat, questions, waiting, people, togglePeople, menu, setMenu, prefs, change, leave, info,
  invite, copyLink, fullscreen, tucked,
}) {
  const [ending, end] = useState(false),
    [switching, wait] = useState(false),
    [anchor, place] = useState(null);
  const ready = r.status === "Connected";
  const raised = r.raisedHands.some((h) => h.socketId === r.localSocketId);
  const sharing = r.screenShareEnabled;
  const cannotShare = r.pending.share || !navigator.mediaDevices?.getDisplayMedia;
  const count = 1 + r.remoteUsers.length;
  const close = () => setMenu("");
  const open = (name) => (e) => {
    place(e.currentTarget);
    setMenu(name);
  };
  return (
    <>
      <div className={"dock" + (tucked ? " tucked" : "")} ref={ref} role="toolbar" aria-label="Meeting controls">
        <button type="button" className="dockInfo" aria-label="Meeting information" onClick={() => setMenu("Meeting information")}>
          {info}
        </button>
        <div className="dockMain">
          <div className="split">
            <Key
              symbol={r.audioLocked ? Lock : r.audioEnabled ? Mic : MicOff}
              label={r.audioLocked ? "Mic locked by host" : r.audioEnabled ? "Mute Microphone" : "Unmute Microphone"}
              tip={r.audioLocked ? "Locked by host" : r.audioEnabled ? "Mute" : "Unmute"}
              className={r.audioEnabled ? "" : "off"}
              aria-pressed={r.audioEnabled}
              disabled={r.audioLocked || r.pending.mic || !ready}
              onClick={r.toggleAudio}
            />
            <button type="button" className="pick" aria-label="Audio devices" data-tip="Audio devices" disabled={!ready} onClick={open("Device settings")}>
              <ChevronUp size={15} />
            </button>
          </div>
          <div className="split">
            <Key
              symbol={r.videoLocked ? Lock : r.videoEnabled ? Video : VideoOff}
              label={r.videoLocked ? "Camera locked by host" : r.videoEnabled ? "Turn Off Camera" : "Turn On Camera"}
              tip={r.videoLocked ? "Locked by host" : r.videoEnabled ? "Turn off camera" : "Turn on camera"}
              className={r.videoEnabled ? "" : "off"}
              aria-pressed={r.videoEnabled}
              disabled={r.videoLocked || r.pending.cam || !ready}
              onClick={r.toggleVideo}
            />
            <button type="button" className="pick" aria-label="Camera devices" data-tip="Camera devices" disabled={!ready} onClick={open("Device settings")}>
              <ChevronUp size={15} />
            </button>
          </div>
          <Key
            symbol={sharing ? MonitorX : MonitorUp}
            label={sharing ? "Stop Screen Sharing" : "Share Screen"}
            tip={sharing ? "Stop sharing" : "Share screen"}
            className={"roomy" + (sharing ? " on" : "")}
            aria-pressed={sharing}
            disabled={cannotShare || !ready}
            onClick={r.toggleScreenShare}
          />
          <Key
            symbol={Hand}
            label={raised ? "Lower hand" : "Raise hand"}
            className={"roomy handKey" + (raised ? " raised" : "")}
            aria-pressed={raised}
            disabled={!ready}
            onClick={r.toggleRaisedHand}
          />
          <Key
            symbol={SmilePlus}
            label="Send a reaction"
            tip="React"
            className="roomy"
            aria-haspopup="dialog"
            disabled={!ready}
            onClick={open("Reactions")}
          />
          <Key symbol={Ellipsis} label="More options" className="moreKey" aria-haspopup="dialog" onClick={open("More options")} />
          <Key symbol={PhoneOff} label="Leave" className="leave red" aria-haspopup="dialog" onClick={open("Leave meeting?")} />
        </div>
        <div className="dockSide">
          {invite && <Key symbol={Link2} label="Copy link" tip="Copy invite link" className="roomy spare" onClick={copyLink} />}
          <Key symbol={LayoutGrid} label="Layout" className="roomy spare" aria-haspopup="dialog" onClick={open("Meeting layout")} />
          {fullscreen && <Key symbol={Maximize} label="Toggle fullscreen" tip="Fullscreen" className="roomy spare" onClick={fullscreen} />}
          <span className="rule roomy spare" />
          <Key
            symbol={Users}
            label="Participants"
            className={"roomy" + (people ? " on" : "") + (!waiting && r.raisedHands.length ? " hands" : "")}
            aria-pressed={people}
            badge={waiting || r.raisedHands.length}
            onClick={togglePeople}
          >
            <span className="count" aria-hidden="true">{count}</span>
            <small className="sr-only">People ({count})</small>
          </Key>
          <Key
            symbol={MessageSquareText}
            label="Toggle In-Meeting Chat"
            tip="Chat"
            className={"chatKey" + (chat.isChatOpen ? " on" : "")}
            aria-pressed={chat.isChatOpen}
            badge={chat.unreadCount}
            onClick={chat.toggleChat}
          />
          <Key
            symbol={MessageCircleQuestionMark}
            label="Questions and decisions"
            tip="Questions"
            className={"roomy" + (questions.open ? " on" : "")}
            aria-pressed={questions.open}
            badge={questions.waiting ? 1 : 0}
            onClick={questions.toggle}
          />
        </div>
      </div>
      {menu === "More options" && (
        <Menu
          label={menu}
          anchor={anchor}
          close={close}
          items={[
            [sharing ? MonitorX : MonitorUp, sharing ? "Stop sharing" : "Share", r.toggleScreenShare, { className: "extra", disabled: cannotShare || !ready }],
            [Hand, raised ? "Lower hand" : "Raise hand", r.toggleRaisedHand, { className: "extra", disabled: !ready }],
            [SmilePlus, "React", () => setMenu("Reactions"), { className: "extra", disabled: !ready }],
            [Users, "People (" + count + ")", togglePeople, { className: "extra" }],
            [MessageCircleQuestionMark, "Questions", questions.toggle, { className: "extra" }],
            invite && [Link2, "Copy invite link", copyLink],
            leave.host && [ShieldCheck, "Meeting access", () => setMenu("Meeting access")],
            [LayoutGrid, "Layout", () => setMenu("Meeting layout")],
            [Settings2, "Device settings", () => setMenu("Device settings")],
            [Info, "Meeting information", () => setMenu("Meeting information")],
          ]}
        />
      )}
      {menu === "Device settings" && (
        <Modal title={menu} onClose={close}>
          <fieldset disabled={switching || !ready}>
            <Selectors
              prefs={prefs}
              change={async (patch) => {
                wait(true);
                if (await r.switchDevice(patch)) change(patch);
                wait(false);
              }}
            />
          </fieldset>
        </Modal>
      )}
      {menu === "Reactions" && <Palette close={close} send={r.sendReaction} anchor={anchor} />}
      {menu === "Leave meeting?" && (
        <Popover className="leaveCard" label={menu} anchor={anchor} close={close}>
          <h2>{menu}</h2>
          <p>{leave.host ? "Others can keep meeting if you leave. Ending closes it for everyone." : "Others can keep meeting without you."}</p>
          <button className="blue" disabled={ending} onClick={leave.exit}>
            Leave meeting
          </button>
          {leave.host && (
            <button
              className="red"
              disabled={!r.admitted || ending}
              onClick={() => {
                end(true);
                r.endMeeting();
                leave.timeout(() => {
                  end(false);
                  toast.error("End not confirmed. Check your connection.");
                });
              }}
            >
              {ending ? "Ending…" : "End meeting for everyone"}
            </button>
          )}
          <button disabled={ending} onClick={close}>
            Cancel
          </button>
        </Popover>
      )}
    </>
  );
}
