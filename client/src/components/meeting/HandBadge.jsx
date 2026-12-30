import { Hand } from "lucide-react";
import { usePresence } from "../../hooks/usePresence";

export default function HandBadge({ order }) {
  const { value, leaving } = usePresence(order);
  if (!value) return null;
  return (
    <span role="img" className={"hand" + (leaving ? " leaving" : "")} aria-label={"Hand raised, position " + value}>
      <Hand size={18} />
      {value}
    </span>
  );
}
