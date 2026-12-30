import toast from "react-hot-toast";
import { useApi, useLoad } from "../../hooks/workspace";
import { State } from "../UI";
import DecisionLog from "../meeting/DecisionLog";
import RecordEntry from "../meeting/RecordEntry";
import { CatchUps, Tasks } from "../meeting/PlanPanel";

export default function ParticipationTab({ path }) {
  const call = useApi(),
    { data, error, retry } = useLoad(path);
  if (!data) return <State {...{ error, retry }} />;
  async function correct(id, text) {
    try {
      await call(path, { method: "POST", data: { id, text, op: crypto.randomUUID() } });
      retry();
      return true;
    } catch {
      toast.error("Correction not saved. Try again.");
      return false;
    }
  }
  return (
    <div className="stack">
      <p>
        {data.host
          ? "Each person sees their own entries, worded the same way."
          : "The host sees these same entries. You can correct any of them."}{" "}
        Questions are deleted after {data.retentionDays} days.
      </p>
      {!data.requests.length && <div>{data.host ? "No questions were tracked." : "Nothing was asked of you."}</div>}
      {data.requests.map((r) => (
        <RecordEntry key={r.id} request={r} mine={!data.host} correct={data.host ? undefined : correct} />
      ))}
      {!!data.decisions.length && (
        <>
          <h3>Decisions</h3>
          <DecisionLog decisions={data.decisions} />
        </>
      )}
      {!!data.actions.length && <Tasks actions={data.actions} />}
      {!!data.summaries.length && (
        <>
          <h3>Catch-ups</h3>
          <CatchUps summaries={data.summaries} />
        </>
      )}
    </div>
  );
}
