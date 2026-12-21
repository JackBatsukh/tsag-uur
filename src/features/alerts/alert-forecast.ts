// Used by the Worker, and by the browser only when the Worker cannot fetch.
import type { AlertHour } from "./alert-rules";

/**
 * Hourly forecast for alert checks, many points per request. Weather comes
 * from the Open-Meteo forecast (Best Match); surface dust from the
 * Open-Meteo air-quality API (CAMS). A failed dust request leaves dust
 * unknown instead of failing the check.
 */
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const HOURLY = "temperature_2m,apparent_temperature,precipitation,rain,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,visibility";
const POINTS_PER_REQUEST = 50;

export interface AlertPoint {
  readonly latitude: number;
  readonly longitude: number;
}

/** Points are rounded to 0.05° (~5 km) before storage or lookup. */
export function roundAlertPoint(point: AlertPoint): AlertPoint {
  return {
    latitude: Math.round(point.latitude * 20) / 20,
    longitude: Math.round(point.longitude * 20) / 20,
  };
}

export function alertPointKey(point: AlertPoint): string {
  return `${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}`;
}

export function isInMongolia(point: AlertPoint): boolean {
  return point.latitude >= 41 && point.latitude <= 52.5 && point.longitude >= 87 && point.longitude <= 120.5;
}

type Series = readonly (number | null)[];

interface ForecastLocation {
  readonly hourly: {
    readonly time: readonly number[];
    readonly temperature_2m: Series;
    readonly apparent_temperature: Series;
    readonly precipitation: Series;
    readonly rain: Series;
    readonly snowfall: Series;
    readonly weather_code: Series;
    readonly wind_speed_10m: Series;
    readonly wind_gusts_10m: Series;
    readonly visibility?: Series;
  };
}

interface DustLocation {
  readonly hourly: { readonly time: readonly number[]; readonly dust: Series };
}

const num = (series: Series | undefined, index: number): number | null => {
  const value = series?.[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

async function getJson<Body>(url: URL): Promise<Body[]> {
  const response = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  const body = await response.json() as Body | Body[];
  // One coordinate returns an object, several return an array.
  return Array.isArray(body) ? body : [body];
}

function pointUrl(base: string, points: readonly AlertPoint[], hourly: string): URL {
  const url = new URL(base);
  url.searchParams.set("latitude", points.map((point) => point.latitude.toFixed(2)).join(","));
  url.searchParams.set("longitude", points.map((point) => point.longitude.toFixed(2)).join(","));
  url.searchParams.set("hourly", hourly);
  url.searchParams.set("past_hours", "24");
  url.searchParams.set("forecast_hours", "25");
  url.searchParams.set("timeformat", "unixtime");
  return url;
}

async function fetchChunk(points: readonly AlertPoint[]): Promise<AlertHour[][]> {
  const forecastUrl = pointUrl(FORECAST_URL, points, HOURLY);
  forecastUrl.searchParams.set("wind_speed_unit", "ms");
  const [forecasts, dust] = await Promise.all([
    getJson<ForecastLocation>(forecastUrl),
    getJson<DustLocation>(pointUrl(AIR_QUALITY_URL, points, "dust")).catch(() => null),
  ]);
  if (forecasts.length !== points.length) throw new Error("Open-Meteo returned a different number of points");
  return forecasts.map((location, pointIndex) => {
    const dustByTime = new Map<number, number | null>();
    const dustLocation = dust?.[pointIndex];
    dustLocation?.hourly.time.forEach((time, index) => dustByTime.set(time, num(dustLocation.hourly.dust, index)));
    const { hourly } = location;
    return hourly.time.map((time, index) => ({
      time: new Date(time * 1_000).toISOString(),
      temperatureC: num(hourly.temperature_2m, index) ?? 0,
      apparentTemperatureC: num(hourly.apparent_temperature, index) ?? 0,
      precipitationMm: num(hourly.precipitation, index) ?? 0,
      rainMm: num(hourly.rain, index) ?? 0,
      snowfallCm: num(hourly.snowfall, index) ?? 0,
      weatherCode: num(hourly.weather_code, index) ?? -1,
      windSpeedMps: num(hourly.wind_speed_10m, index) ?? 0,
      windGustMps: num(hourly.wind_gusts_10m, index) ?? 0,
      visibilityM: num(hourly.visibility, index),
      dustUgM3: dustByTime.get(time) ?? null,
    }));
  });
}

/** Hourly forecast per point key (see `alertPointKey`). Throws if the weather request fails. */
export async function fetchAlertHours(points: readonly AlertPoint[]): Promise<Map<string, AlertHour[]>> {
  const unique = [...new Map(points.map((point) => [alertPointKey(point), point])).values()];
  const result = new Map<string, AlertHour[]>();
  for (let start = 0; start < unique.length; start += POINTS_PER_REQUEST) {
    const chunk = unique.slice(start, start + POINTS_PER_REQUEST);
    const hours = await fetchChunk(chunk);
    chunk.forEach((point, index) => result.set(alertPointKey(point), hours[index] ?? []));
  }
  return result;
}
