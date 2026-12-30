import { Columns2, Grid2X2, LayoutDashboard, Monitor, PanelRight, UserRound, RotateCcw } from "lucide-react";
import { Modal } from "../UI";
import { defaults, layouts } from "./layout";

const previews = [LayoutDashboard, Grid2X2, UserRound, PanelRight, Columns2, Monitor];

export default function LayoutMenu({ options, update, close, reset }) {
  return (
    <Modal title="Meeting layout" onClose={close}>
      <div className="layoutChoices">
        {layouts.map((layout, i) => {
          const Preview = previews[i];
          return (
            <button key={layout} aria-pressed={layout === options.layout}
              onClick={() => update({ layout, hideStrip: false })}>
              <Preview aria-hidden="true" />
              {layout === "Grid" ? "Gallery" : layout}
            </button>
          );
        })}
      </div>
      <label className="row spread">Show participants
        <input type="checkbox" checked={!options.hideStrip && options.layout !== "Focus only"}
          onChange={e => update({ hideStrip: !e.target.checked,
            ...(options.layout === "Focus only" && {layout:"Automatic"}) })} />
      </label>
      <label className="row spread">Participant position
        <select value={options.position} onChange={e => update({position:e.target.value})}>
          {["Auto","Right","Bottom"].map(p => <option key={p}>{p}</option>)}
        </select>
      </label>
      <label className="stack">Preferred sidebar width · {options.sidebarWidth} px
        <input type="range" min="146" max="420" value={options.sidebarWidth}
          onChange={e => update({sidebarWidth:Number(e.target.value)})}/>
      </label>
      <button onClick={() => update({sidebarWidth:defaults.sidebarWidth})}>Restore default width</button>
      <label className="row spread">Show self-view
        <input type="checkbox" checked={!options.hideSelf} onChange={e => update({hideSelf:!e.target.checked})}/>
      </label>
      <label className="row spread">Camera framing
        <select value={options.fill ? "Fill" : "Fit"} onChange={e => update({fill:e.target.value === "Fill"})}>
          <option>Fit</option><option>Fill</option>
        </select>
      </label>
      <label className="row spread">Hide controls while someone shares
        <input type="checkbox" checked={options.autoHide} onChange={e => update({autoHide:e.target.checked})}/>
      </label>
      <div className="row spread">
        <button onClick={reset}><RotateCcw size={16}/> Reset layout</button>
        <button className="blue" onClick={close}>Done</button>
      </div>
    </Modal>
  );
}
