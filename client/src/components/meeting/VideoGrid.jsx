import { useState, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import VideoTile from "./VideoTile";
import { Icon } from "../UI";
function AudioTrack({ track }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    track.attach(el);
    return () => track.detach(el);
  }, [track]);
  return <audio ref={ref} autoPlay />;
}
export default function VideoGrid({ rtc, user, host, layout, mirror, pinned, pin }) {
  const ref = useRef(null),
    [size, resize] = useState([0, 0]),
    [page, set] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      resize([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const [width, height] = size;
  const people = [
    {
      ...user,
      userName: user.name,
      socketId: rtc.localSocketId || "local",
      local: true,
      isHost: host,
      videoTrack: rtc.localVideoTrack,
      screenShareTrack: rtc.localScreenShareTrack,
      audioEnabled: rtc.audioEnabled,
      videoEnabled: rtc.videoEnabled,
      speaking: rtc.speaking,
      quality: rtc.quality,
    },
    ...rtc.remoteUsers,
  ];
  const shares = people
    .filter((p) => p.screenShareTrack)
    .map((p) => ({ ...p, screen: true, key: "screen-" + p.socketId }));
  const tiles = [...shares, ...people.map((p) => ({ ...p, key: p.socketId }))];
  const focus =
    tiles.find((p) => p.key === pinned && pinned) ||
    (layout !== "Grid" && shares[0]) ||
    (layout === "Speaker" && people.length > 1 && (tiles.find((p) => p.speaking) || tiles[1]));
  const rest = tiles.filter((p) => p !== focus);
  const narrow = width < 600;
  const limit = focus ? (narrow ? 3 : 6) : height < 380 ? 4 : narrow ? 4 : width < 1000 ? 9 : 16;
  const pages = Math.ceil(rest.length / limit),
    index = Math.min(page, Math.max(0, pages - 1));
  const visible = rest.slice(index * limit, (index + 1) * limit);
  const count = visible.length;
  const portrait = narrow && height > width && !focus && count === 4 && layout === "Automatic";
  if (portrait) visible.sort((a, b) => Number(a.local === true) - Number(b.local === true));
  let cols = 1,
    best = 0;
  for (let i = 1; i <= count; i++) {
    const score = Math.min(width / i / 1.5, height / Math.ceil(count / i));
    if (score > best) {
      best = score;
      cols = i;
    }
  }
  if (narrow && count === 4 && height > width) cols = 2;
  function tile(p) {
    return (
      <VideoTile
        key={p.key}
        {...{ mirror, pinned: p.key === pinned, tileKey: p.key, pin }}
        name={p.userName}
        local={p.local}
        image={p.image}
        screen={p.screen}
        camera={p.screen || p.videoEnabled}
        track={p.screen ? p.screenShareTrack : p.videoTrack}
        host={p.isHost}
        muted={!p.audioEnabled}
        speaking={p.speaking}
        quality={p.quality}
        hand={rtc.raisedHands.some((h) => h.socketId === p.socketId)}
      />
    );
  }
  return (
    <div className="gridArea" ref={ref}>
      {rtc.remoteUsers.map((p) => p.audioTrack && <AudioTrack key={p.socketId} track={p.audioTrack} />)}
      {focus && tile(focus)}
      {count > 0 && (
        <div
          className={"gallery " + (focus ? "strip" : portrait ? "portrait" : "")}
          style={
            portrait
              ? undefined
              : {
                  gridTemplateColumns: "repeat(" + (focus ? count : cols) + ",minmax(0,1fr))",
                  gridTemplateRows: "repeat(" + (focus ? 1 : Math.ceil(count / cols)) + ",minmax(0,1fr))",
                }
          }
        >
          {visible.map(tile)}
        </div>
      )}
      {pages > 1 && (
        <div className="row justify-center">
          <Icon label="Previous participants" disabled={!index} onClick={() => set(index - 1)}>
            <ChevronLeft />
          </Icon>
          {index + 1} / {pages}
          <Icon label="Next participants" disabled={index + 1 >= pages} onClick={() => set(index + 1)}>
            <ChevronRight />
          </Icon>
        </div>
      )}
    </div>
  );
}
