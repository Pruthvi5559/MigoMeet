import Navbar from "./Navbar";
import { Outlet } from "react-router-dom";
export default function ProtectedLayout() {
  return (
    <div className="screen">
      <Navbar />
      <Outlet />
      <div className="grower" />
      <div className="wrap sub py-5">© 2026 MigoMeet</div>
    </div>
  );
}
