import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  MonitorOff,
  Hand,
  Smile,
  Users,
  MessageSquare,
  Ellipsis,
  PhoneOff,
  ChevronUp,
  Lock,
} from "lucide-react";
import { Icon, Modal } from "./UI";
import { Selectors } from "./Devices";
import { useState } from "react";
import toast from "react-hot-toast";
export default function ControlBar({
  rtc: r,
  chat,
  people,
  togglePeople,
  menu,
  setMenu,
  prefs,
  change,
  leave,
  layoutSelect,
}) {
  const [ending, end] = useState(false),
    [switching, wait] = useState(false);
  const ready = r.status === "Connected";
  const raised = r.raisedHands.some((h) => h.socketId === r.localSocketId);
  const sharing = r.screenShareEnabled;
  const close = () => setMenu("");
  const secondary = [
    [
      sharing ? MonitorOff : MonitorUp,
      sharing ? "Stop sharing" : "Share",
      sharing ? "Stop Screen Sharing" : "Share Screen",
      r.toggleScreenShare,
      sharing,
      r.pending.share || !navigator.mediaDevices?.getDisplayMedia,
    ],
    [
      Hand,
      raised ? "Lower hand" : "Raise hand",
      raised ? "Lower hand" : "Raise hand",
      r.toggleRaisedHand,
      raised,
    ],
    [Smile, "React", "Send a reaction", () => setMenu("Reactions")],
    [Users, "People (" + (1 + r.remoteUsers.length) + ")", "Participants", togglePeople, people],
  ];
  const controls = [
    [
      r.audioLocked ? Lock : r.audioEnabled ? Mic : MicOff,
      r.audioLocked ? "Locked" : r.audioEnabled ? "Mute" : "Unmute",
      r.audioLocked ? "Mic locked by host" : r.audioEnabled ? "Mute Microphone" : "Unmute Microphone",
      r.toggleAudio,
      false,
      r.audioLocked || r.pending.mic,
    ],
    [
      r.videoLocked ? Lock : r.videoEnabled ? Video : VideoOff,
      r.videoLocked ? "Locked" : "Camera",
      r.videoLocked ? "Camera locked by host" : r.videoEnabled ? "Turn Off Camera" : "Turn On Camera",
      r.toggleVideo,
      false,
      r.videoLocked || r.pending.cam,
    ],
    ...secondary,
    [MessageSquare, "Chat", "Toggle In-Meeting Chat", chat.toggleChat, chat.isChatOpen],
    [Ellipsis, "More", "More options", () => setMenu("More options")],
  ];
  return (
    <>
      <div className="row dock">
        {controls.map(([Symbol, label, title, action, active, disabled], i) => (
          <div key={i} className={"ctrl c" + i}>
            <div className="row">
              <Icon
                label={title}
                aria-pressed={i < 2 ? (i === 0 ? r.audioEnabled : r.videoEnabled) : active}
                className={
                  active ? "on" : (i === 0 && !r.audioEnabled) || (i === 1 && !r.videoEnabled) ? "off" : ""
                }
                disabled={disabled || (!ready && i < 6)}
                onClick={action}
              >
                <Symbol size={22} />
                {i === 6 && chat.unreadCount > 0 && <span className="badge">{chat.unreadCount}</span>}
              </Icon>
              {i < 2 && (
                <Icon
                  className="pick"
                  disabled={!ready}
                  label={i ? "Camera devices" : "Audio devices"}
                  onClick={() => setMenu("Device settings")}
                >
                  <ChevronUp size={15} />
                </Icon>
              )}
            </div>
            <small>{label}</small>
          </div>
        ))}
        <button className="red leave" onClick={() => setMenu("Leave meeting?")}>
          <PhoneOff size={20} />
          Leave
        </button>
      </div>
      {menu === "More options" && (
        <Modal title={menu} onClose={close}>
          {secondary.map(([Symbol, label, title, action, , disabled]) => (
            <button
              className="extra"
              key={title}
              disabled={!ready || disabled}
              onClick={() => {
                close();
                action();
              }}
            >
              <Symbol size={18} />
              {label}
            </button>
          ))}
          {layoutSelect}
          <button onClick={() => setMenu("Device settings")}>Device settings</button>
          <button onClick={() => setMenu("Meeting information")}>Meeting information</button>
        </Modal>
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
      {menu === "Reactions" && (
        <Modal title={menu} onClose={close}>
          <div className="row flow">
            {["👍", "❤️", "😂", "👏", "🎉"].map((emoji) => (
              <Icon
                label={"Send " + emoji}
                key={emoji}
                className="text-2xl"
                onClick={() => {
                  r.sendReaction(emoji);
                  close();
                }}
              >
                {emoji}
              </Icon>
            ))}
          </div>
        </Modal>
      )}
      {menu === "Leave meeting?" && (
        <Modal title={menu} onClose={close}>
          <p>
            Leaving disconnects your devices. Others can keep meeting.
            {leave.host ? " Ending closes the room for everyone." : ""}
          </p>
          <button disabled={ending} onClick={close}>
            Cancel
          </button>
          <button disabled={ending} onClick={leave.exit}>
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
        </Modal>
      )}
    </>
  );
}
