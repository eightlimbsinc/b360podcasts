import { describe, expect, it } from "vitest";
import { checkPublishSlot, composeLocal, nyLocalToUtc, resolveLocal, splitLocal } from "./time";

// 2026 DST in New York: starts Sun 8 Mar 02:00 -> 03:00, ends Sun 1 Nov 02:00 -> 01:00.
describe("nyLocalToUtc", () => {
  it("converts winter (EST, UTC-5) and summer (EDT, UTC-4) times", () => {
    expect(nyLocalToUtc("2026-01-09T08:00:00")).toBe("2026-01-09T13:00:00.000Z");
    expect(nyLocalToUtc("2026-07-10T08:00:00")).toBe("2026-07-10T12:00:00.000Z");
    expect(nyLocalToUtc("2026-11-13T08:00")).toBe("2026-11-13T13:00:00.000Z");
  });

  it("handles the March change (spring forward)", () => {
    expect(nyLocalToUtc("2026-03-06T08:00:00")).toBe("2026-03-06T13:00:00.000Z"); // Friday before
    expect(nyLocalToUtc("2026-03-13T08:00:00")).toBe("2026-03-13T12:00:00.000Z"); // Friday after
    expect(nyLocalToUtc("2026-03-08T01:59:00")).toBe("2026-03-08T06:59:00.000Z");
    expect(nyLocalToUtc("2026-03-08T03:00:00")).toBe("2026-03-08T07:00:00.000Z");
  });

  it("rejects times skipped by spring forward", () => {
    expect(resolveLocal("2026-03-08T02:30:00")).toEqual({ status: "nonexistent" });
    expect(resolveLocal("2026-03-08T02:00:00")).toEqual({ status: "nonexistent" });
    expect(nyLocalToUtc("2026-03-08T02:30:00")).toBeNull();
  });

  it("handles the November change (fall back)", () => {
    expect(nyLocalToUtc("2026-10-30T08:00:00")).toBe("2026-10-30T12:00:00.000Z"); // Friday before
    expect(nyLocalToUtc("2026-11-06T08:00:00")).toBe("2026-11-06T13:00:00.000Z"); // Friday after
    expect(nyLocalToUtc("2026-11-01T00:59:00")).toBe("2026-11-01T04:59:00.000Z");
    expect(nyLocalToUtc("2026-11-01T02:00:00")).toBe("2026-11-01T07:00:00.000Z");
  });

  it("resolves the repeated fall-back hour to the first (EDT) instant and flags it", () => {
    expect(resolveLocal("2026-11-01T01:30:00")).toEqual({ status: "ok", utc: "2026-11-01T05:30:00.000Z", ambiguous: true });
  });

  it("works for other years' transitions (2027: 14 Mar, 7 Nov)", () => {
    expect(resolveLocal("2027-03-14T02:15")).toEqual({ status: "nonexistent" });
    expect(nyLocalToUtc("2027-03-12T08:00")).toBe("2027-03-12T13:00:00.000Z");
    expect(nyLocalToUtc("2027-03-19T08:00")).toBe("2027-03-19T12:00:00.000Z");
    expect(nyLocalToUtc("2027-11-12T08:00")).toBe("2027-11-12T13:00:00.000Z");
  });

  it("rejects malformed and impossible input", () => {
    expect(resolveLocal("2026-02-30T08:00").status).toBe("invalid");
    expect(resolveLocal("2026-01-01T24:00").status).toBe("invalid");
    expect(resolveLocal("next friday").status).toBe("invalid");
    expect(nyLocalToUtc(null)).toBeNull();
  });
});

describe("compose/split", () => {
  it("round-trips", () => {
    expect(composeLocal("2026-11-13", "08:00")).toBe("2026-11-13T08:00:00");
    expect(splitLocal("2026-11-13T08:00:00")).toEqual({ date: "2026-11-13", time: "08:00" });
    expect(composeLocal("", "08:00")).toBeNull();
  });
});

describe("checkPublishSlot", () => {
  it("accepts Friday 8–10am without warning", () => {
    for (const t of ["08:00", "09:15", "10:00"]) {
      const r = checkPublishSlot(`2026-11-13T${t}:00`);
      expect(r).toMatchObject({ ok: true, warn: false });
    }
    expect(checkPublishSlot("2026-11-13T08:00:00").message).toContain("13:00 UTC");
  });
  it("warns but doesn't block outside the usual slot", () => {
    expect(checkPublishSlot("2026-11-12T08:00:00")).toMatchObject({ ok: true, warn: true });
    expect(checkPublishSlot("2026-11-13T10:30:00")).toMatchObject({ ok: true, warn: true });
    expect(checkPublishSlot("2026-11-13T07:59:00")).toMatchObject({ ok: true, warn: true });
  });
  it("blocks missing and nonexistent times", () => {
    expect(checkPublishSlot(null).ok).toBe(false);
    expect(checkPublishSlot("2026-03-08T02:30:00").ok).toBe(false);
  });
});
