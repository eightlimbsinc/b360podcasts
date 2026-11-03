"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { watchEpisodes, type EpisodeListItem } from "@/lib/episodes";
import { splitLocal } from "@/lib/time";
import { StatusChip } from "@/components/StatusChip";

export default function Home() {
  const [items, setItems] = useState<EpisodeListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => watchEpisodes(setItems, () => setError("Couldn't load episodes. Check your access and connection.")), []);

  return (
    <>
      <header className="top">
        <div>
          <h1>Episodes</h1>
          <p>One record per episode. Fill it in once; it checks every field against the YouTube, Spotify and website specs.</p>
        </div>
        <Link className="btn primary" href="/episodes/new">New episode</Link>
      </header>
      {error && <p className="hint bad" role="alert">{error}</p>}
      {!items && !error && <p className="hint" role="status">Loading…</p>}
      {items && (
        <div className="list">
          {items.length === 0 && <div className="empty">No episodes yet. Start with &ldquo;New episode&rdquo;.</div>}
          {items.map((e) => {
            const { date, time } = splitLocal(e.publish_at_local);
            return (
              <Link className="row" key={e.id} href={e.status === "draft" ? `/episodes/${e.id}` : `/episodes/${e.id}/review`}>
                <span className="num">{e.episode_number ?? "—"}</span>
                <span>
                  <span className="t">{e.title || "Untitled episode"}</span>
                  <span className="sub" style={{ display: "block" }}>
                    {date ? `Publishes ${date} ${time} New York time` : "No publish date"}
                    {e.updated_by ? ` · last edited by ${e.updated_by}` : ""}
                  </span>
                </span>
                <StatusChip status={e.status} />
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
