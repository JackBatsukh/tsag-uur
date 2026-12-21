import {
  FARM_DAILY_VARIABLES,
  FARM_FORECAST_DAYS,
  FARM_HOURLY_VARIABLES,
  FARM_PAST_DAYS,
  normalizeOpenMeteoFarm,
} from "./farm-forecast";
import type { FarmForecast } from "./farm-forecast";

/** One Open-Meteo request for an already rounded field. Worker, or the browser as a fallback. */
export async function fetchFarmForecast(latitude: number, longitude: number): Promise<FarmForecast> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", latitude.toFixed(2));
  url.searchParams.set("longitude", longitude.toFixed(2));
  url.searchParams.set("timezone", "Asia/Ulaanbaatar");
  url.searchParams.set("wind_speed_unit", "ms");
  url.searchParams.set("past_days", String(FARM_PAST_DAYS));
  url.searchParams.set("forecast_days", String(FARM_FORECAST_DAYS));
  url.searchParams.set("current", "temperature_2m");
  url.searchParams.set("daily", FARM_DAILY_VARIABLES.join(","));
  url.searchParams.set("hourly", FARM_HOURLY_VARIABLES.join(","));
  const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  return normalizeOpenMeteoFarm(await response.json(), new Date().toISOString());
}
