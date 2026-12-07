import { connection } from "next/server";

import { BORDER_BUFFER_KM, isFirmsCsv, isNearMongolia, normalizeFirmsCsv } from "@/features/fire/firms";
import type { FireHotspot, FireHotspotPayload } from "@/features/fire/firms";

/**
 * NASA FIRMS active fires near Mongolia. The MAP_KEY stays on the server
 * (NASA_FIRMS_MAP_KEY). Three VIIRS satellites give several passes a day;
 * results are filtered to Mongolia's outline plus BORDER_BUFFER_KM and
 * cached for 15 minutes (FIRMS updates within ~3 h of a pass).
 */
const FIRMS_SITE = "https://firms.modaps.eosdis.nasa.gov/";
const PRODUCTS = ["VIIRS_SNPP_NRT", "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"] as const;
/** west,south,east,north: Mongolia's extent with room for the buffer. */
const AREA = "87,41,120.6,52.8";
const DAYS = 2;
const CACHE_MS = 15 * 60 * 1_000;
const STALE_MS = 3 * 60 * 60 * 1_000;
const MAX_HOTSPOTS = 2_000;

let cached: { payload: FireHotspotPayload; storedAt: number } | null = null;

function json(body: FireHotspotPayload, status: number, cacheControl: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cacheControl },
  });
}

function base(): Omit<FireHotspotPayload, "configured" | "hotspots" | "messageMn"> {
  return {
    fetchedAt: new Date().toISOString(),
    source: { name: "NASA FIRMS", url: FIRMS_SITE, products: PRODUCTS, provenance: "satellite" },
    windowHours: DAYS * 24,
    bufferKm: BORDER_BUFFER_KM,
  };
}

class FirmsKeyError extends Error {}

async function fetchProduct(mapKey: string, product: string): Promise<readonly FireHotspot[]> {
  const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(mapKey)}/${product}/${AREA}/${DAYS}`;
  const response = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "text/csv" },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  if (!response.ok || !isFirmsCsv(text)) {
    if (/map_key/i.test(text)) throw new FirmsKeyError(text.slice(0, 80));
    throw new Error(`NASA FIRMS ${product} ${response.status}`);
  }
  return normalizeFirmsCsv(text);
}

export async function GET() {
  await connection();
  const mapKey = process.env.NASA_FIRMS_MAP_KEY?.trim();
  if (!mapKey) {
    return json({
      ...base(),
      configured: false,
      hotspots: [],
      messageMn: "NASA FIRMS түлхүүр (MAP_KEY) тохируулаагүй тул галын цэг харуулах боломжгүй. Хуурамч цэг харуулахгүй.",
    }, 200, "public, max-age=60");
  }
  if (cached && Date.now() - cached.storedAt < CACHE_MS) {
    return json(cached.payload, 200, "public, max-age=300");
  }

  const results = await Promise.allSettled(PRODUCTS.map((product) => fetchProduct(mapKey, product)));
  const succeeded = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (succeeded.length === 0) {
    const keyProblem = results.some((result) => result.status === "rejected" && result.reason instanceof FirmsKeyError);
    console.error("NASA FIRMS fetch failed", results.map((result) => (result.status === "rejected" ? String(result.reason) : "ok")));
    if (!keyProblem && cached && Date.now() - cached.storedAt < STALE_MS) {
      return json({ ...cached.payload, stale: true }, 200, "public, max-age=60");
    }
    return json({
      ...base(),
      configured: true,
      hotspots: [],
      messageMn: keyProblem
        ? "NASA FIRMS түлхүүр (MAP_KEY) буруу эсвэл хүчингүй байна."
        : "NASA FIRMS мэдээллийг одоогоор татаж чадсангүй. Дараа дахин оролдоно уу.",
    }, 502, "no-store");
  }

  const seen = new Set<string>();
  const hotspots = succeeded.flat()
    .filter((hotspot) => isNearMongolia(hotspot.latitude, hotspot.longitude))
    .filter((hotspot) => (seen.has(hotspot.id) ? false : (seen.add(hotspot.id), true)))
    .sort((left, right) => Date.parse(right.detectedAt) - Date.parse(left.detectedAt))
    .slice(0, MAX_HOTSPOTS);
  const partial = succeeded.length < PRODUCTS.length;
  const payload: FireHotspotPayload = {
    ...base(),
    configured: true,
    hotspots,
    messageMn: [
      hotspots.length
        ? "Хиймэл дагуулын дулааны цэг. Батлагдсан түймэр эсвэл түүний хил биш."
        : "Сүүлийн 48 цагт Монгол болон хилийн 25 км-т дулааны цэг илрээгүй.",
      partial ? "Нэг хиймэл дагуулын мэдээ татагдаагүй тул жагсаалт дутуу байж болно." : "",
    ].filter(Boolean).join(" "),
  };
  cached = { payload, storedAt: Date.now() };
  return json(payload, 200, "public, max-age=300");
}
