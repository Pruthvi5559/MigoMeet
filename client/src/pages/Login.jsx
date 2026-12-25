import { Logo } from "../components/UI";
import { Link } from "react-router-dom";
import Loader from "../components/Loader";
import { SignIn, SignUp, useUser } from "@clerk/react";
import React from "react";
import { Navigate, useSearchParams } from "react-router-dom";

const Login = ({ mode = "login" }) => {
  const isRegister = mode === "register";
  const { isLoaded, isSignedIn } = useUser();

  const [params] = useSearchParams();
  const path = params.get("redirect_url") || "";
  const target = /^\/(meeting\/[a-z]{3}-[a-z]{3}-[a-z]{3}|sessions|pricing|settings)$/.test(path)
    ? path
    : "/dashboard";
  const suffix = "?redirect_url=" + encodeURIComponent(target);
  if (isLoaded && isSignedIn) {
    return <Navigate to={target} replace />;
  }

  if (!isLoaded) return <Loader />;
  const appearance = {
    variables: {
      colorPrimary: "var(--primary)",
      colorBackground: "var(--surface)",
      colorForeground: "var(--ink)",
      colorMutedForeground: "var(--muted)",
      colorInput: "var(--surface)",
      colorInputForeground: "var(--ink)",
      borderRadius: "14px",
      fontFamily: "inherit",
    },
    elements: {
      rootBox: { maxWidth: "100%" },
      cardBox: { maxWidth: "100%", boxShadow: "none", border: "none" },
    },
  };
  return (
    <main className="center auth">
      <div className="stack justify-items-center">
        <Logo />
        <section className="authBox stack justify-items-center">
          <h1>{isRegister ? "Create your account" : "Welcome back"}</h1>
          {isRegister ? (
            <SignUp
              appearance={appearance}
              routing="path"
              path="/register"
              signInUrl={"/login" + suffix}
              fallbackRedirectUrl={target}
            />
          ) : (
            <SignIn
              appearance={appearance}
              routing="path"
              path="/login"
              signUpUrl={"/register" + suffix}
              fallbackRedirectUrl={target}
            />
          )}
        </section>
        <Link className="link" to="/">
          Back to home
        </Link>
      </div>
    </main>
  );
};

export default Login;
