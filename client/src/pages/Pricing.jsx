import { PricingTable, useClerk } from "@clerk/react";
import { Check } from "lucide-react";
import { FAQ } from "../components/UI";
import Usage from "../components/Usage";
export function Pricing() {
  const clerk = useClerk();
  return (
    <main className="wrap narrow stack space">
      <h1>Plans and billing</h1>
      <div className="panel row flow spread">
        <Usage />
        <button onClick={() => clerk.openUserProfile()}>Manage subscription</button>
      </div>
      <section className="comparison">
        <article className="panel">
          <h2>Free</h2>
          <p className="row">
            <Check size={18} />
            30 meetings per month
          </p>
          <p className="row">
            <Check size={18} />
            Up to 10 people per meeting
          </p>
        </article>
        <article className="panel">
          <h2>Premium</h2>
          <p className="row">
            <Check size={18} />
            Unlimited meetings
          </p>
          <p className="row">
            <Check size={18} />
            Up to 100 people per meeting
          </p>
        </article>
      </section>
      <h2>Available plans</h2>
      <PricingTable />
      <FAQ
        items={[
          [
            "What counts toward my limit?",
            "Each room you create counts once. Joining a meeting or returning to one does not use another meeting.",
          ],
          [
            "When does my allowance reset?",
            "Free accounts can create 30 meetings per calendar month, based on server time.",
          ],
          [
            "Where can I see billing details?",
            "Select Manage subscription to access your account and review available billing options.",
          ],
        ]}
      />
    </main>
  );
}
