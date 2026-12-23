import { useState } from "react";
import { useApi } from "../../hooks/workspace";
import Message from "../Message";
export default function Transcript({ initial, path }) {
  const call = useApi(),
    [data, set] = useState(initial),
    [query, search] = useState(""),
    [pending, wait] = useState(false),
    [failed, fail] = useState(false);
  async function load(q, before) {
    wait(true);
    fail(false);
    try {
      const { meeting } = await call(path, { params: { q, before } });
      set(before ? { ...meeting, messages: [...meeting.messages, ...data.messages] } : meeting);
      search(q);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="stack">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          load(new FormData(e.currentTarget).get("q"));
        }}
      >
        <input
          type="search"
          aria-label="Search transcript"
          name="q"
          placeholder="Message or sender"
          maxLength={255}
        />
        <button disabled={pending}>Search</button>
      </form>
      {pending && <p role="status">Loading messages…</p>}
      {failed && <p role="alert">Could not load messages. Try again.</p>}
      {data.nextBefore && (
        <button disabled={pending} onClick={() => load(query, data.nextBefore)}>
          Load older messages
        </button>
      )}
      {!data.messages.length && (query ? "No matching messages." : "No messages in this meeting.")}
      {data.messages.map((m) => (
        <div key={m.id}>
          <strong>{m.senderName}</strong> <small>{new Date(m.timestamp).toLocaleString()}</small>
          <Message text={m.text} />
        </div>
      ))}
    </div>
  );
}
