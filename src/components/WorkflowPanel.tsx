"use client";

import Link from "next/link";
import { useState } from "react";
import { APPROVAL_GROUPS, missingGroups, REQUIRED_GROUPS, STATUS_FLOW } from "@/lib/approval";
import { useAuth } from "@/lib/auth";
import { runWorkflow, WorkflowError, type WorkflowAction } from "@/lib/episodes";
import type { EpisodeDoc, EpisodeStatus } from "@/lib/types";

const STEP_LABEL: Record<EpisodeStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
  scheduled: "Scheduled",
  live: "Live",
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) + " ET";

interface Props {
  ep: EpisodeDoc;
  /** Where this panel is shown: the edit form or the approver sign-off page. */
  view: "edit" | "review";
  /** All readiness checks pass. */
  ready: boolean;
  /** Called before a workflow action, e.g. to flush unsaved edits. Return false to cancel. */
  beforeAction?: () => Promise<boolean>;
}

export function WorkflowPanel({ ep, view, ready, beforeAction }: Props) {
  const { state: auth } = useAuth();
  const me = auth.status === "allowed" ? auth : null;
  const [busy, setBusy] = useState<WorkflowAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");

  const status = ep.status;
  const missing = missingGroups(ep);
  const myGroup = me?.approvalGroup ?? null;
  const iApproved = ep.approvals.some((a) => a.email === me?.email);
  const myGroupDone = !!myGroup && ep.approvals.some((a) => a.group === myGroup);
  const canApprove = status === "in_review" && !!myGroup && !iApproved && !myGroupDone;
  const canRequestChanges = (status === "in_review" || status === "approved") && !!myGroup;
  const stepIndex = STATUS_FLOW.indexOf(status);

  async function act(action: WorkflowAction, withNote?: string) {
    setError(null);
    setBusy(action);
    try {
      if (beforeAction && !(await beforeAction())) return;
      await runWorkflow(ep.id, action, withNote);
      if (action === "request_changes") {
        setNoteOpen(false);
        setNote("");
      }
    } catch (e) {
      setError(e instanceof WorkflowError ? e.message : "That didn't go through. Try again.");
    } finally {
      setBusy(null);
    }
  }

  // Phase 2: buttons are always disabled. Phases 3–5 enable each one when canPublish() holds.
  const lockReason = status === "approved" ? "Approved. Publishing steps arrive in phases 3–5." : "Locked until Blend approves this episode.";

  return (
    <div className="rail-card wf">
      <h2>Approval</h2>
      <ol className="steps" aria-label="Status">
        {STATUS_FLOW.map((s, i) => (
          <li key={s} className={i < stepIndex ? "done" : i === stepIndex ? "current" : undefined} aria-current={i === stepIndex ? "step" : undefined}>
            {STEP_LABEL[s]}
          </li>
        ))}
      </ol>

      {ep.changes_requested && status === "draft" && (
        <div className="note" role="note">
          <b>Changes requested by {ep.changes_requested.name}</b>
          <span className="when">{when(ep.changes_requested.at)}</span>
          <p>{ep.changes_requested.note}</p>
        </div>
      )}

      <ul className="signoffs" aria-label="Sign-offs">
        {REQUIRED_GROUPS.map((g) => {
          const a = ep.approvals.find((x) => x.group === g);
          return (
            <li key={g} className={a ? "ok" : undefined}>
              <span>
                <b>{APPROVAL_GROUPS[g].label}</b>
                <small>{a ? `Approved by ${a.name}, ${when(a.approved_at)}` : status === "in_review" ? "Waiting" : "Not yet requested"}</small>
              </span>
            </li>
          );
        })}
      </ul>

      <div className="rail-actions">
        {status === "draft" && (
          <>
            <button className="btn primary" type="button" disabled={!ready || !!busy} onClick={() => act("submit")}>
              {busy === "submit" ? "Sending…" : "Send for review"}
            </button>
            {!ready && <p className="rail-hint">Finish the checklist above first. Warnings are fine.</p>}
          </>
        )}

        {canApprove && (
          <button className="btn primary" type="button" disabled={!!busy} onClick={() => act("approve")}>
            {busy === "approve" ? "Approving…" : `Approve as ${APPROVAL_GROUPS[myGroup!].label}`}
          </button>
        )}
        {status === "in_review" && myGroup && !canApprove && (
          <p className="rail-hint">{iApproved ? "You've approved. " : "Your group has signed off. "}{missing.length ? `Waiting for ${missing.map((g) => APPROVAL_GROUPS[g].label).join(" and ")}.` : ""}</p>
        )}
        {status === "in_review" && !myGroup && (
          <p className="rail-hint">Waiting for {missing.map((g) => APPROVAL_GROUPS[g].label).join(" and ")}.</p>
        )}

        {canRequestChanges && !noteOpen && (
          <button className="btn" type="button" disabled={!!busy} onClick={() => setNoteOpen(true)}>
            Request changes
          </button>
        )}
        {noteOpen && (
          <form
            className="note-form"
            onSubmit={(e) => {
              e.preventDefault();
              void act("request_changes", note);
            }}
          >
            <label className="f" style={{ marginBottom: 8 }}>
              <span className="lbl">What needs to change?</span>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} required autoFocus style={{ minHeight: 90 }} />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn primary small" type="submit" disabled={!note.trim() || !!busy}>
                {busy === "request_changes" ? "Sending…" : "Send back to draft"}
              </button>
              <button className="btn small" type="button" onClick={() => setNoteOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {(status === "in_review" || status === "approved") && view === "edit" && (
          <button
            className="btn"
            type="button"
            disabled={!!busy}
            onClick={() => {
              const msg = ep.approvals.length
                ? `Move back to draft to edit? This clears ${ep.approvals.length} approval${ep.approvals.length > 1 ? "s" : ""}, and Blend will need to approve again.`
                : "Move back to draft to edit? It will need to be sent for review again.";
              if (confirm(msg)) void act("return_to_draft");
            }}
          >
            {busy === "return_to_draft" ? "Moving…" : "Back to draft to edit"}
          </button>
        )}

        {view === "edit" ? (
          <Link className="btn" href={`/episodes/${ep.id}/review`}>
            Open sign-off page
          </Link>
        ) : (
          <Link className="btn" href={`/episodes/${ep.id}`}>
            Open episode form
          </Link>
        )}
      </div>
      {error && (
        <p className="rail-error" role="alert">
          {error}
        </p>
      )}

      <h2 style={{ marginTop: 22 }}>Publish</h2>
      <div className="rail-actions">
        <button className="btn" type="button" disabled title={lockReason}>Schedule on YouTube</button>
        <button className="btn" type="button" disabled title={lockReason}>Stage website page</button>
        <button className="btn" type="button" disabled title={lockReason}>Spotify packet</button>
        <p className="rail-hint">{lockReason}</p>
      </div>
    </div>
  );
}
