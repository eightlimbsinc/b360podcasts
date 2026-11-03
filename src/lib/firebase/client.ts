"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";
import { FUNCTIONS_REGION } from "../config";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** Local development against `npm run emulators` (no real Firebase project needed). */
export const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "true";
if (useEmulators) {
  config.apiKey ||= "demo-key";
  config.projectId ||= "demo-evolve";
  config.appId ||= "demo-app";
  config.authDomain ||= "demo-evolve.firebaseapp.com";
  config.storageBucket ||= "demo-evolve.appspot.com";
}

export const firebaseConfigured = Boolean(config.apiKey && config.projectId && config.appId);

let app: FirebaseApp | undefined;
function firebaseApp() {
  if (!firebaseConfigured) throw new Error("Firebase is not configured. Copy .env.example to .env.local and fill it in.");
  if (!app) {
    app = getApps().length ? getApp() : initializeApp(config);
    if (useEmulators) {
      connectAuthEmulator(getAuth(app), "http://127.0.0.1:9099", { disableWarnings: true });
      connectFirestoreEmulator(getFirestore(app), "127.0.0.1", 8080);
      connectStorageEmulator(getStorage(app), "127.0.0.1", 9199);
      connectFunctionsEmulator(getFunctions(app, FUNCTIONS_REGION), "127.0.0.1", 5001);
    }
  }
  return app;
}

export const auth = () => getAuth(firebaseApp());
export const db = () => getFirestore(firebaseApp());
export const storage = () => getStorage(firebaseApp());
export const functions = () => getFunctions(firebaseApp(), FUNCTIONS_REGION);

export const googleProvider = () => {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account" });
  return p;
};
