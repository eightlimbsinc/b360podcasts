// Security rules tests. Run with `npm run test:rules` (starts the emulators).
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, updateDoc, addDoc, collection, serverTimestamp } from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let env: RulesTestEnvironment;
const ALLOWED = "raffy@8limbsinc.net";
const OTHER = "stranger@example.com";

const asUser = (email: string, verified = true) => env.authenticatedContext(email, { email, email_verified: verified });

const draft = (by: string) => ({
  title: "Ep", status: "draft", approvals: [], people: [],
  created_by: by, updated_by: by, created_at: serverTimestamp(), updated_at: serverTimestamp(),
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-evolve",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
    storage: { rules: readFileSync("storage.rules", "utf8"), host: "127.0.0.1", port: 9199 },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "allowlist", ALLOWED), { name: "Raffy" });
    await setDoc(doc(ctx.firestore(), "episodes", "existing"), draft(ALLOWED));
    await setDoc(doc(ctx.firestore(), "episodes", "inreview"), { ...draft(ALLOWED), status: "in_review", review_hash: "h" });
    await setDoc(doc(ctx.firestore(), "episodes", "approved"), { ...draft(ALLOWED), status: "approved", review_hash: "h" });
  });
});

describe("allowlist", () => {
  it("users can read only their own entry and never write", async () => {
    await assertSucceeds(getDoc(doc(asUser(ALLOWED).firestore(), "allowlist", ALLOWED)));
    await assertFails(getDoc(doc(asUser(OTHER).firestore(), "allowlist", ALLOWED)));
    await assertFails(setDoc(doc(asUser(OTHER).firestore(), "allowlist", OTHER), {}));
    await assertFails(setDoc(doc(asUser(ALLOWED).firestore(), "allowlist", OTHER), {}));
  });
});

describe("episodes", () => {
  it("allowlisted users can read and create drafts", async () => {
    const db = asUser(ALLOWED).firestore();
    await assertSucceeds(getDoc(doc(db, "episodes", "existing")));
    await assertSucceeds(setDoc(doc(db, "episodes", "new1"), draft(ALLOWED)));
  });
  it("matches the allowlist case-insensitively", async () => {
    await assertSucceeds(getDoc(doc(asUser("Raffy@8limbsinc.net").firestore(), "episodes", "existing")));
  });
  it("blocks users who aren't on the allowlist, signed out, or unverified", async () => {
    await assertFails(getDoc(doc(asUser(OTHER).firestore(), "episodes", "existing")));
    await assertFails(setDoc(doc(asUser(OTHER).firestore(), "episodes", "x"), draft(OTHER)));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "episodes", "existing")));
    await assertFails(getDoc(doc(asUser(ALLOWED, false).firestore(), "episodes", "existing")));
  });
  it("can't create an episode that's already approved or attributed to someone else", async () => {
    const db = asUser(ALLOWED).firestore();
    await assertFails(setDoc(doc(db, "episodes", "a"), { ...draft(ALLOWED), status: "approved" }));
    await assertFails(setDoc(doc(db, "episodes", "b"), { ...draft(ALLOWED), approvals: [{ name: "x" }] }));
    await assertFails(setDoc(doc(db, "episodes", "c"), draft("someone@else.com")));
  });
  it("can edit fields but not status, approvals or authorship", async () => {
    const ref_ = doc(asUser(ALLOWED).firestore(), "episodes", "existing");
    await assertSucceeds(updateDoc(ref_, { title: "New", updated_by: ALLOWED }));
    await assertFails(updateDoc(ref_, { status: "approved", updated_by: ALLOWED }));
    await assertFails(updateDoc(ref_, { approvals: [{ name: "me" }], updated_by: ALLOWED }));
    await assertFails(updateDoc(ref_, { created_by: "x", updated_by: ALLOWED }));
    await assertFails(updateDoc(ref_, { title: "Spoofed", updated_by: "x@y.com" }));
  });
  it("can't write review fields directly", async () => {
    const db = asUser(ALLOWED).firestore();
    const ref_ = doc(db, "episodes", "existing");
    await assertFails(updateDoc(ref_, { review_hash: "forged", updated_by: ALLOWED }));
    await assertFails(updateDoc(ref_, { changes_requested: null, updated_by: ALLOWED }));
    await assertFails(updateDoc(ref_, { status_changed_by: ALLOWED, updated_by: ALLOWED }));
    await assertFails(setDoc(doc(db, "episodes", "d"), { ...draft(ALLOWED), review_hash: "forged" }));
  });
  it("locks content once the episode is in review or approved", async () => {
    const db = asUser(ALLOWED).firestore();
    await assertFails(updateDoc(doc(db, "episodes", "inreview"), { title: "Sneaky edit", updated_by: ALLOWED }));
    await assertFails(updateDoc(doc(db, "episodes", "approved"), { title: "Sneaky edit", updated_by: ALLOWED }));
    await assertSucceeds(getDoc(doc(db, "episodes", "approved")));
  });
  it("can't delete episodes", async () => {
    await assertFails(deleteDoc(doc(asUser(ALLOWED).firestore(), "episodes", "existing")));
  });
  it("audit log is append-only and attributed", async () => {
    const db = asUser(ALLOWED).firestore();
    const col = collection(db, "episodes", "existing", "audit");
    const entry = await assertSucceeds(addDoc(col, { by: ALLOWED, action: "x", result: "ok", at: serverTimestamp() }));
    await assertFails(addDoc(col, { by: "x@y.com", action: "x", result: "ok" }));
    await assertFails(updateDoc(entry, { result: "error" }));
    await assertFails(deleteDoc(entry));
  });
});

describe("storage", () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  it("allowlisted users can upload JPG/PNG images", async () => {
    const st = asUser(ALLOWED).storage();
    await assertSucceeds(uploadBytes(ref(st, "episodes/e1/images/a.png"), png, { contentType: "image/png" }));
    await assertSucceeds(uploadBytes(ref(st, "episodes/e1/images/a.jpg"), png, { contentType: "image/jpeg" }));
  });
  it("rejects other formats, oversized files, overwrites and outsiders", async () => {
    const st = asUser(ALLOWED).storage();
    await assertFails(uploadBytes(ref(st, "episodes/e1/images/a.webp"), png, { contentType: "image/webp" }));
    await assertFails(uploadBytes(ref(st, "episodes/e1/images/big.png"), new Uint8Array(10 * 1024 * 1024 + 1), { contentType: "image/png" }));
    await assertSucceeds(uploadBytes(ref(st, "episodes/e1/images/once.png"), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st, "episodes/e1/images/once.png"), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(asUser(OTHER).storage(), "episodes/e1/images/b.png"), png, { contentType: "image/png" }));
    await assertFails(uploadBytes(ref(st, "elsewhere/b.png"), png, { contentType: "image/png" }));
  });
});
