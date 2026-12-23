import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useLoad } from "../hooks/workspace";
import { State } from "./UI";
export default function Usage({ upgrade = false }) {
  const { data, error, retry } = useLoad("/stats");
  if (!data)
    return (
      <aside>
        <State error={error} retry={retry} />
      </aside>
    );
  return (
    <aside>
      <h3>{data.plan === "premium" ? "Premium" : "Free"} plan</h3>
      <div className="row spread">
        Meetings this month
        <strong>
          {data.monthlyCount} / {data.monthlyLimit ?? "Unlimited"}
        </strong>
      </div>
      {data.monthlyLimit && (
        <progress
          aria-label="Meetings this month"
          className="w-full my-3 h-2"
          value={data.monthlyCount}
          max={data.monthlyLimit}
        />
      )}
      <p>Up to {data.maxParticipants} people per meeting</p>
      {upgrade && data.monthlyLimit && (
        <>
          <hr />
          <strong>Need more space?</strong>
          <p>Host up to 100 people with unlimited monthly meetings.</p>
          <Link className="link row" to="/pricing">
            Explore Premium <ArrowRight size={18} />
          </Link>
        </>
      )}
    </aside>
  );
}
