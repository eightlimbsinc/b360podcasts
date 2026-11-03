"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { createEpisode, saveEpisode, watchEpisode } from "@/lib/episodes";
import { composeLocal, nyLocalToUtc, splitLocal } from "@/lib/time";
import {
  blankPerson,
  spDescription,
  spTitle,
  ytDescription,
  ytTitle,
  type Episode,
  type EpisodeDoc,
} from "@/lib/types";
import { readiness, slugify, slugIssue, utf8Bytes, YT_DESCRIPTION_MAX_BYTES, YT_TITLE_MAX } from "@/lib/validation";
import { ImageField } from "./ImageField";
import { ReadinessPanel } from "./ReadinessPanel";
import { StatusChip } from "./StatusChip";
import { WorkflowPanel } from "./WorkflowPanel";

type SaveState = "idle" | "pending" | "saving" | "saved" | "error";
const AUTOSAVE_MS = 1000;

const blankToNull = (s: string) => (s.trim() ? s : null);

function Count({ n, max, unit }: { n: number; max?: number; unit?: string }) {
  const text = max ? `${n.toLocaleString()} / ${max.toLocaleString()}${unit ? ` ${unit}` : ""}` : `${n.toLocaleString()} characters`;
  return <small className={max && n > max ? "over" : undefined}>{text}</small>;
}

function Field({ label, aside, full, children, hint }: { label: string; aside?: ReactNode; full?: boolean; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className={`f${full ? " full" : ""}`}>
      <span className="lbl">
        {label} {aside}
      </span>
      {children}
      {hint}
    </label>
  );
}

export function EpisodeForm({ initial, isNew: initiallyNew }: { initial: EpisodeDoc; isNew: boolean }) {
  const { state: auth } = useAuth();
  const by = auth.status === "allowed" ? auth.email : "";
  const router = useRouter();
  const id = initial.id;

  const [ep, setEp] = useState<Episode>(initial);
  const initialWhen = splitLocal(initial.publish_at_local);
  const [date, setDate] = useState(initialWhen.date);
  const [time, setTime] = useState(initialWhen.time || "08:00");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [dialog, setDialog] = useState<string | null>(null);

  // Workflow fields come live from Firestore (the Cloud Function writes them).
  const [wf, setWf] = useState<Pick<EpisodeDoc, "status" | "approvals" | "changes_requested" | "review_hash">>({
    status: initial.status,
    approvals: initial.approvals,
    changes_requested: initial.changes_requested,
    review_hash: initial.review_hash,
  });
  const locked = wf.status !== "draft";

  // Autosave plumbing: saves run one after another, each writing the latest state.
  const latest = useRef(ep);
  const isNew = useRef(initiallyNew);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return true;
      dirty.current = false;
      setSaveState("saving");
      try {
        if (isNew.current) {
          await createEpisode(id, latest.current, by);
          isNew.current = false;
          router.replace(`/episodes/${id}`);
        } else {
          await saveEpisode(id, latest.current, by);
        }
        setSaveState(dirty.current ? "pending" : "saved");
        return true;
      } catch {
        dirty.current = true;
        setSaveState("error");
        return false;
      }
    });
    return chain.current;
  }, [by, id, router]);

  useEffect(() => {
    // Nothing to watch until the first save creates the record; the page then re-renders with isNew=false.
    if (initiallyNew) return;
    return watchEpisode(
      id,
      (doc) => doc && setWf({ status: doc.status, approvals: doc.approvals, changes_requested: doc.changes_requested, review_hash: doc.review_hash }),
      () => undefined,
    );
  }, [id, initiallyNew]);

  const update = useCallback(
    (mut: (d: Episode) => void) => {
      setEp((prev) => {
        const next = structuredClone(prev);
        mut(next);
        latest.current = next;
        return next;
      });
      dirty.current = true;
      setSaveState("pending");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    },
    [flush],
  );

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (saveState !== "pending" && saveState !== "saving" && saveState !== "error") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveState]);

  const setWhen = (d: string, t: string) => {
    setDate(d);
    setTime(t);
    update((x) => {
      x.publish_at_local = composeLocal(d, t);
    });
  };

  const r = readiness(ep);
  const slugErr = slugIssue(ep.slug);
  const hostCount = ep.people.filter((p) => p.role === "host").length;
  const yTitle = ytTitle(ep);
  const yDesc = ytDescription(ep);

  const saveLabel: Record<SaveState, string> = {
    idle: isNew.current ? "Not saved yet" : "All changes saved",
    pending: "Unsaved changes…",
    saving: "Saving…",
    saved: "All changes saved",
    error: "Couldn't save. Check your connection; we'll retry on your next change.",
  };

  function exportRecord() {
    const record = {
      episode_number: ep.episode_number,
      slug: ep.slug,
      title: ep.title,
      description: ep.description,
      publish_at_local: ep.publish_at_local,
      timezone: ep.timezone,
      publish_at_utc: nyLocalToUtc(ep.publish_at_local),
      status: wf.status,
      approvals: wf.approvals,
      people: ep.people.map(({ id: _id, ...p }) => p),
      youtube: { ...ep.youtube, title: yTitle, description: yDesc },
      spotify: { ...ep.spotify, title: spTitle(ep), description: spDescription(ep) },
      website: ep.website,
    };
    setDialog(JSON.stringify(record, null, 2));
  }

  return (
    <>
      <header className="top">
        <div>
          <p style={{ margin: "0 0 8px" }}>
            <StatusChip status={wf.status} />
          </p>
          <h1>{ep.title || "New episode"}</h1>
          <p>Fill this in once per episode. Changes save automatically.</p>
        </div>
      </header>

      {wf.status === "in_review" && (
        <p className="banner warn" role="status">Sent for review. Editing is locked while Blend approves. Use &ldquo;Back to draft to edit&rdquo; if something needs fixing.</p>
      )}
      {wf.status === "approved" && <p className="banner ok" role="status">Approved. Editing is locked; going back to draft clears the approvals.</p>}

      <div className="layout">
        <main>
          <fieldset className="lock" disabled={locked}>
          <section className="block" aria-labelledby="h-ep">
            <h2 id="h-ep">Episode</h2>
            <p className="lede">Shared details. YouTube and Spotify use these unless you override them below.</p>
            <div className="grid">
              <Field label="Episode number">
                <input
                  type="number"
                  min={1}
                  placeholder="15"
                  value={ep.episode_number ?? ""}
                  onChange={(e) => update((x) => void (x.episode_number = e.target.value ? Number(e.target.value) : null))}
                />
              </Field>
              <label className="f">
                <span className="lbl">
                  Slug <small>for the website URL</small>
                </span>
                <span className="input-row">
                  <input
                    type="text"
                    placeholder="operationalizing-marketing-orgs"
                    value={ep.slug}
                    aria-invalid={!!slugErr}
                    onChange={(e) => update((x) => void (x.slug = e.target.value))}
                  />
                  <button className="btn small ghost" type="button" disabled={!ep.title.trim()} onClick={() => update((x) => void (x.slug = slugify(x.title)))}>
                    From title
                  </button>
                </span>
                {slugErr && <span className="hint bad">{slugErr}</span>}
              </label>
              <Field label="Title" full aside={<Count n={ep.title.length} />}>
                <input type="text" placeholder="Episode title" value={ep.title} onChange={(e) => update((x) => void (x.title = e.target.value))} />
              </Field>
              <Field label="Description" full aside={<Count n={ep.description.length} />}>
                <textarea placeholder="Show notes used on every platform" value={ep.description} onChange={(e) => update((x) => void (x.description = e.target.value))} />
              </Field>
              <Field label="Publish date">
                <input type="date" value={date} onChange={(e) => setWhen(e.target.value, time)} />
              </Field>
              <Field label="Publish time" aside={<small>New York time</small>}>
                <input type="time" value={time} onChange={(e) => setWhen(date, e.target.value)} />
              </Field>
              <p className={`hint full${r.slot.warn ? " warn" : !r.slot.ok && ep.publish_at_local ? " bad" : ""}`} style={{ margin: "-6px 0 16px" }} aria-live="polite">
                {r.slot.message}
              </p>
            </div>
          </section>

          <section className="block" aria-labelledby="h-people">
            <h2 id="h-people">Speaker and guests</h2>
            <p className="lede">Used on the website episode page. Headshots must be 626 × 770 px, JPG or PNG, face and upper body inside the safe zone, no text.</p>
            {ep.people.map((p, i) => {
              const guestN = ep.people.slice(0, i + 1).filter((x) => x.role === "guest").length;
              const hostN = ep.people.slice(0, i + 1).filter((x) => x.role === "host").length;
              const heading = p.role === "host" ? (hostCount > 1 ? `Speaker ${hostN}` : "Speaker") : `Guest ${guestN}`;
              const set = (mut: (x: typeof p) => void) =>
                update((d) => {
                  const target = d.people.find((x) => x.id === p.id);
                  if (target) mut(target);
                });
              return (
                <div className="person" key={p.id}>
                  <div className="person-head">
                    <h3>{heading}</h3>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <select aria-label={`${heading} role`} value={p.role} onChange={(e) => set((x) => void (x.role = e.target.value as typeof p.role))}>
                        <option value="host">Speaker / host</option>
                        <option value="guest">Guest</option>
                      </select>
                      {ep.people.length > 1 && (
                        <button className="btn small ghost" type="button" onClick={() => update((d) => void (d.people = d.people.filter((x) => x.id !== p.id)))}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid">
                    <Field label="Name" full>
                      <input type="text" placeholder="Full name" value={p.name} onChange={(e) => set((x) => void (x.name = e.target.value))} />
                    </Field>
                    <Field label="Job title">
                      <input type="text" placeholder="Head of Marketing" value={p.title} onChange={(e) => set((x) => void (x.title = e.target.value))} />
                    </Field>
                    <Field label="Company">
                      <input type="text" placeholder="Company" value={p.company} onChange={(e) => set((x) => void (x.company = e.target.value))} />
                    </Field>
                    <Field label="Bio" full aside={<Count n={p.bio.length} />}>
                      <textarea placeholder="Short bio for the episode page" value={p.bio} onChange={(e) => set((x) => void (x.bio = e.target.value))} />
                    </Field>
                    <ImageField
                      label="Headshot"
                      spec="headshot"
                      episodeId={id}
                      slot={`headshot-${p.id}`}
                      value={p.headshot}
                      onChange={(v) => set((x) => void (x.headshot = v))}
                    />
                  </div>
                </div>
              );
            })}
            <div className="add-row">
              <button className="btn small" type="button" onClick={() => update((d) => void d.people.push(blankPerson("guest")))}>
                Add guest
              </button>
            </div>
          </section>

          <section className="block" aria-labelledby="h-yt">
            <h2 id="h-yt">YouTube</h2>
            <p className="lede">Uploaded as private and scheduled to go public at the publish time.</p>
            <div className="grid">
              <Field label="Title override" full aside={<Count n={[...yTitle].length} max={YT_TITLE_MAX} />}>
                <input
                  type="text"
                  placeholder="Leave blank to use the episode title"
                  value={ep.youtube.title_override ?? ""}
                  onChange={(e) => update((x) => void (x.youtube.title_override = blankToNull(e.target.value)))}
                />
              </Field>
              <Field label="Description override" full aside={<Count n={utf8Bytes(yDesc)} max={YT_DESCRIPTION_MAX_BYTES} unit="bytes" />}>
                <textarea
                  placeholder="Leave blank to use the episode description"
                  value={ep.youtube.description_override ?? ""}
                  onChange={(e) => update((x) => void (x.youtube.description_override = blankToNull(e.target.value)))}
                />
              </Field>
              <Field label="Final MP4 link" full>
                <input
                  type="url"
                  placeholder="Drive or Riverside link to the final video"
                  value={ep.youtube.video_file}
                  onChange={(e) => update((x) => void (x.youtube.video_file = e.target.value))}
                />
              </Field>
              <ImageField
                label="Thumbnail"
                spec="youtubeThumbnail"
                episodeId={id}
                slot="youtube-thumbnail"
                value={ep.youtube.thumbnail}
                onChange={(v) => update((x) => void (x.youtube.thumbnail = v))}
              />
            </div>
          </section>

          <section className="block" aria-labelledby="h-sp">
            <h2 id="h-sp">Spotify</h2>
            <p className="lede">Uploaded by hand in Spotify for Creators. Season and episode numbers stay blank. Apple Podcasts follows automatically from the RSS feed.</p>
            <div className="grid">
              <Field label="Title override" full aside={<Count n={spTitle(ep).length} />}>
                <input
                  type="text"
                  placeholder="Leave blank to use the episode title"
                  value={ep.spotify.title_override ?? ""}
                  onChange={(e) => update((x) => void (x.spotify.title_override = blankToNull(e.target.value)))}
                />
              </Field>
              <Field label="Description override" full aside={<Count n={spDescription(ep).length} />}>
                <textarea
                  placeholder="Leave blank to use the episode description"
                  value={ep.spotify.description_override ?? ""}
                  onChange={(e) => update((x) => void (x.spotify.description_override = blankToNull(e.target.value)))}
                />
              </Field>
              <Field label="Final MP3 link" full>
                <input
                  type="url"
                  placeholder="Drive or Riverside link to the final audio"
                  value={ep.spotify.audio_file}
                  onChange={(e) => update((x) => void (x.spotify.audio_file = e.target.value))}
                />
              </Field>
              <label className="check full">
                <input
                  type="checkbox"
                  checked={ep.spotify.use_youtube_thumbnail}
                  onChange={(e) => update((x) => void (x.spotify.use_youtube_thumbnail = e.target.checked))}
                />
                Use the YouTube thumbnail
              </label>
              {!ep.spotify.use_youtube_thumbnail && (
                <ImageField
                  label="Thumbnail"
                  spec="spotifyThumbnail"
                  episodeId={id}
                  slot="spotify-thumbnail"
                  value={ep.spotify.thumbnail}
                  onChange={(v) => update((x) => void (x.spotify.thumbnail = v))}
                />
              )}
            </div>
          </section>

          <section className="block" aria-labelledby="h-web">
            <h2 id="h-web">Website</h2>
            <p className="lede">The episode page is staged from this plus the bios and headshots above.</p>
            <div className="grid">
              <ImageField
                label="Landscape thumbnail"
                spec="websiteLandscape"
                episodeId={id}
                slot="website-landscape"
                value={ep.website.thumbnail_landscape}
                onChange={(v) => update((x) => void (x.website.thumbnail_landscape = v))}
              />
              <ImageField
                label="Portrait thumbnail"
                spec="websitePortrait"
                episodeId={id}
                slot="website-portrait"
                value={ep.website.thumbnail_portrait}
                onChange={(v) => update((x) => void (x.website.thumbnail_portrait = v))}
              />
              <Field label="Article doc link" full aside={<small>&ldquo;Info for 8limbs&rdquo; tab</small>}>
                <input
                  type="url"
                  placeholder="Google Doc link"
                  value={ep.website.article_doc ?? ""}
                  onChange={(e) => update((x) => void (x.website.article_doc = blankToNull(e.target.value)))}
                />
              </Field>
            </div>
          </section>
          </fieldset>
        </main>

        <aside className="rail" aria-label="Readiness and approval">
          <ReadinessPanel readiness={r}>
            <button className="btn" type="button" onClick={exportRecord}>
              View episode record
            </button>
            <p className={`saved${saveState === "error" ? " bad" : ""}`} aria-live="polite">
              {saveLabel[saveState]}
            </p>
          </ReadinessPanel>
          {!isNew.current && (
            <WorkflowPanel
              ep={{ ...initial, ...ep, ...wf, id }}
              view="edit"
              ready={r.ready}
              beforeAction={async () => {
                const ok = await flush();
                if (!ok) alert("Couldn't save your latest changes. Check your connection and try again.");
                return ok;
              }}
            />
          )}
        </aside>
      </div>

      {dialog !== null && <RecordDialog text={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

function RecordDialog({ text, onClose }: { text: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="dlg-title">
      <div className="dlg">
        <h2 id="dlg-title">Episode record</h2>
        <p className="hint" style={{ margin: 0 }}>
          The record as saved, with per-platform titles and the UTC publish time worked out.
        </p>
        <label className="sr" htmlFor="dlg-text">Episode record JSON</label>
        <textarea id="dlg-text" readOnly value={text} />
        <div className="row">
          <button className="btn ghost" type="button" onClick={() => ref.current?.close()}>
            Close
          </button>
          <button
            className="btn primary"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
