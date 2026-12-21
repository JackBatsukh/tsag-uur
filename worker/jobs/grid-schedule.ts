/**
 * When the map grid is refreshed. One refresh asks Open-Meteo for 231
 * locations. Refreshing every 15 minutes meant ~22,000 locations a day; on
 * 2026-12-21 the API answered 429 from 18:15 Ulaanbaatar time on, about when
 * 10,000 (the free daily limit) had been requested since 00:00 UTC. GFS
 * itself has a new run only every 6 hours, so 3 hours loses nothing.
 */
const MINUTE = 60 * 1_000;
const HOUR = 60 * MINUTE;

export const GRID_REFRESH_MS = 3 * HOUR;
/** After a failed attempt, wait this long: hammering a 429 keeps it alive. */
export const GRID_RETRY_MS = HOUR;
/** Older than this means refreshes fail; the grid is served marked as stale. */
export const GRID_REFRESH_OVERDUE_MS = GRID_REFRESH_MS + 90 * MINUTE;
/** Older grids are not served: the payload holds 24 hourly steps. */
export const GRID_MAX_AGE_MS = 18 * HOUR;
/** Cron ticks drift by seconds; do not skip a whole tick for that. */
const SLACK_MS = 2 * MINUTE;

export function gridRefreshDue(now: number, lastOk: number | null, lastAttempt: number | null): boolean {
  if (lastAttempt !== null && now - lastAttempt < GRID_RETRY_MS - SLACK_MS) return false;
  return lastOk === null || now - lastOk >= GRID_REFRESH_MS - SLACK_MS;
}
