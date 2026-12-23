import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { UserButton, useAuth } from "@clerk/react";
import { Menu, Settings } from "lucide-react";
import { Logo, Theme, Modal, Icon } from "./UI";
export default function Navbar({ marketing = false, simple = false }) {
  const [open, set] = useState(false),
    { isSignedIn } = useAuth();
  const links = marketing ? (
    <>
      <a href="#features">Features</a>
      <a href="#how">How it works</a>
      <a href="#plans">Pricing</a>
    </>
  ) : (
    <>
      <NavLink to="/dashboard">Dashboard</NavLink>
      <NavLink to="/sessions">Sessions</NavLink>
      <NavLink to="/pricing">Pricing</NavLink>
    </>
  );
  return (
    <header>
      <div className="row wrap">
        <Logo to={marketing ? "/" : "/dashboard"} />
        {!marketing && <span className="grower" />}
        {!simple && (
          <>
            <nav>{links}</nav>
            <span className="grower" />
          </>
        )}
        {marketing ? (
          <>
            <Link to={isSignedIn ? "/dashboard" : "/login"}>{isSignedIn ? "Dashboard" : "Sign in"}</Link>
            <Link className="blue btn desk" to="/register">
              Get started
            </Link>
          </>
        ) : (
          <>
            {!simple && (
              <div className="row tools desk">
                <Theme compact />
                <Link aria-label="Settings" className="btn icon plain" to="/settings">
                  <Settings />
                </Link>
              </div>
            )}
            <UserButton afterSignOutUrl="/login" />
          </>
        )}
        {!simple && (
          <Icon label="Open navigation" className="mob" onClick={() => set(true)}>
            <Menu />
          </Icon>
        )}
        {open && (
          <Modal title="Menu" onClose={() => set(false)}>
            <div
              className="stack"
              onClick={(e) => {
                if (e.target.closest("a")) set(false);
              }}
            >
              {links}
              {!marketing && <Link to="/settings">Settings</Link>}
            </div>
            <Theme />
          </Modal>
        )}
      </div>
    </header>
  );
}
