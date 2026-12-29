import { getAuthToken, getPublicTreeToken } from "@/services/api";

/** How much media nobody is looking at right now stays ready for reuse. */
export const MAX_UNUSED_MEDIA_BYTES = 64 * 1024 * 1024;

interface CachedMedia {
  /** Components showing this file. A file in use is never released. */
  users: number;
  objectUrl: string | null;
  size: number;
  loading: Promise<string>;
}

/** Media URL -> downloaded file, least recently used first. */
const cache = new Map<string, CachedMedia>();

function mediaHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  const publicToken = getPublicTreeToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (publicToken) headers["X-Public-Workspace-Token"] = publicToken;
  return headers;
}

export async function fetchMediaBlob(src: string): Promise<Blob> {
  const response = await fetch(src, { headers: mediaHeaders() });
  if (!response.ok) throw new Error(String(response.status));
  return response.blob();
}

/** The object URL of a file that is already downloaded. */
export function cachedMediaUrl(src: string): string | undefined {
  return cache.get(src)?.objectUrl ?? undefined;
}

/**
 * Get a file's object URL, downloading it once however many components ask.
 * Every call must be paired with one `release`, after which the file may be
 * freed.
 */
export function acquireMedia(src: string): {
  loading: Promise<string>;
  release: () => void;
} {
  const entry = cache.get(src) ?? download(src);
  // Re-inserting makes it the most recently used one.
  cache.delete(src);
  cache.set(src, entry);
  entry.users += 1;

  let released = false;
  return {
    loading: entry.loading,
    release: () => {
      if (released) return;
      released = true;
      entry.users -= 1;
      freeUnusedMedia();
    },
  };
}

/** Resolves once no media is being fetched for the screen anymore. */
export async function mediaLoaded(): Promise<void> {
  for (;;) {
    const loading = [...cache.values()]
      .filter((entry) => entry.users > 0 && entry.objectUrl === null)
      .map((entry) => entry.loading);
    if (loading.length === 0) return;
    await Promise.allSettled(loading);
  }
}

/** Free every downloaded file, so nothing of a session outlives its logout. */
export function clearMediaCache(): void {
  for (const entry of cache.values()) {
    if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
  }
  cache.clear();
}

function download(src: string): CachedMedia {
  const entry: CachedMedia = {
    users: 0,
    objectUrl: null,
    size: 0,
    loading: fetchMediaBlob(src).then(
      (blob) => {
        // The cache was cleared (logout) while this was on its way.
        if (cache.get(src) !== entry) throw new Error("Media no longer needed");
        entry.objectUrl = URL.createObjectURL(blob);
        entry.size = blob.size;
        freeUnusedMedia();
        return entry.objectUrl;
      },
      (error: unknown) => {
        // Not kept, so the next component to ask tries again.
        if (cache.get(src) === entry) cache.delete(src);
        throw error;
      },
    ),
  };
  return entry;
}

function freeUnusedMedia(): void {
  const unused = [...cache].filter(
    ([, entry]) => entry.users === 0 && entry.objectUrl !== null,
  );
  let bytes = unused.reduce((sum, [, entry]) => sum + entry.size, 0);
  for (const [src, entry] of unused) {
    if (bytes <= MAX_UNUSED_MEDIA_BYTES) return;
    if (entry.objectUrl) URL.revokeObjectURL(entry.objectUrl);
    cache.delete(src);
    bytes -= entry.size;
  }
}
