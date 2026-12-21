/**
 * After a new version is deployed, a page that was already open still asks
 * for the old version's script files, which no longer exist. Trying again
 * cannot help; loading the page again does.
 */
const RELOADED_KEY = "tsag-uur-chunk-reload";
/** A second failure within this time is not cured by reloading: show it. */
const RELOAD_AGAIN_AFTER_MS = 60_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "ChunkLoadError"
    || /Failed to load chunk|Loading chunk .+ failed|dynamically imported module/i.test(error.message);
}

export function mayReload(lastReload: number | null, now: number): boolean {
  return lastReload === null || !Number.isFinite(lastReload) || now - lastReload > RELOAD_AGAIN_AFTER_MS;
}

/** Reloads once for a missing script file; false when that will not help. */
export function reloadForMissingChunk(error: unknown): boolean {
  if (!isChunkLoadError(error) || !navigator.onLine) return false;
  try {
    const stored = window.sessionStorage.getItem(RELOADED_KEY);
    if (!mayReload(stored === null ? null : Number(stored), Date.now())) return false;
    window.sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    // Without storage a reload could repeat for ever.
    return false;
  }
  window.location.reload();
  return true;
}
