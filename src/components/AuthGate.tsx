"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { ThemeToggle } from "./ThemeToggle";

export function AuthGate({ children }: { children: ReactNode }) {
  const { state, signIn, signOut, emulatorSignIn } = useAuth();

  if (state.status === "unconfigured") {
    return (
      <div className="wrap">
        <div className="center-card">
          <h1>Firebase isn&rsquo;t set up</h1>
          <p>
            Copy <code>.env.example</code> to <code>.env.local</code>, fill in the Firebase web app config and restart the dev server. See the README.
          </p>
        </div>
      </div>
    );
  }
  if (state.status === "loading") {
    return <div className="wrap"><p className="hint" role="status">Loading…</p></div>;
  }
  if (state.status === "signed_out") {
    return (
      <div className="wrap">
        <div className="center-card">
          <h1>Evolve Publisher</h1>
          <p>Sign in with the Google account that&rsquo;s been given access.</p>
          <button className="btn primary" type="button" onClick={signIn}>Sign in with Google</button>
          {state.error && <p className="hint bad" role="alert">{state.error}</p>}
          {emulatorSignIn && (
            <form
              style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--line)" }}
              onSubmit={(e) => {
                e.preventDefault();
                const email = new FormData(e.currentTarget).get("email");
                if (typeof email === "string" && email) void emulatorSignIn(email);
              }}
            >
              <label className="f">
                <span className="lbl">Emulator sign-in <small>local development only</small></span>
                <span className="input-row">
                  <input type="text" name="email" inputMode="email" placeholder="you@8limbsinc.net" />
                  <button className="btn small" type="submit">Sign in</button>
                </span>
              </label>
            </form>
          )}
        </div>
      </div>
    );
  }
  if (state.status === "denied") {
    return (
      <div className="wrap">
        <div className="center-card">
          <h1>No access</h1>
          <p>
            {state.user.email ?? "This account"} isn&rsquo;t on the access list. Ask 8limbs to add it, then sign in again.
          </p>
          <button className="btn" type="button" onClick={signOut}>Sign out</button>
        </div>
      </div>
    );
  }

  return (
    <div className="wrap">
      <nav className="appbar" aria-label="App">
        <Link href="/" className="brand">Evolve <b>Publisher</b></Link>
        <div className="who">
          <ThemeToggle />
          <span>{state.email}</span>
          <button className="btn small ghost" type="button" onClick={signOut}>Sign out</button>
        </div>
      </nav>
      {children}
    </div>
  );
}
