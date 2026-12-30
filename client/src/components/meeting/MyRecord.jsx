import RecordEntry from "./RecordEntry";
import Limits from "./Limits";

export default function MyRecord({ participation: p, hostName }) {
  return (
    <>
      {!p.requests.length && (
        <p>
          Nothing has been asked of you. If {hostName} asks you something, it shows up here for both of you. Staying quiet
          is never recorded.
        </p>
      )}
      {p.requests.toReversed().map((r) => (
        <RecordEntry key={r.id} request={r} offset={p.offset} mine correct={(id, text) => p.act("note", { id, text })} />
      ))}
      <Limits />
    </>
  );
}
