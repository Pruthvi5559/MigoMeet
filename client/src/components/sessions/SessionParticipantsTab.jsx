export default function Participants({ participants, host }) {
  return (
    <div className="stack">
      <p>First join and latest departure across visits and devices.</p>
      {!participants.length && "No attendance recorded."}
      {participants.map((p) => (
        <article key={p.id} className="panel">
          <strong className="copy">
            {p.name}
            {p.user?.id === host.id ? " · Host" : ""}
          </strong>
          <p>Joined {new Date(p.joinedAt).toLocaleString()}</p>
          <p>{p.leftAt ? "Left " + new Date(p.leftAt).toLocaleString() : "No departure recorded"}</p>
        </article>
      ))}
    </div>
  );
}
