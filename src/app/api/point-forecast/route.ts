import { connection } from "next/server";

import { fetchPointForecast } from "@/features/weather-point/fetch-point-forecast";
import { insidePointBounds, roundToGrid } from "@/features/weather-point/point-forecast";
import type { PointForecast } from "@/features/weather-point/point-forecast";

const CACHE_MS = 30 * 60 * 1_000;
const STALE_MS = 6 * 60 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry {
  readonly forecast: PointForecast;
  readonly storedAt: number;
}

const cache = new Map<string, CacheEntry>();

function json(body: unknown, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl },
  });
}

function remember(key: string, forecast: PointForecast): void {
  cache.delete(key);
  cache.set(key, { forecast, storedAt: Date.now() });
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
}

/**
 * GET /api/point-forecast?lat=&lon= — now, 48 h and 10 days for one place in
 * Mongolia (Open-Meteo Best Match). Additive; no other route changed.
 */
export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const latitude = Number(params.get("lat"));
  const longitude = Number(params.get("lon"));
  if (!insidePointBounds(latitude, longitude)) {
    return json({ error: "Байршил Монголын нутаг дэвсгэрт байх ёстой." }, 400, "no-store");
  }
  const rounded = { latitude: roundToGrid(latitude), longitude: roundToGrid(longitude) };
  const key = `${rounded.latitude},${rounded.longitude}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.storedAt < CACHE_MS) {
    return json(cached.forecast, 200, "public, max-age=600");
  }
  try {
    const forecast = await fetchPointForecast(rounded.latitude, rounded.longitude);
    remember(key, forecast);
    return json(forecast, 200, "public, max-age=600");
  } catch (error) {
    console.error("Point forecast fetch failed", error);
    if (cached && Date.now() - cached.storedAt < STALE_MS) {
      return json({ ...cached.forecast, stale: true }, 200, "public, max-age=60");
    }
    return json({ error: "Урьдчилсан мэдээ татаж чадсангүй. Дараа дахин оролдоно уу." }, 502, "no-store");
  }
}
