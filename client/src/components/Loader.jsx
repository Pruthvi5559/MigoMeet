import { LoaderCircle } from "lucide-react";
export default function Loader({ text = "Loading…" }) {
  return (
    <div className="center" role="status">
      <div className="row">
        <LoaderCircle className="spin" />
        {text}
      </div>
    </div>
  );
}
