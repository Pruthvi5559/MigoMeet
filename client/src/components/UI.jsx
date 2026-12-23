import { Component, useLayoutEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { X, Sun, Moon, Monitor } from "lucide-react";
import { read, save } from "../utils";
export function Logo({ to = "/" }) {
  return (
    <Link className="logo" to={to}>
      <img alt="" src="/logo.svg" />
      MigoMeet
    </Link>
  );
}
export function Icon({ label, children, className = "", ...rest }) {
  return (
    <button type="button" aria-label={label} title={label} className={"icon plain " + className} {...rest}>
      {children}
    </button>
  );
}
export function Avatar({ name, image }) {
  const [failed, set] = useState(false);
  return (
    <span className="avatar" aria-hidden="true">
      {image && !failed ? (
        <img alt="" src={image} onError={() => set(true)} />
      ) : (
        name
          ?.trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((n) => n[0])
          .join("")
          .toUpperCase() || "?"
      )}
    </span>
  );
}
export function Modal({ title, onClose, children, wide = false }) {
  const ref = useRef(null),
    id = useId();
  useLayoutEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target !== ref.current) return;
        const rect = e.target.getBoundingClientRect();
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        )
          onClose();
      }}
    >
      <div className="stack">
        <div className="row spread">
          <h2 id={id}>{title}</h2>
          <Icon label="Close" onClick={onClose}>
            <X />
          </Icon>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Theme({ compact }) {
  const [theme, set] = useState(read("theme", "system")),
    [open, toggle] = useState(false);
  const options = (
    <div className="row flow">
      {Object.entries({ light: Sun, dark: Moon, system: Monitor }).map(([key, Symbol]) => (
        <button
          key={key}
          className={theme === key ? "blue" : ""}
          aria-pressed={theme === key}
          onClick={() => {
            save("theme", key);
            window.applyTheme();
            set(key);
            toggle(false);
          }}
        >
          <Symbol size={18} />
          {key[0].toUpperCase() + key.slice(1)}
        </button>
      ))}
    </div>
  );
  return compact ? (
    <>
      <Icon label="Change theme" onClick={() => toggle(true)}>
        {theme === "dark" ? <Moon /> : <Sun />}
      </Icon>
      {open && (
        <Modal title="Appearance" onClose={() => toggle(false)}>
          {options}
        </Modal>
      )}
    </>
  ) : (
    options
  );
}
export function State({ error, retry, children }) {
  return error ? (
    <div role="alert" className="stack">
      <p className="error">{error}</p>
      <div className="row flow">
        {retry && <button onClick={retry}>Retry</button>}
        {error.includes("expired") && (
          <Link to="/login" className="link">
            Sign in again
          </Link>
        )}
        {children}
      </div>
    </div>
  ) : (
    <div role="status" aria-label="Loading" className="stack">
      <div className="skeleton" />
      <div className="skeleton" />
    </div>
  );
}
export function FAQ({ items }) {
  return (
    <section className="faq wrap">
      <h2>Common questions</h2>
      {items.map(([q, a], i) => (
        <details key={q} open={!i}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </section>
  );
}
export function Wave() {
  return (
    <svg aria-hidden="true" className="wave" viewBox="0 0 500 240" preserveAspectRatio="none">
      {Array.from({ length: 32 }, (_, j) => (
        <path
          key={j}
          d={
            "M0 " +
            (245 + j * 3) +
            " Q190 " +
            (260 - j * 5) +
            " 290 " +
            (145 + j * 2) +
            " T550 " +
            (-70 + 7 * j)
          }
          fill="none"
          stroke="currentColor"
          strokeWidth="1.1"
        />
      ))}
    </svg>
  );
}
export class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="center">
        <div className="stack">
          <h1>Something went wrong</h1>
          <button className="blue" onClick={() => location.reload()}>
            Try again
          </button>
          <a href="/dashboard">Return to dashboard</a>
        </div>
      </main>
    ) : (
      this.props.children
    );
  }
}
