import { lazy, Suspense } from "react";
import { Toaster } from "react-hot-toast";
import { Link, Route, Routes } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";
import ProtectedLayout from "./components/ProtectedLayout";
import { Boundary } from "./components/UI";
import Loader from "./components/Loader";
const Settings = lazy(() => import("./pages/Settings"));
const Login = lazy(() => import("./pages/Login"));
const Landing = lazy(() => import("./pages/Landing"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Sessions = lazy(() => import("./pages/Sessions").then((m) => ({ default: m.Sessions })));
const Pricing = lazy(() => import("./pages/Pricing").then((m) => ({ default: m.Pricing })));
const MeetingRoom = lazy(() => import("./pages/MeetingRoom"));
export default function App() {
  return (
    <Boundary>
      <Toaster
        position="top-center"
        toastOptions={{
          duration: 3200,
          style: { background: "var(--surface)", color: "var(--ink)", border: "1px solid var(--line)" },
        }}
      />
      <Suspense fallback={<Loader />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login/*" element={<Login mode="login" />} />
          <Route path="/register/*" element={<Login mode="register" />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<ProtectedLayout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/sessions" element={<Sessions />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/pricing" element={<Pricing />} />
            </Route>
            <Route path="/meeting/:meetingId" element={<MeetingRoom />} />
          </Route>
          <Route
            path="*"
            element={
              <main className="center">
                <div className="stack">
                  <h1>Page not found</h1>
                  <Link className="link" to="/dashboard">
                    Return to dashboard
                  </Link>
                </div>
              </main>
            }
          />
        </Routes>
      </Suspense>
    </Boundary>
  );
}
