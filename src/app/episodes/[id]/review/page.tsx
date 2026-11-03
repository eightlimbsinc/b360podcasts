"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { watchAudit, watchEpisode, type AuditEntry } from "@/lib/episodes";
import { formatUtc, nyLocalToUtc, splitLocal } from "@/lib/time";
import { spDescription, spThumbnail, spTitle, ytDescription, ytTitle, type EpisodeDoc, type ImageRef } from "@/lib/types";
import { readiness } from "@/lib/validation";
import { ImagePreview } from "@/components/ImagePreview";
import { ReadinessPanel } from "@/components/ReadinessPanel";
import { StatusChip } from "@/components/StatusChip";
import { WorkflowPanel } from "@/components/WorkflowPanel";

const AUDIT_LABELS: Record<string, string> = {
  "episode.created": "Created the episode",
  "review.submitted": "Sent for review",
  "review.signed_off": "Signed off",
  "review.approved": "Signed off; episode approved",
  "review.changes_requested": "Requested changes",
  "review.returned_to_draft": "Moved back to draft",
  "review.submit": "Tried to send for review",
  "review.approve": "Tried to approve",
  "review.request_changes": "Tried to request changes",
  "review.return_to_draft": "Tried to move back to draft",
};

function Section({ title, lede, children }: { title: string; lede?: string; children: ReactNode }) {
  return (
    <section className="block">
      <h2>{title}</h2>
      {lede && <p className="lede">{lede}</p>}
      {children}
    </section>
  );
}

function Thumb({ label, image }: { label: string; image: ImageRef | null }) {
  return (
    <figure>
      {image ? <ImagePreview image={image} alt={label} /> : <div className="ph" aria-hidden />}
      <figcaption>
        {label}
        {image ? ` · ${image.width} × ${image.height}` : " · missing"}
      </figcaption>
    </figure>
  );
}

const et = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }).format(d) + " ET";

const orDash = (s: string | null | undefined) => (s && s.trim() ? s : "—");

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const [ep, setEp] = useState<EpisodeDoc | null | "missing" | "error">(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);

  useEffect(() => watchEpisode(id, (d) => setEp(d ?? "missing"), () => setEp("error")), [id]);
  useEffect(() => watchAudit(id, setAudit, () => undefined), [id]);

  if (ep === null) return <p className="hint" role="status">Loading…</p>;
  if (ep === "missing" || ep === "error") {
    return (
      <div className="center-card">
        <h1>{ep === "missing" ? "Episode not found" : "Couldn't load this episode"}</h1>
        <Link className="btn" href="/">Back to episodes</Link>
      </div>
    );
  }

  const r = readiness(ep);
  const { date, time } = splitLocal(ep.publish_at_local);
  const utc = nyLocalToUtc(ep.publish_at_local);
  const hosts = ep.people.filter((p) => p.role === "host");
  const guests = ep.people.filter((p) => p.role === "guest");

  return (
    <>
      <header className="top">
        <div>
          <p style={{ margin: "0 0 8px" }}>
            <StatusChip status={ep.status} />
          </p>
          <h1>Sign-off: {ep.title || "Untitled episode"}</h1>
          <p>Check what will go out on each platform. Approving signs off this exact content; any later edit needs a new approval.</p>
        </div>
      </header>

      <div className="layout">
        <main>
          <Section title="Schedule">
            <dl className="kv">
              <dt>Episode</dt>
              <dd>{ep.episode_number ?? "—"}</dd>
              <dt>Goes live</dt>
              <dd>
                {date ? `${date} at ${time} New York time` : "—"}
                {utc ? `\n${formatUtc(utc)}` : ""}
              </dd>
              {r.slot.warn && (
                <>
                  <dt>Note</dt>
                  <dd className="hint warn" style={{ margin: 0 }}>{r.slot.message}</dd>
                </>
              )}
            </dl>
          </Section>

          <Section title="YouTube" lede="Uploaded as private, then public at the time above.">
            <dl className="kv">
              <dt>Title</dt>
              <dd>{orDash(ytTitle(ep))}</dd>
              <dt>Description</dt>
              <dd>{orDash(ytDescription(ep))}</dd>
              <dt>Video</dt>
              <dd>{ep.youtube.video_file ? <a href={ep.youtube.video_file} target="_blank" rel="noreferrer">Open final MP4</a> : "—"}</dd>
            </dl>
            <div className="thumbs">
              <Thumb label="Thumbnail" image={ep.youtube.thumbnail} />
            </div>
          </Section>

          <Section title="Spotify" lede="Uploaded by 8limbs in Spotify for Creators. Apple Podcasts follows from the RSS feed.">
            <dl className="kv">
              <dt>Title</dt>
              <dd>{orDash(spTitle(ep))}</dd>
              <dt>Description</dt>
              <dd>{orDash(spDescription(ep))}</dd>
              <dt>Audio</dt>
              <dd>{ep.spotify.audio_file ? <a href={ep.spotify.audio_file} target="_blank" rel="noreferrer">Open final MP3</a> : "—"}</dd>
            </dl>
            <div className="thumbs">
              <Thumb label={ep.spotify.use_youtube_thumbnail ? "Thumbnail (same as YouTube)" : "Thumbnail"} image={spThumbnail(ep)} />
            </div>
          </Section>

          <Section title="Website" lede="The episode page is staged as a draft first and goes live separately.">
            <dl className="kv">
              <dt>Page URL slug</dt>
              <dd>{orDash(ep.slug)}</dd>
              <dt>Article doc</dt>
              <dd>{ep.website.article_doc ? <a href={ep.website.article_doc} target="_blank" rel="noreferrer">Open doc</a> : "—"}</dd>
            </dl>
            <div className="people-review">
              {[...hosts, ...guests].map((p) => {
                const heading = p.role === "host" ? (hosts.length > 1 ? `Speaker ${hosts.indexOf(p) + 1}` : "Speaker") : `Guest ${guests.indexOf(p) + 1}`;
                return (
                  <div className="person-review" key={p.id}>
                    {p.headshot ? <ImagePreview image={p.headshot} alt={`${p.name} headshot`} /> : <div className="ph" aria-hidden />}
                    <div>
                      <span className="hint" style={{ margin: 0 }}>{heading}</span>
                      <h3>{orDash(p.name)}</h3>
                      <span className="hint" style={{ margin: 0 }}>{[p.title, p.company].filter(Boolean).join(", ") || "—"}</span>
                      <p>{orDash(p.bio)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="thumbs">
              <Thumb label="Landscape" image={ep.website.thumbnail_landscape} />
              <Thumb label="Portrait" image={ep.website.thumbnail_portrait} />
            </div>
          </Section>

          <Section title="History">
            {audit.length === 0 ? (
              <p className="hint">Nothing yet.</p>
            ) : (
              <ul className="audit">
                {audit.map((a) => (
                  <li key={a.id}>
                    <span>
                      <b>{a.by}</b> · {AUDIT_LABELS[a.action] ?? a.action}
                      {a.result === "error" && <span className="bad"> (refused)</span>}
                    </span>
                    {typeof a.detail.note === "string" && <span>&ldquo;{a.detail.note}&rdquo;</span>}
                    {a.result === "error" && typeof a.detail.message === "string" && <span className="hint" style={{ margin: 0 }}>{a.detail.message}</span>}
                    <span className="hint" style={{ margin: 0 }}>{a.at ? et(a.at) : "just now"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </main>

        <aside className="rail" aria-label="Approval">
          <WorkflowPanel ep={ep} view="review" ready={r.ready} />
          <ReadinessPanel readiness={r} />
        </aside>
      </div>
    </>
  );
}
