import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Keyboard } from "lucide-react";
import { meetingCode } from "../utils";
export default function Join() {
  const go = useNavigate(),
    [text, set] = useState(""),
    [invalid, mark] = useState(false),
    [busy, wait] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const code = meetingCode(text);
        if (!code) return mark(true);
        wait(true);
        go("/meeting/" + code);
      }}
    >
      <div className="row">
        <label className="row input">
          <Keyboard size={20} />
          <input
            placeholder="Enter code or link"
            aria-label="Meeting code or link"
            value={text}
            onChange={(e) => {
              set(e.target.value);
              mark(false);
            }}
            aria-invalid={invalid}
            aria-describedby={invalid ? "invalid" : undefined}
          />
        </label>
        <button className="blue" disabled={!text.trim() || busy}>
          {busy ? "Joining…" : "Join"}
        </button>
      </div>
      {invalid && (
        <p id="invalid" role="alert" className="error">
          Use a code like abc-def-ghi or an invitation link from this site.
        </p>
      )}
    </form>
  );
}
