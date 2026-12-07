import type { PickedLocation } from "@/features/location/location-picker";

/**
 * live: fresh grid from /api/weather-grid. stale: the server or the browser
 * cache served an older real grid (shown with its fetch time). There is no
 * synthetic fallback: with no real grid the explorer says so.
 */
export type WeatherDataStatus = "loading" | "live" | "stale" | "error";

/** Shown until the user picks or saves a location. */
export const DEFAULT_LOCATION: PickedLocation = {
  latitude: 47.9188,
  longitude: 106.9176,
  label: "Улаанбаатар",
  source: "search",
};
