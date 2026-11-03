"use client";

import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut as fbSignOut, type User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ApprovalGroup } from "./types";
import { auth, db, firebaseConfigured, googleProvider, useEmulators } from "./firebase/client";

type AuthState =
  | { status: "unconfigured" }
  | { status: "loading" }
  | { status: "signed_out"; error?: string }
  | { status: "denied"; user: User }
  | { status: "allowed"; user: User; email: string; name: string; approvalGroup: ApprovalGroup | null };

interface AuthApi {
  state: AuthState;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Emulator only: sign in as any email without the Google popup. */
  emulatorSignIn?: (email: string) => Promise<void>;
}
const Ctx = createContext<AuthApi | null>(null);

/**
 * Google sign-in, restricted to emails listed in Firestore `allowlist/{email}`.
 * The same allowlist is enforced server-side by Firestore and Storage rules;
 * this check only decides what the UI shows.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(firebaseConfigured ? { status: "loading" } : { status: "unconfigured" });

  useEffect(() => {
    if (!firebaseConfigured) return;
    return onAuthStateChanged(auth(), async (user) => {
      if (!user) return setState({ status: "signed_out" });
      const email = (user.email ?? "").toLowerCase();
      if (!email || !user.emailVerified) return setState({ status: "denied", user });
      try {
        const snap = await getDoc(doc(db(), "allowlist", email));
        if (!snap.exists()) return setState({ status: "denied", user });
        const d = snap.data();
        const approvalGroup = d.approval_group === "content" || d.approval_group === "final" ? d.approval_group : null;
        setState({ status: "allowed", user, email, name: d.name || user.displayName || email, approvalGroup });
      } catch {
        // Rules deny reading another email's entry; treat any failure as not allowed.
        setState({ status: "denied", user });
      }
    });
  }, []);

  const signIn = async () => {
    try {
      await signInWithPopup(auth(), googleProvider());
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        setState({ status: "signed_out", error: "Sign-in didn't complete. Try again." });
      }
    }
  };
  const signOut = () => fbSignOut(auth());

  // The Auth emulator accepts an unsigned Google ID token; production never takes this path.
  const emulatorSignIn = useEmulators
    ? async (email: string) => {
        const token = JSON.stringify({ sub: email, email, email_verified: true });
        await signInWithCredential(auth(), GoogleAuthProvider.credential(token));
      }
    : undefined;

  return <Ctx.Provider value={{ state, signIn, signOut, emulatorSignIn }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
