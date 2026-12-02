import { describe, expect, it } from "vitest";
import { blankEpisode, blankPerson, type Episode, type ImageRef } from "./types";
import { IMAGE_SPECS, imageIssues, readiness, slugIssue, slugify, utf8Bytes } from "./validation";

const img = (w: number, h: number, extra: Partial<ImageRef> = {}): ImageRef => ({
  path: "p", name: "x.png", type: "image/png", size: 100_000, width: w, height: h, ...extra,
});

function filled(): Episode {
  const e = blankEpisode();
  e.slug = "operationalizing-marketing-orgs";
  e.title = "Operationalizing Marketing Orgs";
  e.description = "Show notes";
  e.publish_at_local = "2026-11-13T08:00:00";
  e.youtube.video_file = "https://drive.google.com/x";
  e.youtube.thumbnail = img(1280, 720);
  e.spotify.audio_file = "https://drive.google.com/y";
  e.website.thumbnail_landscape = img(1600, 900);
  e.website.thumbnail_portrait = img(900, 1600);
  e.people = e.people.map((p) => ({ ...p, name: "N", bio: "B", headshot: img(626, 770) }));
  return e;
}
const check = (e: Episode, group: string, label: RegExp) =>
  readiness(e).groups.find((g) => g.name === group)!.checks.find((c) => label.test(c.label))!;

describe("imageIssues", () => {
  it("headshots accept any size but must be JPG or PNG", () => {
    expect(imageIssues(img(626, 770), IMAGE_SPECS.headshot)).toEqual([]);
    expect(imageIssues(img(600, 800), IMAGE_SPECS.headshot)).toEqual([]);
    expect(imageIssues(img(3000, 2000), IMAGE_SPECS.headshot)).toEqual([]);
    expect(imageIssues(img(626, 770, { type: "image/webp" }), IMAGE_SPECS.headshot)).toEqual([{ level: "bad", message: "Use JPG or PNG" }]);
  });
  it("YouTube thumbnail dimensions only warn, but size and format block", () => {
    expect(imageIssues(img(1920, 1080), IMAGE_SPECS.youtubeThumbnail)).toEqual([{ level: "warn", message: "Is 1920 × 1080, needs 1280 × 720" }]);
    expect(imageIssues(img(1280, 720, { size: 2 * 1024 * 1024 + 1 }), IMAGE_SPECS.youtubeThumbnail)[0].level).toBe("bad");
    expect(imageIssues(img(1280, 720, { size: 2 * 1024 * 1024 }), IMAGE_SPECS.youtubeThumbnail)).toEqual([]);
    expect(imageIssues(img(1280, 720, { type: "image/webp" }), IMAGE_SPECS.youtubeThumbnail)[0]).toEqual({ level: "bad", message: "Use JPG or PNG" });
  });
  it("website thumbnails check format only until sizes are confirmed", () => {
    expect(imageIssues(img(10, 10), IMAGE_SPECS.websiteLandscape)).toEqual([]);
  });
});

describe("readiness", () => {
  it("a complete episode is ready", () => {
    const r = readiness(filled());
    expect(r.ready).toBe(true);
    expect(r.groups.flatMap((g) => g.checks).some((c) => c.warn)).toBe(false);
  });
  it("blank episode is not ready", () => {
    expect(readiness(blankEpisode()).ready).toBe(false);
  });
  it("YouTube title limit is 100 characters and uses the override", () => {
    const e = filled();
    e.youtube.title_override = "a".repeat(100);
    expect(check(e, "YouTube", /^Title/).ok).toBe(true);
    e.youtube.title_override = "a".repeat(101);
    expect(check(e, "YouTube", /^Title/).ok).toBe(false);
  });
  it("YouTube rejects < and > in title and description", () => {
    const e = filled();
    e.title = "A <b> title";
    expect(check(e, "YouTube", /^Title/).ok).toBe(false);
    e.title = "ok";
    e.description = "x > y";
    expect(check(e, "YouTube", /^Description/).ok).toBe(false);
  });
  it("YouTube description limit counts UTF-8 bytes, not characters", () => {
    const e = filled();
    e.description = "é".repeat(2500); // 5,000 bytes
    expect(utf8Bytes(e.description)).toBe(5000);
    expect(check(e, "YouTube", /^Description/).ok).toBe(true);
    e.description += "é";
    expect(check(e, "YouTube", /^Description/).ok).toBe(false);
  });
  it("oversized YouTube thumbnail passes with a warning", () => {
    const e = filled();
    e.youtube.thumbnail = img(1920, 1080);
    expect(check(e, "YouTube", /^Thumbnail/)).toMatchObject({ ok: true, warn: true });
  });
  it("Spotify uses the YouTube thumbnail unless told otherwise", () => {
    const e = filled();
    expect(check(e, "Spotify", /^Thumbnail/).ok).toBe(true);
    e.spotify.use_youtube_thumbnail = false;
    expect(check(e, "Spotify", /^Thumbnail/).ok).toBe(false);
  });
  it("supports multiple guests and requires every one to be complete", () => {
    const e = filled();
    e.people.push({ ...blankPerson("guest"), name: "Second" });
    expect(check(e, "Website", /guests named/).label).toBe("All 2 guests named with bios");
    expect(check(e, "Website", /guests named/).ok).toBe(false);
    expect(check(e, "Website", /guest headshots/).ok).toBe(false);
  });
  it("needs at least one host and one guest", () => {
    const e = filled();
    e.people = e.people.filter((p) => p.role === "host");
    expect(check(e, "Website", /Guest named/).ok).toBe(false);
  });
  it("off-slot publish time warns but stays ok", () => {
    const e = filled();
    e.publish_at_local = "2026-11-12T15:00:00";
    expect(check(e, "YouTube", /Publish/)).toMatchObject({ ok: true, warn: true });
    expect(readiness(e).ready).toBe(true);
  });
});

describe("slugs", () => {
  it("slugify and validate", () => {
    expect(slugify("Operationalizing  Marketing Orgs!")).toBe("operationalizing-marketing-orgs");
    expect(slugify("Café & Co.")).toBe("cafe-co");
    expect(slugIssue("good-slug-2")).toBeNull();
    expect(slugIssue("Bad Slug")).not.toBeNull();
    expect(slugIssue("double--hyphen")).not.toBeNull();
  });
});
