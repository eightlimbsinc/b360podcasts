"use client";

import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { httpsCallable } from "firebase/functions";
import { db, functions, storage } from "./firebase/client";
import { blankEpisode, type Episode, type EpisodeDoc, type ImageRef } from "./types";
import { ALLOWED_IMAGE_TYPES } from "./validation";

const EPISODES = "episodes";

export interface EpisodeListItem {
  id: string;
  episode_number: number | null;
  title: string;
  status: Episode["status"];
  publish_at_local: string | null;
  updated_at: Date | null;
  updated_by?: string;
}

export function newEpisodeId(): string {
  return doc(collection(db(), EPISODES)).id;
}

export function watchEpisodes(onData: (items: EpisodeListItem[]) => void, onError: (e: Error) => void) {
  const q = query(collection(db(), EPISODES), orderBy("updated_at", "desc"));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            episode_number: x.episode_number ?? null,
            title: x.title ?? "",
            status: x.status ?? "draft",
            publish_at_local: x.publish_at_local ?? null,
            updated_at: (x.updated_at as Timestamp | undefined)?.toDate() ?? null,
            updated_by: x.updated_by,
          };
        }),
      ),
    onError,
  );
}

/** Load an episode, filling any fields missing from older records with defaults. */
export async function loadEpisode(id: string): Promise<EpisodeDoc | null> {
  const snap = await getDoc(doc(db(), EPISODES, id));
  return snap.exists() ? normalize(snap.id, snap.data()) : null;
}

function normalize(id: string, data: Record<string, unknown>): EpisodeDoc {
  const base = blankEpisode();
  const x = data as Partial<Episode> & Record<string, unknown>;
  return {
    ...base,
    ...x,
    youtube: { ...base.youtube, ...x.youtube },
    spotify: { ...base.spotify, ...x.spotify },
    website: { ...base.website, ...x.website },
    people: x.people ?? base.people,
    approvals: x.approvals ?? [],
    review_hash: x.review_hash ?? null,
    changes_requested: x.changes_requested ?? null,
    id,
  } as EpisodeDoc;
}

/** Fields the browser may write. Workflow fields (status, approvals, review) are set only by Cloud Functions. */
function editableFields(ep: Episode) {
  const { episode_number, slug, title, description, publish_at_local, timezone, people, youtube, spotify, website } = ep;
  return { episode_number, slug, title, description, publish_at_local, timezone, people, youtube, spotify, website };
}

export async function createEpisode(id: string, ep: Episode, by: string) {
  await setDoc(doc(db(), EPISODES, id), {
    ...editableFields(ep),
    status: "draft",
    approvals: [],
    review_hash: null,
    changes_requested: null,
    created_at: serverTimestamp(),
    created_by: by,
    updated_at: serverTimestamp(),
    updated_by: by,
  });
  await writeAudit(id, by, "episode.created", "ok");
}

export async function saveEpisode(id: string, ep: Episode, by: string) {
  await updateDoc(doc(db(), EPISODES, id), { ...editableFields(ep), updated_at: serverTimestamp(), updated_by: by });
}

/** Live updates for one episode (status changes made by other people or by Cloud Functions). */
export function watchEpisode(id: string, onData: (ep: EpisodeDoc | null) => void, onError: (e: Error) => void) {
  return onSnapshot(doc(db(), EPISODES, id), (snap) => onData(snap.exists() ? normalize(snap.id, snap.data()) : null), onError);
}

export interface AuditEntry {
  id: string;
  at: Date | null;
  by: string;
  action: string;
  result: string;
  detail: Record<string, unknown>;
}

export function watchAudit(id: string, onData: (items: AuditEntry[]) => void, onError: (e: Error) => void) {
  const q = query(collection(db(), EPISODES, id, "audit"), orderBy("at", "desc"));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs.map((d) => {
          const x = d.data();
          return { id: d.id, at: (x.at as Timestamp | undefined)?.toDate() ?? null, by: x.by ?? "", action: x.action ?? "", result: x.result ?? "", detail: x.detail ?? {} };
        }),
      ),
    onError,
  );
}

/* ---------- workflow (Cloud Functions) ---------- */

export type WorkflowAction = "submit" | "approve" | "request_changes" | "return_to_draft";

export class WorkflowError extends Error {}

/** Run a status change on the server. Throws WorkflowError with a readable message. */
export async function runWorkflow(episodeId: string, action: WorkflowAction, note?: string): Promise<void> {
  try {
    await httpsCallable(functions(), "episodeWorkflow")(note === undefined ? { episodeId, action } : { episodeId, action, note });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const msg = err.code && err.code !== "functions/internal" ? err.message : null;
    throw new WorkflowError(msg || "That didn't go through. Check your connection and try again.");
  }
}

export async function writeAudit(episodeId: string, by: string, action: string, result: "ok" | "error", detail: Record<string, unknown> = {}) {
  await addDoc(collection(db(), EPISODES, episodeId, "audit"), { at: serverTimestamp(), by, action, result, detail });
}

/* ---------- images ---------- */

export class ImageReadError extends Error {}

export function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ImageReadError("That file isn't a readable image"));
    };
    img.src = url;
  });
}

/** Upload an image to episodes/{id}/images/ and return its reference with measured dimensions. */
export async function uploadImage(episodeId: string, slot: string, file: File): Promise<ImageRef> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) throw new ImageReadError("Use a JPG or PNG file");
  const { width, height } = await readImageDimensions(file);
  const ext = file.type === "image/png" ? "png" : "jpg";
  const safeSlot = slot.replace(/[^a-z0-9-]/gi, "-");
  const path = `${EPISODES}/${episodeId}/images/${safeSlot}-${Date.now()}.${ext}`;
  await uploadBytes(ref(storage(), path), file, {
    contentType: file.type,
    customMetadata: { originalName: file.name, width: String(width), height: String(height) },
  });
  return { path, name: file.name, type: file.type, size: file.size, width, height };
}

const urlCache = new Map<string, Promise<string>>();
export function imageUrl(path: string): Promise<string> {
  let p = urlCache.get(path);
  if (!p) {
    p = getDownloadURL(ref(storage(), path));
    p.catch(() => urlCache.delete(path));
    urlCache.set(path, p);
  }
  return p;
}
