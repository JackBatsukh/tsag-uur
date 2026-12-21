import {
  normalizeOpenMeteoPoint,
  POINT_CURRENT_VARIABLES,
  POINT_DAILY_VARIABLES,
  POINT_FORECAST_DAYS,
  POINT_FORECAST_HOURS,
  POINT_HOURLY_VARIABLES,
} from "./point-forecast";
import type { PointForecast } from "./point-forecast";

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";

/** One Open-Meteo Best Match request for an already rounded point. Worker, or the browser as a fallback. */
export async function fetchPointForecast(latitude: number, longitude: number): Promise<PointForecast> {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", latitude.toFixed(2));
  url.searchParams.set("longitude", longitude.toFixed(2));
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("wind_speed_unit", "ms");
  url.searchParams.set("current", POINT_CURRENT_VARIABLES.join(","));
  url.searchParams.set("hourly", POINT_HOURLY_VARIABLES.join(","));
  url.searchParams.set("daily", POINT_DAILY_VARIABLES.join(","));
  url.searchParams.set("forecast_hours", String(POINT_FORECAST_HOURS));
  url.searchParams.set("forecast_days", String(POINT_FORECAST_DAYS));
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    // Next's data cache can answer stale-while-revalidate with an old copy;
    // callers own freshness.
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  return normalizeOpenMeteoPoint(await response.json(), new Date().toISOString());
}
