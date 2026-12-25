const RELOADED_AT_KEY = "chunk-reloaded-at";
const RETRY_AFTER_MS = 60_000;

let failedImport: unknown;

// Vite fires this when a part of the app that loads on demand can't be fetched.
window.addEventListener("vite:preloadError", (event) => {
  failedImport = event.payload;
});

/**
 * A new release replaces the files an open tab still wants to load. If `error`
 * is such a missing file, reload the page to get the new version. Returns
 * false when it isn't, or when a reload just now didn't help.
 */
export function reloadForNewRelease(error: Error): boolean {
  if (error !== failedImport || !navigator.onLine) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOADED_AT_KEY));
    if (Date.now() - last < RETRY_AFTER_MS) return false;
    sessionStorage.setItem(RELOADED_AT_KEY, String(Date.now()));
  } catch {
    // Without storage there is no guard against reloading in a loop.
    return false;
  }
  window.location.reload();
  return true;
}
