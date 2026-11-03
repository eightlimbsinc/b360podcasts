import { describe, expect, it } from "vitest";
import { approvedContent, canPublish, missingGroups, planTransition, stableStringify, TransitionError, type Actor } from "./approval";
import { blankEpisode, type Episode, type ImageRef } from "./types";

const img = (w: number, h: number): ImageRef => ({ path: "p", name: "x.png", type: "image/png", size: 1000, width: w, height: h });
function ready(): Episode {
  const e = blankEpisode();
  Object.assign(e, { slug: "ep-15", title: "Ep 15", description: "Notes", publish_at_local: "2026-11-13T08:00:00" });
  e.youtube.video_file = "https://x/v";
  e.youtube.thumbnail = img(1280, 720);
  e.spotify.audio_file = "https://x/a";
  e.website.thumbnail_landscape = img(1, 1);
  e.website.thumbnail_portrait = img(1, 1);
  e.people = e.people.map((p) => ({ ...p, name: "N", bio: "B", headshot: img(626, 770) }));
  return e;
}
const now = "2026-11-10T15:00:00.000Z";
const H = "hash-1";
const raffy: Actor = { email: "raffy@8limbsinc.net", name: "Raffy", group: null };
const emma: Actor = { email: "emma@blend360.com", name: "Emma", group: "content" };
const mel: Actor = { email: "mel@blend360.com", name: "Mel", group: "content" };
const caroline: Actor = { email: "caroline@blend360.com", name: "Caroline", group: "final" };

const apply = (e: Episode, r: ReturnType<typeof planTransition>): Episode => ({ ...e, ...r });
const run = (e: Episode, action: Parameters<typeof planTransition>[1], actor: Actor, extra: { note?: string; contentHash?: string } = {}) =>
  apply(e, planTransition(e, action, actor, { now, contentHash: extra.contentHash ?? H, note: extra.note }));
const fails = (fn: () => unknown, re: RegExp) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(TransitionError);
    expect((e as Error).message).toMatch(re);
    return;
  }
  throw new Error("expected a TransitionError");
};

describe("submit for review", () => {
  it("moves a ready draft to in_review and records the content hash", () => {
    const e = run(ready(), "submit", raffy);
    expect(e.status).toBe("in_review");
    expect(e.review_hash).toBe(H);
    expect(e.approvals).toEqual([]);
  });
  it("refuses an incomplete draft and lists what's missing", () => {
    fails(() => run(blankEpisode(), "submit", raffy), /Finish these first: YouTube: Title/);
  });
  it("only works from draft", () => {
    fails(() => run(run(ready(), "submit", raffy), "submit", raffy), /Only drafts/);
  });
  it("clears an earlier change request", () => {
    const e = { ...ready(), changes_requested: { name: "Emma", email: emma.email, note: "fix", at: now } };
    expect(run(e, "submit", raffy).changes_requested).toBeNull();
  });
});

describe("approve", () => {
  const inReview = () => run(ready(), "submit", raffy);

  it("needs Emma or Mel plus Caroline, in either order", () => {
    let e = run(inReview(), "approve", emma);
    expect(e.status).toBe("in_review");
    expect(missingGroups(e)).toEqual(["final"]);
    e = run(e, "approve", caroline);
    expect(e.status).toBe("approved");
    expect(e.approvals.map((a) => [a.name, a.group, a.approved_at, a.content_hash])).toEqual([
      ["Emma", "content", now, H],
      ["Caroline", "final", now, H],
    ]);

    const e2 = run(run(inReview(), "approve", caroline), "approve", mel);
    expect(e2.status).toBe("approved");
  });
  it("Emma and Mel together don't count as full approval", () => {
    const e = run(inReview(), "approve", emma);
    fails(() => run(e, "approve", mel), /Emma has already given the Emma or Mel sign-off/);
  });
  it("blocks non-approvers and double approval", () => {
    fails(() => run(inReview(), "approve", raffy), /not set up as an approver/);
    fails(() => run(run(inReview(), "approve", emma), "approve", emma), /already approved/);
  });
  it("blocks approval when content changed since submission", () => {
    fails(() => run(inReview(), "approve", emma, { contentHash: "different" }), /changed after it was sent/);
  });
  it("blocks approval of drafts", () => {
    fails(() => run(ready(), "approve", emma), /isn't waiting for approval/);
  });
});

describe("request changes and return to draft", () => {
  const approved = () => run(run(run(ready(), "submit", raffy), "approve", emma), "approve", caroline);

  it("approvers can send it back with a note; approvals are cleared", () => {
    const e = run(approved(), "request_changes", caroline, { note: "  Fix the guest title  " });
    expect(e.status).toBe("draft");
    expect(e.approvals).toEqual([]);
    expect(e.review_hash).toBeNull();
    expect(e.changes_requested).toEqual({ name: "Caroline", email: caroline.email, note: "Fix the guest title", at: now });
  });
  it("needs a note and an approver", () => {
    fails(() => run(approved(), "request_changes", caroline, { note: " " }), /Say what needs to change/);
    fails(() => run(approved(), "request_changes", raffy, { note: "x" }), /Only approvers/);
  });
  it("anyone can pull it back to draft to edit; approvals are cleared", () => {
    const e = run(approved(), "return_to_draft", raffy);
    expect(e.status).toBe("draft");
    expect(e.approvals).toEqual([]);
    fails(() => run(e, "return_to_draft", raffy), /Only episodes in review or approved/);
  });
});

describe("canPublish", () => {
  it("only when approved by every group for the current content", () => {
    const sub = run(ready(), "submit", raffy);
    const half = run(sub, "approve", emma);
    const full = run(half, "approve", caroline);
    expect(canPublish(sub, H)).toBe(false);
    expect(canPublish(half, H)).toBe(false);
    expect(canPublish(full, H)).toBe(true);
    expect(canPublish(full, "edited-later")).toBe(false);
  });
});

describe("content hashing", () => {
  it("is key-order independent and ignores platform results written after approval", () => {
    expect(stableStringify({ b: 1, a: [{ d: 2, c: null }] })).toBe(stableStringify({ a: [{ c: null, d: 2 }], b: 1 }));
    const a = ready();
    const b = structuredClone(a);
    b.youtube.video_id = "abc";
    b.youtube.scheduled_url = "https://youtu.be/abc";
    b.website.cms_item_id = "w1";
    b.status = "approved";
    expect(stableStringify(approvedContent(a))).toBe(stableStringify(approvedContent(b)));
    b.title = "Changed";
    expect(stableStringify(approvedContent(a))).not.toBe(stableStringify(approvedContent(b)));
  });
});
