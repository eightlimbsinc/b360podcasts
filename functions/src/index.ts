// Cloud Functions for Evolve Publisher.
// Status changes and approvals happen only here: Firestore rules stop the
// browser from writing status, approvals or review fields directly.

import { createHash } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { approvedContent, planTransition, stableStringify, TransitionError, type Action, type Actor } from "../../src/lib/approval";
import { FUNCTIONS_REGION } from "../../src/lib/config";
import { blankEpisode, type ApprovalGroup, type Episode } from "../../src/lib/types";

initializeApp();
const db = getFirestore();

const ACTIONS: Action[] = ["submit", "approve", "request_changes", "return_to_draft"];
const GROUPS: ApprovalGroup[] = ["content", "final"];

export function contentHash(ep: Episode): string {
  return createHash("sha256").update(stableStringify(approvedContent(ep))).digest("hex");
}

function toEpisode(data: Record<string, unknown>): Episode {
  const base = blankEpisode();
  const x = data as Partial<Episode>;
  return {
    ...base,
    ...x,
    youtube: { ...base.youtube, ...x.youtube },
    spotify: { ...base.spotify, ...x.spotify },
    website: { ...base.website, ...x.website },
    people: x.people ?? base.people,
    approvals: x.approvals ?? [],
    review_hash: x.review_hash ?? null,
    changes_requested: x.changes_requested ?? null,
  };
}

async function resolveActor(auth: { token: Record<string, unknown> } | undefined): Promise<Actor> {
  const email = typeof auth?.token.email === "string" ? auth.token.email.toLowerCase() : "";
  if (!email || auth?.token.email_verified !== true) throw new HttpsError("unauthenticated", "Sign in first.");
  const entry = await db.collection("allowlist").doc(email).get();
  if (!entry.exists) throw new HttpsError("permission-denied", "Your account isn't on the access list.");
  const data = entry.data() ?? {};
  const group = GROUPS.includes(data.approval_group) ? (data.approval_group as ApprovalGroup) : null;
  const name = (typeof data.name === "string" && data.name) || (typeof auth?.token.name === "string" && auth.token.name) || email;
  return { email, name, group };
}

export const episodeWorkflow = onCall({ region: FUNCTIONS_REGION }, async (req) => {
  const { episodeId, action, note } = (req.data ?? {}) as { episodeId?: unknown; action?: unknown; note?: unknown };
  if (typeof episodeId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(episodeId)) throw new HttpsError("invalid-argument", "Missing episode.");
  if (typeof action !== "string" || !ACTIONS.includes(action as Action)) throw new HttpsError("invalid-argument", "Unknown action.");
  if (note != null && typeof note !== "string") throw new HttpsError("invalid-argument", "Note must be text.");

  const actor = await resolveActor(req.auth);
  const ref = db.collection("episodes").doc(episodeId);

  try {
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpsError("not-found", "Episode not found.");
      const ep = toEpisode(snap.data()!);
      const hash = contentHash(ep);
      const next = planTransition(ep, action as Action, actor, { now: new Date().toISOString(), contentHash: hash, note: note ?? undefined });
      tx.update(ref, {
        status: next.status,
        approvals: next.approvals,
        review_hash: next.review_hash,
        changes_requested: next.changes_requested,
        status_changed_at: FieldValue.serverTimestamp(),
        status_changed_by: actor.email,
      });
      tx.create(ref.collection("audit").doc(), {
        at: FieldValue.serverTimestamp(),
        by: actor.email,
        action: next.audit.action,
        result: "ok",
        detail: { ...next.audit.detail, from: ep.status, to: next.status },
      });
      return { status: next.status };
    });
    logger.info("workflow", { episodeId, action, by: actor.email, status: result.status });
    return result;
  } catch (e) {
    if (e instanceof TransitionError) {
      // Record refused attempts too, so the log shows who tried what.
      await ref
        .collection("audit")
        .add({ at: FieldValue.serverTimestamp(), by: actor.email, action: `review.${action}`, result: "error", detail: { message: e.message } })
        .catch(() => undefined);
      throw new HttpsError(e.code, e.message);
    }
    if (e instanceof HttpsError) throw e;
    logger.error("workflow failed", { episodeId, action, error: (e as Error).message });
    throw new HttpsError("internal", "Something went wrong. Try again.");
  }
});
