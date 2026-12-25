import { layouts } from "../components/meeting/layout";
import { CircleUserRound, Mic, Video, Sun, SlidersHorizontal, Bell, Accessibility, CreditCard } from "lucide-react";
import { useClerk, useUser } from "@clerk/react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { usePreferences } from "../hooks/workspace";
import { read, save } from "../utils";
import { Avatar, Theme } from "../components/UI";
import Devices from "../components/Devices";
import Usage from "../components/Usage";
const categories = {
  Account: CircleUserRound,
  Audio: Mic,
  Video,
  Appearance: Sun,
  "Meeting preferences": SlidersHorizontal,
  Notifications: Bell,
  Accessibility,
  Subscription: CreditCard,
};
export default function Settings() {
  const [prefs, change] = usePreferences(),
    { user } = useUser(),
    clerk = useClerk();
  const [section, set] = useState("Account"),
    [reduce, motion] = useState(read("reduce", "false") === "true");
  const name = user?.fullName || user?.firstName || "Your account";
  function toggle(key, label, defaultValue = true) {
    return (
      <label key={key} className="row spread setting">
        {label}
        <input
          type="checkbox"
          checked={prefs[key] ?? defaultValue}
          onChange={(e) => change({ [key]: e.target.checked })}
        />
      </label>
    );
  }
  return (
    <main className="wrap narrow stack space">
      <h1>Settings</h1>
      <div className="settings">
        <div className="choices">
          {Object.entries(categories).map(([s, Symbol]) => (
            <button
              className={s === section ? "pale" : "plain"}
              aria-pressed={s === section}
              key={s}
              onClick={() => set(s)}
            >
              <Symbol size={19} aria-hidden="true" /> {s}
            </button>
          ))}
        </div>
        <section className="panel stack">
          <h2>{section}</h2>
          {section === "Account" && (
            <>
              <div className="row">
                <Avatar name={name} image={user?.imageUrl} />
                <div className="copy">
                  {name}
                  <p>{user?.primaryEmailAddress?.emailAddress}</p>
                </div>
              </div>
              <p>Update your profile photo, personal information and sign-in methods with Clerk.</p>
              <button className="blue" onClick={() => clerk.openUserProfile()}>
                Manage account
              </button>
            </>
          )}
          {["Audio", "Video"].includes(section) && (
            <Devices
              key={section}
              mode={section.toLowerCase()}
              {...{ prefs, change, name }}
              image={user?.imageUrl}
            >
              {section === "Video" && toggle("mirror", "Mirror my camera")}
            </Devices>
          )}
          {section === "Appearance" && <Theme />}
          {section === "Meeting preferences" && (
            <>
              {toggle("muted", "Join with microphone muted", false)}
              {toggle("cameraOff", "Join with camera off", false)}
              <label>
                Preferred layout
                <select
                  value={prefs.layout || "Automatic"}
                  onChange={(e) => change({ layout: e.target.value })}
                >
                  {layouts.map((l) => (
                    <option key={l} value={l}>{l === "Grid" ? "Gallery" : l}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {section === "Notifications" && (
            <>
              {toggle("arrivals", "People joining")}
              {toggle("departures", "People leaving")}
              {toggle("chat", "New chat messages")}
              {toggle("requestAlerts","Join request alerts")}
 {toggle("requestSound","Join request sound",false)}
 {toggle("hands", "Raised hands")}
              {toggle("reactions", "Meeting reactions")}
            </>
          )}
          {section === "Accessibility" && (
            <label className="setting row spread">
              Reduce motion
              <input
                type="checkbox"
                checked={reduce}
                onChange={(e) => {
                  motion(e.target.checked);
                  save("reduce", String(e.target.checked));
                  window.applyTheme();
                }}
              />
            </label>
          )}
          {section === "Subscription" && (
            <>
              <Usage />
              <Link className="link" to="/pricing">
                Compare plans
              </Link>
              <button onClick={() => clerk.openUserProfile()}>Manage billing</button>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
