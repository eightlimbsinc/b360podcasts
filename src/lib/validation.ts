// Validation and readiness rules, ported from reference/evolve-episode-form.html.
// Pure functions so they are unit-tested and reusable from Cloud Functions later.

import { checkPublishSlot } from "./time";
import {
  type Episode,
  type ImageRef,
  spDescription,
  spThumbnail,
  spTitle,
  ytDescription,
  ytTitle,
} from "./types";

export interface ImageSpec {
  width?: number;
  height?: number;
  maxBytes?: number;
  /** Strict: wrong dimensions block. Otherwise they warn. */
  strict?: boolean;
  label: string;
}

export const IMAGE_SPECS = {
  headshot: { width: 626, height: 770, strict: true, label: "626 × 770 px · JPG or PNG" },
  youtubeThumbnail: { width: 1280, height: 720, maxBytes: 2 * 1024 * 1024, strict: false, label: "1280 × 720 px · JPG or PNG · 2 MB max" },
  spotifyThumbnail: { label: "JPG or PNG" },
  // Website thumbnail sizes are still to be confirmed (see CLAUDE.md): format check only.
  websiteLandscape: { label: "JPG or PNG · size to be confirmed" },
  websitePortrait: { label: "JPG or PNG · size to be confirmed" },
} satisfies Record<string, ImageSpec>;

export type ImageSpecKey = keyof typeof IMAGE_SPECS;

export interface Issue {
  level: "bad" | "warn";
  message: string;
}

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png"];

export function imageIssues(meta: Pick<ImageRef, "type" | "size" | "width" | "height"> | null, spec: ImageSpec): Issue[] {
  const out: Issue[] = [];
  if (!meta) return out;
  if (!ALLOWED_IMAGE_TYPES.includes(meta.type)) out.push({ level: "bad", message: "Use JPG or PNG" });
  if (spec.maxBytes && meta.size > spec.maxBytes) {
    out.push({ level: "bad", message: `Over ${Math.round(spec.maxBytes / 1024 / 1024)} MB` });
  }
  if (spec.width && spec.height && (meta.width !== spec.width || meta.height !== spec.height)) {
    out.push({
      level: spec.strict ? "bad" : "warn",
      message: `Is ${meta.width} × ${meta.height}, needs ${spec.width} × ${spec.height}`,
    });
  }
  return out;
}

const hasBad = (i: Issue[]) => i.some((x) => x.level === "bad");
const hasWarn = (i: Issue[]) => i.some((x) => x.level === "warn");

export const utf8Bytes = (s: string) => new TextEncoder().encode(s || "").length;
export const hasAngleBrackets = (s: string) => /[<>]/.test(s);

export const YT_TITLE_MAX = 100;
export const YT_DESCRIPTION_MAX_BYTES = 5000;

export function slugIssue(slug: string): string | null {
  if (!slug) return null;
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? null : "Use lowercase letters, numbers and single hyphens";
}

export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface Check {
  label: string;
  ok: boolean;
  warn?: boolean;
}

export type Destination = "YouTube" | "Spotify" | "Website";

export interface Readiness {
  slot: ReturnType<typeof checkPublishSlot>;
  groups: { name: Destination; checks: Check[] }[];
  /** All checks pass (warnings allowed). */
  ready: boolean;
}

export function readiness(ep: Episode): Readiness {
  const slot = checkPublishSlot(ep.publish_at_local);
  const yTitle = ytTitle(ep);
  const yDesc = ytDescription(ep);
  const ytThumbIssues = imageIssues(ep.youtube.thumbnail, IMAGE_SPECS.youtubeThumbnail);
  const youtube: Check[] = [
    { label: `Title, ${YT_TITLE_MAX} characters max, no < or >`, ok: !!yTitle && [...yTitle].length <= YT_TITLE_MAX && !hasAngleBrackets(yTitle) },
    { label: "Description, 5,000 bytes max, no < or >", ok: !!yDesc.trim() && utf8Bytes(yDesc) <= YT_DESCRIPTION_MAX_BYTES && !hasAngleBrackets(yDesc) },
    { label: "Publish date and time", ok: slot.ok, warn: slot.warn },
    { label: "Final MP4 link", ok: !!ep.youtube.video_file.trim() },
    { label: "Thumbnail, JPG or PNG, 2 MB max", ok: !!ep.youtube.thumbnail && !hasBad(ytThumbIssues), warn: !!ep.youtube.thumbnail && hasWarn(ytThumbIssues) },
  ];

  const spThumb = spThumbnail(ep);
  const spotify: Check[] = [
    { label: "Title", ok: !!spTitle(ep) },
    { label: "Description", ok: !!spDescription(ep).trim() },
    { label: "Publish date and time", ok: slot.ok, warn: slot.warn },
    { label: "Final MP3 link", ok: !!ep.spotify.audio_file.trim() },
    { label: "Thumbnail", ok: !!spThumb && !hasBad(imageIssues(spThumb, IMAGE_SPECS.spotifyThumbnail)) },
  ];

  const hosts = ep.people.filter((p) => p.role === "host");
  const guests = ep.people.filter((p) => p.role === "guest");
  const named = (ps: typeof hosts) => ps.length > 0 && ps.every((p) => p.name.trim() && p.bio.trim());
  const headshotsOk = (ps: typeof hosts) =>
    ps.length > 0 && ps.every((p) => p.headshot && imageIssues(p.headshot, IMAGE_SPECS.headshot).length === 0);
  const many = guests.length > 1;
  const website: Check[] = [
    { label: "Speaker named with bio", ok: named(hosts) },
    { label: "Speaker headshot at 626 × 770", ok: headshotsOk(hosts) },
    { label: many ? `All ${guests.length} guests named with bios` : "Guest named with bio", ok: named(guests) },
    { label: many ? "All guest headshots at 626 × 770" : "Guest headshot at 626 × 770", ok: headshotsOk(guests) },
    { label: "Slug", ok: !!ep.slug && !slugIssue(ep.slug) },
    { label: "Landscape thumbnail", ok: !!ep.website.thumbnail_landscape && !hasBad(imageIssues(ep.website.thumbnail_landscape, IMAGE_SPECS.websiteLandscape)) },
    { label: "Portrait thumbnail", ok: !!ep.website.thumbnail_portrait && !hasBad(imageIssues(ep.website.thumbnail_portrait, IMAGE_SPECS.websitePortrait)) },
  ];

  const groups: Readiness["groups"] = [
    { name: "YouTube", checks: youtube },
    { name: "Spotify", checks: spotify },
    { name: "Website", checks: website },
  ];
  return { slot, groups, ready: groups.every((g) => g.checks.every((c) => c.ok)) };
}
