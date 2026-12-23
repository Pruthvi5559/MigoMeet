import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi, useLoad } from "../hooks/workspace";
import { State } from "../components/UI";
import SessionCard from "../components/sessions/SessionCard";
import SessionDetailModal from "../components/sessions/SessionDetailModal";
import EmptySessions from "../components/sessions/EmptySessions";

export function Sessions() {
  const [params, set] = useSearchParams(),
    [query, filter] = useState(""),
    [invalid, mark] = useState(false);
  const selected = params.get("meeting");
  function search(e) {
    e.preventDefault();
    const q = new URLSearchParams(new FormData(e.currentTarget));
    if (q.get("from") && q.get("to") && q.get("from") > q.get("to")) return mark(true);
    mark(false);
    for (const k of ["from", "to"]) {
      if (!q.get(k)) {
        q.delete(k);
        continue;
      }
      const d = new Date(q.get(k) + "T00:00:00");
      if (k === "to") d.setDate(d.getDate() + 1);
      q.set(k, d.toISOString());
    }
    filter(q.toString());
  }
  return (
    <main className="wrap space stack">
      <h1>Sessions</h1>
      <p>Find a meeting, return to an open room, or review the conversation.</p>
      <form
        onSubmit={search}
        onReset={() => {
          filter("");
          mark(false);
        }}
        className="panel row flow filters"
      >
        <label className="grower">
          Search
          <input name="q" type="search" maxLength={255} placeholder="Title, code or host" />
        </label>
        <label>
          From
          <input type="date" name="from" />
        </label>
        <label>
          Through
          <input type="date" name="to" />
        </label>
        <label>
          Status
          <select name="status">
            <option value="">All meetings</option>
            <option value="active">Active</option>
            <option value="ended">Ended</option>
          </select>
        </label>
        <label>
          Role
          <select name="role">
            <option value="">Everyone</option>
            <option value="hosted">Hosted by me</option>
            <option value="attended">Attended</option>
          </select>
        </label>
        <label>
          Sort
          <select name="sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
        <button className="blue">Apply</button>
        <button type="reset" className="plain">
          Clear
        </button>
      </form>
      {invalid && (
        <p role="alert" className="error">
          Choose an end date on or after the start date.
        </p>
      )}
      <Results key={query} query={query} select={(meeting) => set({ meeting })} />
      {selected && (
        <SessionDetailModal key={selected} id={selected} onClose={() => set({}, { replace: true })} />
      )}
    </main>
  );
}
function Results({ query, select }) {
  const path = "/sessions?" + query;
  const call = useApi(),
    { data, error, retry } = useLoad(path);
  const [extra, add] = useState(null),
    [pending, wait] = useState(false),
    [message, fail] = useState("");
  if (!data) return <State {...{ error, retry }} />;
  const { meetings, nextBefore } = extra || data;
  if (!meetings.length)
    return query ? (
      <div className="panel">No matching meetings. Try a different search or clear the filters.</div>
    ) : (
      <EmptySessions />
    );
  async function more() {
    wait(true);
    fail("");
    try {
      const page = await call(path + "&before=" + nextBefore);
      add({ ...page, meetings: [...meetings, ...page.meetings] });
    } catch {
      fail("Unable to load more sessions. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <strong>
        {meetings.length} of {data.total} meetings
      </strong>
      <div className="list">
        {meetings.map((m) => (
          <SessionCard key={m.id} session={m} onOpenDetails={select} />
        ))}
      </div>
      {message && <p role="alert">{message}</p>}
      {nextBefore && (
        <button disabled={pending} onClick={more}>
          {pending ? "Loading…" : "Load more sessions"}
        </button>
      )}
    </>
  );
}
