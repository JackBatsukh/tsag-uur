import { errorMessage, json, log, NO_STORE } from "../http";
import { allowRequest } from "../objects/rate-limiter";

import { fetchLivestockHistory } from "@/features/herder-mode/fetch-livestock-weather";
import { MAX_SIGHTING_AGE_MS } from "@/features/herder-mode/safety";

function parseCoordinate(value: string | null, min: number, max: number): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

/** GET /api/livestock-search?lat=&lon=&lastSeen= — archived hourly weather since the last sighting. */
export async function livestockSearch(request: Request, env: Env): Promise<Response> {
  const requestUrl = new URL(request.url);
  const latitude = parseCoordinate(requestUrl.searchParams.get("lat"), -90, 90);
  const longitude = parseCoordinate(requestUrl.searchParams.get("lon"), -180, 180);
  const lastSeenValue = requestUrl.searchParams.get("lastSeen");
  const lastSeenMs = lastSeenValue ? Date.parse(lastSeenValue) : Number.NaN;
  const nowMs = Date.now();
  const earliestAllowed = nowMs - MAX_SIGHTING_AGE_MS;

  if (latitude === null || longitude === null) {
    return json({ error: "Сүүлд харсан газрын координат хүчинтэй биш байна." }, 400);
  }
  if (!Number.isFinite(lastSeenMs) || lastSeenMs < earliestAllowed || lastSeenMs > nowMs + 60 * 60 * 1000) {
    return json({ error: "Сүүлд харсан цагийг одооноос өмнөх 7 хоногийн дотор сонгоно уу." }, 400);
  }

  if (!await allowRequest(env, request, "upstream")) {
    return json({ error: "Хэт олон хүсэлт ирлээ. Нэг минутын дараа дахин оролдоно уу." }, 429, NO_STORE, { "Retry-After": "60" });
  }

  try {
    const payload = await fetchLivestockHistory(latitude, longitude, lastSeenMs, nowMs);
    if (!payload) return json({ error: "Сонгосон хугацааны цаг агаарын архив олдсонгүй." }, 404);
    return json(payload, 200, "private, no-store");
  } catch (error) {
    log("error", "livestock_search.failed", { error: errorMessage(error) });
    return json({ error: "Өнгөрсөн цаг агаарын мэдээлэл татаж чадсангүй. Мэдээний эх сурвалж түр завгүй байна. Дараа дахин оролдоно уу." }, 502);
  }
}
