// New York wall-clock time <-> UTC, using the IANA zone via Intl (no fixed
// offsets, so DST is handled by the platform's tz database).

import { TIMEZONE } from "./types";

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Wall-clock time in `tz` at `utcMs`, expressed as if it were a UTC timestamp. */
function wallAsUtcMs(utcMs: number, tz: string): number {
  const p = Object.fromEntries(formatter(tz).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

/** Offset of `tz` from UTC at `utcMs`, in ms (New York: -4h or -5h). */
function offsetMs(utcMs: number, tz: string) {
  return wallAsUtcMs(utcMs, tz) - utcMs;
}

export type LocalResolution =
  | { status: "ok"; utc: string; ambiguous: boolean }
  | { status: "nonexistent" }
  | { status: "invalid" };

/**
 * Resolve a New York wall-clock time ("YYYY-MM-DDTHH:mm[:ss]") to a UTC instant.
 * - Spring-forward gap (e.g. 02:30 on the second Sunday of March) -> "nonexistent".
 * - Fall-back overlap (e.g. 01:30 on the first Sunday of November) -> earlier
 *   instant (EDT), flagged as ambiguous.
 */
export function resolveLocal(local: string, tz: string = TIMEZONE): LocalResolution {
  const m = LOCAL_RE.exec(local);
  if (!m) return { status: "invalid" };
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  // Reject impossible dates like Feb 30 (Date.UTC would roll them over).
  const chk = new Date(wall);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) {
    return { status: "invalid" };
  }
  // Offsets in force a day either side cover both sides of any DST transition.
  const day = 86_400_000;
  const offsets = [...new Set([offsetMs(wall - day, tz), offsetMs(wall + day, tz)])];
  const candidates = offsets
    .map((o) => wall - o)
    .filter((utc) => wallAsUtcMs(utc, tz) === wall)
    .sort((a, b) => a - b);
  if (candidates.length === 0) return { status: "nonexistent" };
  return { status: "ok", utc: new Date(candidates[0]).toISOString(), ambiguous: candidates.length > 1 };
}

/** UTC ISO string for a New York wall-clock time, or null if it can't be resolved. */
export function nyLocalToUtc(local: string | null | undefined): string | null {
  if (!local) return null;
  const r = resolveLocal(local);
  return r.status === "ok" ? r.utc : null;
}

/** Compose the stored local value from separate date ("YYYY-MM-DD") and time ("HH:mm") inputs. */
export function composeLocal(date: string, time: string): string | null {
  if (!date || !time) return null;
  return `${date}T${time}:00`;
}

export function splitLocal(local: string | null): { date: string; time: string } {
  if (!local) return { date: "", time: "" };
  const [date, t = ""] = local.split("T");
  return { date, time: t.slice(0, 5) };
}

export interface SlotCheck {
  ok: boolean;
  warn: boolean;
  message: string;
  utc: string | null;
}

/** Validate the publish slot. Usual slot is Friday 08:00–10:00 New York time: warn, don't block. */
export function checkPublishSlot(local: string | null): SlotCheck {
  if (!local) return { ok: false, warn: false, message: "Pick a date and time", utc: null };
  const r = resolveLocal(local);
  if (r.status === "invalid") return { ok: false, warn: false, message: "That date or time isn't valid", utc: null };
  if (r.status === "nonexistent") {
    return { ok: false, warn: false, message: "That time doesn't exist in New York (clocks spring forward). Pick another time.", utc: null };
  }
  const { date, time } = splitLocal(local);
  const [y, mo, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const [h, mi] = time.split(":").map(Number);
  const mins = h * 60 + mi;
  const live = `Goes live ${formatUtc(r.utc)}`;
  if (r.ambiguous) {
    return { ok: true, warn: true, message: `This time happens twice when clocks fall back; using the first (EDT). ${live}.`, utc: r.utc };
  }
  if (weekday !== 5) return { ok: true, warn: true, message: `Not a Friday. The usual slot is Friday, 8–10am Eastern. ${live}.`, utc: r.utc };
  if (mins < 480 || mins > 600) return { ok: true, warn: true, message: `Outside the usual 8–10am Eastern slot. ${live}.`, utc: r.utc };
  return { ok: true, warn: false, message: `${live}.`, utc: r.utc };
}

export function formatUtc(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso)) + " UTC";
}
