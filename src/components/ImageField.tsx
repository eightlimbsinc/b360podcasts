"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ImageReadError, imageUrl, uploadImage } from "@/lib/episodes";
import type { ImageRef } from "@/lib/types";
import { IMAGE_SPECS, imageIssues, type ImageSpecKey } from "@/lib/validation";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // matches storage.rules

interface Props {
  label: string;
  spec: ImageSpecKey;
  episodeId: string;
  /** Used in the Storage file name, e.g. "youtube-thumbnail" or "headshot-ab12cd". */
  slot: string;
  value: ImageRef | null;
  onChange: (v: ImageRef | null) => void;
}

export function ImageField({ label, spec, episodeId, slot, value, onChange }: Props) {
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const s = IMAGE_SPECS[spec];

  useEffect(() => {
    let live = true;
    setUrl(null);
    if (value?.path) imageUrl(value.path).then((u) => live && setUrl(u)).catch(() => {});
    return () => {
      live = false;
    };
  }, [value?.path]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("That file is over 10 MB. Export a smaller JPG or PNG.");
      return;
    }
    setBusy(true);
    try {
      onChange(await uploadImage(episodeId, slot, file));
    } catch (e) {
      setError(e instanceof ImageReadError ? e.message : "Upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const issues = imageIssues(value, s);

  return (
    <div className="f full">
      <label className="lbl" htmlFor={inputId}>
        {label} <small>{s.label}</small>
      </label>
      <div className="drop">
        {value && url ? <img src={url} alt="" /> : value ? <div className="ph" aria-hidden /> : null}
        <div className="meta">
          {value ? (
            <>
              <b>{value.name}</b>
              <br />
              {value.width} × {value.height} px · {Math.round(value.size / 1024).toLocaleString()} KB
              {issues.map((i) => (
                <span key={i.message} className={`hint ${i.level}`}>{i.message}</span>
              ))}
              {issues.length === 0 && <span className="hint ok">Meets spec</span>}
            </>
          ) : (
            "No image yet"
          )}
          {error && <span className="hint bad" role="alert">{error}</span>}
          <div className="actions">
            <input
              ref={fileRef}
              id={inputId}
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy}
              onChange={(e) => onFile(e.target.files?.[0])}
              style={{ fontSize: 13, maxWidth: "100%" }}
            />
            {busy && <span role="status">Uploading…</span>}
            {value && !busy && (
              <button className="btn small ghost" type="button" onClick={() => onChange(null)}>Remove</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
