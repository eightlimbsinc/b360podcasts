"use client";

import { useEffect, useState } from "react";
import { imageUrl } from "@/lib/episodes";
import type { ImageRef } from "@/lib/types";

/** Shows a Storage image by path. */
export function ImagePreview({ image, alt = "", className }: { image: ImageRef | null; alt?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (image?.path) imageUrl(image.path).then((u) => live && setUrl(u)).catch(() => {});
    return () => {
      live = false;
    };
  }, [image?.path]);
  if (!image) return null;
  return url ? <img src={url} alt={alt} className={className} /> : <div className="ph" aria-hidden />;
}
