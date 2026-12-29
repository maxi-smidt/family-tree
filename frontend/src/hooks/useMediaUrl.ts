import { useEffect, useState } from "react";
import {
  acquireMedia,
  cachedMediaUrl,
  fetchMediaBlob,
} from "@/services/mediaCache";

const PROTECTED_MEDIA_PREFIXES = [
  "/api/media/",
  "/api/auth/profile/image/",
  "/api/friends/",
];

function isProtectedMediaUrl(src: string): boolean {
  return PROTECTED_MEDIA_PREFIXES.some((prefix) => src.startsWith(prefix));
}

/**
 * Resolves a media URL to one the browser can load without an Authorization
 * header. Non-media URLs (data: URLs, nullish values) are returned unchanged.
 * Media URLs are fetched with the Bearer or public-tree unlock token and
 * replaced with a blob URL from the media cache.
 */
export function useMediaUrl(
  src: string | null | undefined,
): string | null | undefined {
  const [resolved, setResolved] = useState<string | null | undefined>(() => {
    if (!src || !isProtectedMediaUrl(src)) return src;
    return cachedMediaUrl(src);
  });

  useEffect(() => {
    if (!src || !isProtectedMediaUrl(src)) {
      setResolved(src);
      return;
    }

    let cancelled = false;
    const cached = cachedMediaUrl(src);
    if (cached) setResolved(cached);
    const { loading, release } = acquireMedia(src);
    loading.then(
      (url) => {
        if (!cancelled) setResolved(url);
      },
      () => {
        if (!cancelled) setResolved(null);
      },
    );

    return () => {
      cancelled = true;
      release();
    };
  }, [src]);

  return resolved;
}

/** Fetch a media URL with the Bearer token and return a fresh object URL.
 *  Caller owns the returned URL and is responsible for revoking it. */
export async function fetchMediaObjectUrl(src: string): Promise<string> {
  return URL.createObjectURL(await fetchMediaBlob(src));
}

/**
 * Download a media file, fetching it with the auth token first so the request
 * carries the Authorization header an <a download> link cannot. Non-media
 * sources (data:/blob: URLs) are downloaded directly.
 */
export async function downloadMedia(
  src: string,
  filename: string,
): Promise<void> {
  const isMedia = isProtectedMediaUrl(src);
  const url = isMedia ? await fetchMediaObjectUrl(`${src}?download=true`) : src;
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (isMedia) URL.revokeObjectURL(url);
}

/**
 * Open a media file in a new tab, fetching it with the auth token first.
 * Non-media sources (data:/blob: URLs) are opened directly.
 */
export async function openMedia(src: string): Promise<void> {
  const url = isProtectedMediaUrl(src) ? await fetchMediaObjectUrl(src) : src;
  window.open(url, "_blank", "noopener");
}
