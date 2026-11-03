// Approval workflow: draft -> in_review -> approved (-> scheduled -> live in later phases).
// Pure logic shared by the Cloud Functions (which enforce it) and the UI (which explains it).

import type { Approval, ApprovalGroup, ChangeRequest, Episode, EpisodeStatus } from "./types";
import { readiness } from "./validation";

export const APPROVAL_GROUPS: Record<ApprovalGroup, { label: string; description: string }> = {
  content: { label: "Emma or Mel", description: "Blend marketing sign-off" },
  final: { label: "Caroline", description: "Final Blend sign-off" },
};
export const REQUIRED_GROUPS = Object.keys(APPROVAL_GROUPS) as ApprovalGroup[];

export const STATUS_FLOW: EpisodeStatus[] = ["draft", "in_review", "approved", "scheduled", "live"];

export type Action = "submit" | "approve" | "request_changes" | "return_to_draft";

export interface Actor {
  email: string;
  name: string;
  /** Approval group from the allowlist entry, or null for non-approvers. */
  group: ApprovalGroup | null;
}

export class TransitionError extends Error {
  constructor(
    public code: "failed-precondition" | "permission-denied" | "invalid-argument",
    message: string,
  ) {
    super(message);
  }
}

/** The fields an approval covers. Platform results written after approval are excluded. */
export function approvedContent(ep: Episode) {
  const { video_id: _v, scheduled_url: _ys, live_url: _yl, ...youtube } = ep.youtube;
  const { scheduled_url: _ss, live_url: _sl, ...spotify } = ep.spotify;
  const { cms_item_id: _c, page_url: _p, ...website } = ep.website;
  return {
    episode_number: ep.episode_number,
    slug: ep.slug,
    title: ep.title,
    description: ep.description,
    publish_at_local: ep.publish_at_local,
    timezone: ep.timezone,
    people: ep.people,
    youtube,
    spotify,
    website,
  };
}

/** Deterministic JSON (sorted keys) so the same content always hashes the same. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(",")}}`;
}

export const approvedGroups = (ep: Pick<Episode, "approvals">) => new Set(ep.approvals.map((a) => a.group));
export const missingGroups = (ep: Pick<Episode, "approvals">) => REQUIRED_GROUPS.filter((g) => !approvedGroups(ep).has(g));

/**
 * Publishing gate for phases 3–5: approved, every group signed off, and every
 * approval covers exactly the content as it is now.
 */
export function canPublish(ep: Episode, currentHash: string): boolean {
  return (
    ep.status === "approved" &&
    missingGroups(ep).length === 0 &&
    ep.approvals.every((a) => a.content_hash === currentHash)
  );
}

export interface TransitionResult {
  status: EpisodeStatus;
  approvals: Approval[];
  review_hash: string | null;
  changes_requested: ChangeRequest | null;
  audit: { action: string; detail: Record<string, unknown> };
}

/** Work out the next state, or throw a TransitionError explaining why not. */
export function planTransition(
  ep: Episode,
  action: Action,
  actor: Actor,
  opts: { now: string; contentHash: string; note?: string },
): TransitionResult {
  const { now, contentHash } = opts;
  const keep = { approvals: ep.approvals, review_hash: ep.review_hash, changes_requested: ep.changes_requested };

  switch (action) {
    case "submit": {
      if (ep.status !== "draft") throw new TransitionError("failed-precondition", "Only drafts can be sent for review.");
      const r = readiness(ep);
      if (!r.ready) {
        const missing = r.groups.flatMap((g) => g.checks.filter((c) => !c.ok).map((c) => `${g.name}: ${c.label}`));
        throw new TransitionError("failed-precondition", `Finish these first: ${missing.join("; ")}`);
      }
      return {
        status: "in_review",
        approvals: [],
        review_hash: contentHash,
        changes_requested: null,
        audit: { action: "review.submitted", detail: { content_hash: contentHash } },
      };
    }

    case "approve": {
      if (ep.status !== "in_review") throw new TransitionError("failed-precondition", "This episode isn't waiting for approval.");
      if (!actor.group) throw new TransitionError("permission-denied", "You're not set up as an approver.");
      if (ep.review_hash !== contentHash) {
        throw new TransitionError("failed-precondition", "The episode changed after it was sent for review. Send it for review again.");
      }
      if (ep.approvals.some((a) => a.email === actor.email)) throw new TransitionError("failed-precondition", "You've already approved this episode.");
      const existing = ep.approvals.find((a) => a.group === actor.group);
      if (existing) throw new TransitionError("failed-precondition", `${existing.name} has already given the ${APPROVAL_GROUPS[actor.group].label} sign-off.`);
      const approvals = [...ep.approvals, { name: actor.name, email: actor.email, group: actor.group, approved_at: now, content_hash: contentHash }];
      const done = missingGroups({ approvals }).length === 0;
      return {
        ...keep,
        status: done ? "approved" : "in_review",
        approvals,
        audit: { action: done ? "review.approved" : "review.signed_off", detail: { group: actor.group, content_hash: contentHash } },
      };
    }

    case "request_changes": {
      if (ep.status !== "in_review" && ep.status !== "approved") {
        throw new TransitionError("failed-precondition", "Changes can only be requested while the episode is in review or approved.");
      }
      if (!actor.group) throw new TransitionError("permission-denied", "Only approvers can request changes.");
      const note = (opts.note ?? "").trim();
      if (!note) throw new TransitionError("invalid-argument", "Say what needs to change.");
      if (note.length > 2000) throw new TransitionError("invalid-argument", "Keep the note under 2,000 characters.");
      return {
        status: "draft",
        approvals: [],
        review_hash: null,
        changes_requested: { name: actor.name, email: actor.email, note, at: now },
        audit: { action: "review.changes_requested", detail: { note } },
      };
    }

    case "return_to_draft": {
      if (ep.status !== "in_review" && ep.status !== "approved") {
        throw new TransitionError("failed-precondition", "Only episodes in review or approved can go back to draft.");
      }
      return {
        status: "draft",
        approvals: [],
        review_hash: null,
        changes_requested: ep.changes_requested,
        audit: { action: "review.returned_to_draft", detail: { previous_status: ep.status, cleared_approvals: ep.approvals.length } },
      };
    }
  }
}
