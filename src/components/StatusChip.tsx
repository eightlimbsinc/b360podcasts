import type { EpisodeStatus } from "@/lib/types";

const LABELS: Record<EpisodeStatus, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
  scheduled: "Scheduled",
  live: "Live",
};

export function StatusChip({ status }: { status: EpisodeStatus }) {
  return <span className={`chip ${status}`}>{LABELS[status] ?? status}</span>;
}
