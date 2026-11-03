// Episode data model. Mirrors docs/spec.md, with images stored as objects
// (Storage path + the metadata needed to re-run validation without
// downloading the file).

export const TIMEZONE = "America/New_York" as const;

export type EpisodeStatus = "draft" | "in_review" | "approved" | "scheduled" | "live";

export type PersonRole = "host" | "guest";

export interface ImageRef {
  /** Firebase Storage path, e.g. episodes/{id}/youtube-thumbnail.png */
  path: string;
  name: string;
  /** MIME type */
  type: string;
  /** bytes */
  size: number;
  width: number;
  height: number;
}

export interface Person {
  id: string;
  role: PersonRole;
  name: string;
  title: string;
  company: string;
  bio: string;
  headshot: ImageRef | null;
}

/** Approval needs one sign-off from each group (see src/lib/approval.ts). */
export type ApprovalGroup = "content" | "final";

export interface Approval {
  name: string;
  email: string;
  group: ApprovalGroup;
  approved_at: string;
  /** Hash of the approved content; publishing checks it still matches. */
  content_hash: string;
}

export interface ChangeRequest {
  name: string;
  email: string;
  note: string;
  at: string;
}

export interface Episode {
  episode_number: number | null;
  slug: string;
  title: string;
  description: string;
  /** Wall-clock New York time, "YYYY-MM-DDTHH:mm:00". Convert to UTC per platform. */
  publish_at_local: string | null;
  timezone: typeof TIMEZONE;
  status: EpisodeStatus;
  people: Person[];
  youtube: {
    title_override: string | null;
    description_override: string | null;
    video_file: string;
    thumbnail: ImageRef | null;
    video_id: string | null;
    scheduled_url: string | null;
    live_url: string | null;
  };
  spotify: {
    title_override: string | null;
    description_override: string | null;
    audio_file: string;
    use_youtube_thumbnail: boolean;
    thumbnail: ImageRef | null;
    scheduled_url: string | null;
    live_url: string | null;
  };
  website: {
    thumbnail_landscape: ImageRef | null;
    thumbnail_portrait: ImageRef | null;
    article_doc: string | null;
    cms_item_id: string | null;
    page_url: string | null;
  };
  approvals: Approval[];
  /** Hash of the content when it was sent for review. */
  review_hash: string | null;
  /** Latest "request changes" from an approver; cleared on resubmit. */
  changes_requested: ChangeRequest | null;
}

/** Stored episode with Firestore bookkeeping fields. */
export interface EpisodeDoc extends Episode {
  id: string;
  created_by?: string;
  updated_by?: string;
}

export const newPersonId = () => Math.random().toString(36).slice(2, 10);

export function blankPerson(role: PersonRole): Person {
  return { id: newPersonId(), role, name: "", title: "", company: "", bio: "", headshot: null };
}

export function blankEpisode(): Episode {
  return {
    episode_number: null,
    slug: "",
    title: "",
    description: "",
    publish_at_local: null,
    timezone: TIMEZONE,
    status: "draft",
    people: [blankPerson("host"), blankPerson("guest")],
    youtube: {
      title_override: null,
      description_override: null,
      video_file: "",
      thumbnail: null,
      video_id: null,
      scheduled_url: null,
      live_url: null,
    },
    spotify: {
      title_override: null,
      description_override: null,
      audio_file: "",
      use_youtube_thumbnail: true,
      thumbnail: null,
      scheduled_url: null,
      live_url: null,
    },
    website: {
      thumbnail_landscape: null,
      thumbnail_portrait: null,
      article_doc: null,
      cms_item_id: null,
      page_url: null,
    },
    approvals: [],
    review_hash: null,
    changes_requested: null,
  };
}

// Derived per-platform values (overrides fall back to the shared fields).
export const ytTitle = (e: Episode) => (e.youtube.title_override || e.title).trim();
export const ytDescription = (e: Episode) => e.youtube.description_override || e.description;
export const spTitle = (e: Episode) => (e.spotify.title_override || e.title).trim();
export const spDescription = (e: Episode) => e.spotify.description_override || e.description;
export const spThumbnail = (e: Episode) =>
  e.spotify.use_youtube_thumbnail ? e.youtube.thumbnail : e.spotify.thumbnail;
