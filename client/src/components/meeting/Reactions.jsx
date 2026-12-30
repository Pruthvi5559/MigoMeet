import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { socket } from "../../config/socket";
import Popover from "./Popover";
import "./reactions.css";

// Each reaction has its own gesture, and pieces that fly off it.
const reactions = [
  ["👋", "Wave", "wave", { arc: 2 }],
  ["👍", "Like", "like", { ring: 1 }],
  ["❤️", "Love", "love", { float: 6 }],
  ["😂", "Laugh", "laugh", { float: 3 }],
  ["👏", "Clap", "clap", { ray: 7 }],
  ["🎉", "Celebrate", "party", { confetti: 26 }],
  ["😮", "Surprise", "surprise", { ring: 2 }],
  ["🔥", "Fire", "fire", { ember: 9 }],
  ["🙌", "Appreciation", "praise", { ray: 7 }],
];
const hues = ["#ffc24b", "#4d86ff", "#ff6f61", "#3ecf9a", "#f4f5f7"];
const life = 3000;
const random = (low, high) => low + Math.random() * (high - low);

function scatter(emoji) {
  const pieces = reactions.find(([symbol]) => symbol === emoji)?.[3] ?? {};
  return Object.entries(pieces).flatMap(([type, count]) =>
    Array.from({ length: count }, (_, i) => ({
      type,
      glyph: type === "float" ? emoji : "",
      style: {
        "--i": i,
        "--x": random(-1, 1).toFixed(2),
        "--y": random(0.55, 1).toFixed(2),
        "--spin": Math.round(random(-540, 540)) + "deg",
        "--size": random(0.7, 1.25).toFixed(2),
        "--wait": Math.round(random(0, type === "float" || type === "ember" ? 700 : 90)) + "ms",
        "--angle": (type === "ray" ? -78 + (156 / Math.max(1, count - 1)) * i : 0) + "deg",
        "--hue": hues[i % hues.length],
      },
    })),
  );
}

export function Palette({ close, send, children, anchor, selected = [] }) {
  // Message reactions leave out the wave, which is a greeting to the room.
  const choices = children ? reactions.slice(1) : reactions;
  return (
    <Popover
      className={"palette" + (children ? "" : " tray")}
      label={children ? "Message actions" : "Reactions"}
      anchor={anchor}
      close={close}
      onKeyDown={(e) => {
        const options = [...e.currentTarget.querySelectorAll("button")];
        const across = options.filter((b) => b.offsetTop === options[0].offsetTop).length;
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across }[e.key];
        if (!step) return;
        e.preventDefault();
        options[(options.indexOf(e.target) + step + options.length) % options.length].focus();
      }}
    >
      <div>
        {choices.map(([emoji, name], i) => (
          <button
            type="button"
            key={emoji}
            style={{ "--i": i }}
            aria-label={name}
            data-tip={name}
            aria-pressed={children ? selected.includes(emoji) : undefined}
            onClick={() => {
              send(emoji);
              close();
            }}
          >
            <span>{emoji}</span>
          </button>
        ))}
      </div>
      {children}
    </Popover>
  );
}

function Bubble({ item }) {
  const act = reactions.find(([symbol]) => symbol === item.emoji)?.[2] ?? "like";
  return (
    <span className={"bubble act-" + act}>
      <span className="emote">
        {item.pieces.map((p, i) => (
          <i key={i} className={p.type} style={p.style}>
            {p.glyph}
          </i>
        ))}
        <b>{item.emoji}</b>
      </span>
      <small>{item.count ? "×" + item.count : item.userName + (act === "wave" ? " says hello" : "")}</small>
    </span>
  );
}

export function ReactionLayer() {
  const [items, set] = useState([]);
  useEffect(() => {
    let serial = 0,
      timer;
    function clear() {
      const now = performance.now();
      set((list) => (list.length ? list.filter((a) => a.until > now) : list));
    }
    function receive(a) {
      const now = performance.now();
      const item = { ...a, id: ++serial, until: now + life, pieces: scatter(a.emoji) };
      set((list) => {
        const active = list.filter((x) => x.until > now);
        const same = active.find((x) => x.emoji === item.emoji);
        if (same && active.length >= 4)
          return [...active.filter((x) => x !== same), { ...item, count: (same.count || 1) + 1 }];
        return [...active.filter((x) => x.socketId !== a.socketId).slice(-5), item];
      });
      clearTimeout(timer);
      timer = setTimeout(clear, life + 10);
    }
    socket.on("meeting-reaction", receive);
    return () => {
      socket.off("meeting-reaction", receive);
      clearTimeout(timer);
    };
  }, []);
  return (
    <div className="reactionLane" aria-label="Meeting reactions" role="group">
      {items.map((a) => {
        // A reaction plays on its sender. Without a tile in view it plays in the corner.
        const tile =
          !a.count &&
          document.querySelector('[data-camera="' + CSS.escape(a.socketId === socket.id ? "local" : a.socketId) + '"]');
        const node = <Bubble key={a.id} item={a} />;
        return tile && tile.offsetHeight >= 84 ? createPortal(node, tile, a.id) : node;
      })}
    </div>
  );
}
