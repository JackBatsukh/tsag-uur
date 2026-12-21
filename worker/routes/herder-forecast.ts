import { errorMessage, json, log, NO_STORE } from "../http";
import { allowRequest } from "../objects/rate-limiter";

import { fetchHerderForecast } from "@/features/herder-mode/fetch-herder-forecast";

function parseCoordinate(value: string | null, min: number, max: number): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

/** GET /api/herder-forecast?lat=&lon= — current + 36 h and four 12 km direction summaries. */
export async function herderForecast(request: Request, env: Env): Promise<Response> {
  const requestUrl = new URL(request.url);
  const latitude = parseCoordinate(requestUrl.searchParams.get("lat"), -90, 90);
  const longitude = parseCoordinate(requestUrl.searchParams.get("lon"), -180, 180);

  if (latitude === null || longitude === null) {
    return json({ error: "Байршлын өргөрөг, уртраг хүчинтэй биш байна." }, 400);
  }

  if (!await allowRequest(env, request, "upstream")) {
    return json({ error: "Хэт олон хүсэлт ирлээ. Нэг минутын дараа дахин оролдоно уу." }, 429, NO_STORE, { "Retry-After": "60" });
  }

  try {
    return json(await fetchHerderForecast(latitude, longitude), 200, "private, no-store");
  } catch (error) {
    log("error", "herder_forecast.failed", { error: errorMessage(error) });
    return json({ error: "Цаг агаарын бодит төлөвийг одоогоор татаж чадсангүй. Мэдээний эх сурвалж түр завгүй байна. Дараа дахин оролдоно уу." }, 502);
  }
}
