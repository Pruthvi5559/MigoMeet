// A labelled on/off setting with a sentence about what it does.
export default function Switch({ label, checked, onChange, disabled, children }) {
  return (
    <label className="check">
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {children && <small>{children}</small>}
      </span>
    </label>
  );
}
