"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { loadEpisode, newEpisodeId } from "@/lib/episodes";
import { blankEpisode, type EpisodeDoc } from "@/lib/types";
import { EpisodeForm } from "@/components/EpisodeForm";

export default function EpisodePage() {
  const { id } = useParams<{ id: string }>();
  const [state, setState] = useState<{ ep: EpisodeDoc; isNew: boolean } | "missing" | "error" | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (id === "new") {
      setState({ ep: { ...blankEpisode(), id: newEpisodeId() }, isNew: true });
      return;
    }
    loadEpisode(id)
      .then((ep) => !cancelled && setState(ep ? { ep, isNew: false } : "missing"))
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state === null) return <p className="hint" role="status">Loading…</p>;
  if (state === "missing" || state === "error") {
    return (
      <div className="center-card">
        <h1>{state === "missing" ? "Episode not found" : "Couldn't load this episode"}</h1>
        <p>{state === "missing" ? "It may have been deleted, or the link is wrong." : "Check your access and connection, then reload."}</p>
        <Link className="btn" href="/">Back to episodes</Link>
      </div>
    );
  }
  return <EpisodeForm key={state.ep.id} initial={state.ep} isNew={state.isNew} />;
}
