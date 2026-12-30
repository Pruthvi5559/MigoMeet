import { useLayoutEffect, useRef } from "react";

// A small dialog that opens above its button. On phones it is a bottom sheet.
export default function Popover({ label, anchor, close, className = "", children, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    function place() {
      el.removeAttribute("style");
      if (!anchor?.isConnected || innerWidth <= 600) return;
      const box = anchor.getBoundingClientRect(),
        gap = 10;
      const above = box.top - el.offsetHeight - gap;
      const left = Math.max(gap, Math.min(innerWidth - el.offsetWidth - gap, box.left + box.width / 2 - el.offsetWidth / 2));
      el.style.margin = "0";
      el.style.left = left + "px";
      el.style.top = Math.max(gap, above >= gap ? above : Math.min(box.bottom + gap, innerHeight - el.offsetHeight - gap)) + "px";
      el.style.transformOrigin = box.left + box.width / 2 - left + "px " + (above >= gap ? "100%" : "0%");
    }
    el.showModal();
    place();
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      el.close();
    };
  }, [anchor]);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={"popover " + className}
      onClick={(e) => e.target === ref.current && close()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      {...rest}
    >
      {children}
    </dialog>
  );
}

export function Menu({ label, anchor, close, items }) {
  return (
    <Popover className="menu" {...{ label, anchor, close }}>
      <strong className="menuTitle cut">{label}</strong>
      {items.filter(Boolean).map(([Symbol, name, action, { disabled, danger, className = "" } = {}]) => (
        <button
          key={name}
          type="button"
          disabled={disabled}
          className={className + (danger ? " danger" : "")}
          onClick={() => {
            close();
            action();
          }}
        >
          <Symbol size={18} />
          {name}
        </button>
      ))}
    </Popover>
  );
}
