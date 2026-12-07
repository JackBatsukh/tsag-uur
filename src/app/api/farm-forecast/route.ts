import { connection } from "next/server";

import {
  FARM_DAILY_VARIABLES,
  FARM_FORECAST_DAYS,
  FARM_HOURLY_VARIABLES,
  FARM_PAST_DAYS,
  normalizeOpenMeteoFarm,
} from "@/features/farmer-mode/farm-forecast";
import type { FarmForecast } from "@/features/farmer-mode/farm-forecast";

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const CACHE_MS = 30 * 60 * 1_000;
const STALE_MS = 6 * 60 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 300;
// Mongolia with a margin; fields elsewhere are out of scope.
const BOUNDS = { south: 41, north: 52.5, west: 87, east: 120.5 } as const;

interface CacheEntry {
  readonly forecast: FarmForecast;
  readonly storedAt: number;
}

const cache = new Map<string, CacheEntry>();

function json(body: unknown, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl },
  });
}

function remember(key: string, forecast: FarmForecast): void {
  cache.delete(key);
  cache.set(key, { forecast, storedAt: Date.now() });
  // Map keeps insertion order: drop the oldest entries first.
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
}

async function fetchForecast(latitude: number, longitude: number): Promise<FarmForecast> {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", latitude.toFixed(2));
  url.searchParams.set("longitude", longitude.toFixed(2));
  url.searchParams.set("timezone", "Asia/Ulaanbaatar");
  url.searchParams.set("wind_speed_unit", "ms");
  url.searchParams.set("past_days", String(FARM_PAST_DAYS));
  url.searchParams.set("forecast_days", String(FARM_FORECAST_DAYS));
  url.searchParams.set("current", "temperature_2m");
  url.searchParams.set("daily", FARM_DAILY_VARIABLES.join(","));
  url.searchParams.set("hourly", FARM_HOURLY_VARIABLES.join(","));
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
  return normalizeOpenMeteoFarm(await response.json(), new Date().toISOString());
}

export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const latitude = Number(params.get("lat"));
  const longitude = Number(params.get("lon"));
  if (
    !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || latitude < BOUNDS.south || latitude > BOUNDS.north
    || longitude < BOUNDS.west || longitude > BOUNDS.east
  ) {
    return json({ error: "Талбайн байршил Монголын нутаг дэвсгэрт байх ёстой." }, 400, "no-store");
  }
  // ~1 km rounding: nearby fields share a cache entry, and the provider
  // never receives a more precise location than it needs.
  const rounded = { latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100 };
  const key = `${rounded.latitude},${rounded.longitude}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.storedAt < CACHE_MS) {
    return json(cached.forecast, 200, "public, max-age=600");
  }
  try {
    const forecast = await fetchForecast(rounded.latitude, rounded.longitude);
    remember(key, forecast);
    return json(forecast, 200, "public, max-age=600");
  } catch (error) {
    console.error("Farm forecast fetch failed", error);
    if (cached && Date.now() - cached.storedAt < STALE_MS) {
      return json({ ...cached.forecast, stale: true }, 200, "public, max-age=60");
    }
    return json({ error: "Урьдчилсан төлөв татаж чадсангүй. Дараа дахин оролдоно уу." }, 502, "no-store");
  }
}
