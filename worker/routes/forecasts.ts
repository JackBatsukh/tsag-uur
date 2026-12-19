import { alertPointKey, fetchAlertHours, isInMongolia, roundAlertPoint } from "@/features/alerts/alert-forecast";
import { evaluateAlerts } from "@/features/alerts/alert-rules";
import type { WeatherAlert } from "@/features/alerts/alert-rules";
import {
  FARM_DAILY_VARIABLES,
  FARM_FORECAST_DAYS,
  FARM_HOURLY_VARIABLES,
  FARM_PAST_DAYS,
  normalizeOpenMeteoFarm,
} from "@/features/farmer-mode/farm-forecast";
import type { FarmForecast } from "@/features/farmer-mode/farm-forecast";
import { fetchPointForecast } from "@/features/weather-point/fetch-point-forecast";
import { insidePointBounds, roundToGrid } from "@/features/weather-point/point-forecast";
import type { PointForecast } from "@/features/weather-point/point-forecast";

import { EdgeCache, UpstreamRefused } from "../cache";
import { errorMessage, json, log, NO_STORE, numberParam } from "../http";
import { allowRequest } from "../objects/rate-limiter";

const MINUTE = 60 * 1_000;

const pointCache = new EdgeCache<PointForecast>("point-v1", { freshMs: 30 * MINUTE, staleMs: 6 * 60 * MINUTE, maxEntries: 500 });
const farmCache = new EdgeCache<FarmForecast>("farm-v1", { freshMs: 30 * MINUTE, staleMs: 6 * 60 * MINUTE, maxEntries: 300 });
const alertCache = new EdgeCache<{ fetchedAt: string; alerts: readonly WeatherAlert[] }>(
  "alerts-v1",
  // An alert older than 30 min is not shown: no stale fallback here.
  { freshMs: 30 * MINUTE, staleMs: 30 * MINUTE, maxEntries: 300 },
);

const TOO_MANY = { error: "Хэт олон хүсэлт ирлээ. Нэг минутын дараа дахин оролдоно уу." };

function upstreamGuard(env: Env, request: Request): () => Promise<void> {
  return async () => {
    if (!await allowRequest(env, request, "upstream")) throw new UpstreamRefused("rate limited");
  };
}

function tooMany(): Response {
  return json(TOO_MANY, 429, NO_STORE, { "Retry-After": "60" });
}

/** GET /api/point-forecast?lat=&lon= — now, 48 h and 10 days (Open-Meteo Best Match), 0.05° rounding. */
export async function pointForecast(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const latitude = numberParam(params, "lat");
  const longitude = numberParam(params, "lon");
  if (!insidePointBounds(latitude, longitude)) {
    return json({ error: "Байршил Монголын нутаг дэвсгэрт байх ёстой." }, 400);
  }
  const rounded = { latitude: roundToGrid(latitude), longitude: roundToGrid(longitude) };
  try {
    const result = await pointCache.get(
      `${rounded.latitude},${rounded.longitude}`,
      () => fetchPointForecast(rounded.latitude, rounded.longitude),
      ctx,
      upstreamGuard(env, request),
    );
    return result.stale
      ? json({ ...result.value, stale: true }, 200, "public, max-age=60")
      : json(result.value, 200, "public, max-age=600");
  } catch (error) {
    if (error instanceof UpstreamRefused) return tooMany();
    log("error", "point_forecast.failed", { error: errorMessage(error) });
    return json({ error: "Урьдчилсан мэдээ татаж чадсангүй. Дараа дахин оролдоно уу." }, 502);
  }
}

// Mongolia with a margin; fields elsewhere are out of scope.
const FARM_BOUNDS = { south: 41, north: 52.5, west: 87, east: 120.5 } as const;

async function fetchFarmForecast(latitude: number, longitude: number): Promise<FarmForecast> {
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

/** GET /api/farm-forecast?lat=&lon= — field forecast, ~1 km rounding. */
export async function farmForecast(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const latitude = numberParam(params, "lat");
  const longitude = numberParam(params, "lon");
  if (
    !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || latitude < FARM_BOUNDS.south || latitude > FARM_BOUNDS.north
    || longitude < FARM_BOUNDS.west || longitude > FARM_BOUNDS.east
  ) {
    return json({ error: "Талбайн байршил Монголын нутаг дэвсгэрт байх ёстой." }, 400);
  }
  // ~1 km rounding: nearby fields share a cache entry, and the provider
  // never receives a more precise location than it needs.
  const rounded = { latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100 };
  try {
    const result = await farmCache.get(
      `${rounded.latitude},${rounded.longitude}`,
      () => fetchFarmForecast(rounded.latitude, rounded.longitude),
      ctx,
      upstreamGuard(env, request),
    );
    return result.stale
      ? json({ ...result.value, stale: true }, 200, "public, max-age=60")
      : json(result.value, 200, "public, max-age=600");
  } catch (error) {
    if (error instanceof UpstreamRefused) return tooMany();
    log("error", "farm_forecast.failed", { error: errorMessage(error) });
    return json({ error: "Урьдчилсан төлөв татаж чадсангүй. Дараа дахин оролдоно уу." }, 502);
  }
}

/** GET /api/alerts?lat=&lon= — model-based alerts for the in-app banner (~5 km rounding). */
export async function pointAlerts(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const point = { latitude: numberParam(params, "lat"), longitude: numberParam(params, "lon") };
  if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || !isInMongolia(point)) {
    return json({ error: "Байршил Монголын нутаг дэвсгэрт байх ёстой." }, 400);
  }
  const rounded = roundAlertPoint(point);
  const key = alertPointKey(rounded);
  try {
    const result = await alertCache.get(
      key,
      async () => ({
        fetchedAt: new Date().toISOString(),
        alerts: evaluateAlerts((await fetchAlertHours([rounded])).get(key) ?? [], Date.now()),
      }),
      ctx,
      upstreamGuard(env, request),
    );
    return json(result.value, 200, "public, max-age=600");
  } catch (error) {
    if (error instanceof UpstreamRefused) return tooMany();
    log("error", "alerts.failed", { error: errorMessage(error) });
    return json({ error: "Анхааруулга шалгах мэдээ татагдсангүй." }, 502);
  }
}
