import { GripVertical } from "lucide-react";
import { useRef } from "react";
import { clamp, defaults } from "./layout";

export function Divider({ divider, change, preview }) {
  const drag = useRef(null);
  const { min, max, rail } = divider;
  const value = e => Math.round(clamp(drag.current.width + drag.current.x - e.clientX, min, max));
  return (
    <div className="cameraDivider" role="separator" tabIndex={0} aria-label="Participant sidebar width"
      title="Drag or use arrow keys. Double-click to reset."
      aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={rail}
      style={{right:rail}}
      onDoubleClick={() => change({sidebarWidth:defaults.sidebarWidth})}
      onKeyDown={e => {
        const next = { ArrowLeft:rail+10, ArrowRight:rail-10, Home:min, End:max, Enter:defaults.sidebarWidth }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        change({sidebarWidth:clamp(next,min,max)});
      }}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x:e.clientX, width:rail };
      }}
      onPointerMove={e => { if (drag.current) preview(value(e)); }}
      onPointerUp={e => {
        if (drag.current) change({sidebarWidth:value(e)});
        drag.current = null;
        preview(null);
      }}
      onLostPointerCapture={() => { drag.current = null; preview(null); }}>
      <GripVertical size={16}/>
    </div>
  );
}
