import { connection } from "next/server";

import { fetchAlertHours, alertPointKey, isInMongolia, roundAlertPoint } from "@/features/alerts/alert-forecast";
import { evaluateAlerts } from "@/features/alerts/alert-rules";
import type { WeatherAlert } from "@/features/alerts/alert-rules";

/**
 * Model-based alerts for one point, for the in-app banner. Works without
 * the push backend. The point is rounded to ~5 km before it leaves here.
 */
const CACHE_MS = 30 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 300;

interface Payload {
  readonly fetchedAt: string;
  readonly alerts: readonly WeatherAlert[];
}

const cache = new Map<string, { readonly payload: Payload; readonly storedAt: number }>();

function json(body: unknown, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl },
  });
}

export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const point = { latitude: Number(params.get("lat")), longitude: Number(params.get("lon")) };
  if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || !isInMongolia(point)) {
    return json({ error: "Байршил Монголын нутаг дэвсгэрт байх ёстой." }, 400, "no-store");
  }
  const rounded = roundAlertPoint(point);
  const key = alertPointKey(rounded);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.storedAt < CACHE_MS) return json(cached.payload, 200, "public, max-age=600");
  try {
    const hours = (await fetchAlertHours([rounded])).get(key) ?? [];
    const payload: Payload = {
      fetchedAt: new Date().toISOString(),
      alerts: evaluateAlerts(hours, Date.now()),
    };
    cache.delete(key);
    cache.set(key, { payload, storedAt: Date.now() });
    while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
    return json(payload, 200, "public, max-age=600");
  } catch {
    return json({ error: "Анхааруулга шалгах мэдээ татагдсангүй." }, 502, "no-store");
  }
}
