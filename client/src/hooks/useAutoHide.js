import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export function useMedia(query) {
  return useSyncExternalStore(
    (changed) => {
      const list = matchMedia(query);
      list.addEventListener("change", changed);
      return () => list.removeEventListener("change", changed);
    },
    () => matchMedia(query).matches,
  );
}

const edge = 44; // How close to the bottom the pointer must come.

// Works like a hidden taskbar: `bar` slides away while `active` and returns when
// the pointer reaches the bottom edge below it, or when the keyboard moves into it.
export function useAutoHide(bar, active, held) {
  const [open, setOpen] = useState(true);
  const [was, setWas] = useState(active);
  if (was !== active) {
    setWas(active);
    setOpen(true);
  }
  const introduced = useRef(false);
  useEffect(() => {
    if (!active) introduced.current = false;
    if (!active || held) return;
    let shown = true,
      timer = null,
      mouse = false; // The device used last decides: moving the mouse away beats focus left in the bar.
    const show = () => {
      clearTimeout(timer);
      timer = null;
      shown = true;
      setOpen(true);
    };
    const hide = (wait) => {
      timer ??= setTimeout(() => {
        timer = null;
        if (!mouse && bar.current?.querySelector(":focus-visible")) return;
        shown = false;
        setOpen(false);
      }, wait);
    };
    const move = (e) => {
      if (e.pointerType === "touch" || !bar.current) return;
      mouse = true;
      const { left, right, height } = bar.current.getBoundingClientRect();
      const below = e.clientY > innerHeight - (shown ? height + 8 : edge);
      if (below && e.clientX >= left && e.clientX <= right) show();
      else if (shown) hide(420);
    };
    const leave = () => shown && hide(420);
    const focus = (e) => {
      mouse = false;
      if (bar.current?.contains(e.target) && e.target.matches(":focus-visible")) show();
      else if (shown) hide(420);
    };
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    document.addEventListener("focusin", focus);
    // Stay long enough at first to show people where the controls go.
    hide(introduced.current ? 900 : 2800);
    introduced.current = true;
    return () => {
      clearTimeout(timer);
      setOpen(true);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      document.removeEventListener("focusin", focus);
    };
  }, [bar, active, held]);
  return active && !held && !open;
}
