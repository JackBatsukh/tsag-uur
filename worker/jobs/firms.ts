import { BORDER_BUFFER_KM, isFirmsCsv, isNearMongolia, normalizeFirmsCsv } from "@/features/fire/firms";
import type { FireHotspot, FireHotspotPayload } from "@/features/fire/firms";

/**
 * NASA FIRMS active fires near Mongolia. The MAP_KEY is a Worker secret
 * (NASA_FIRMS_MAP_KEY). Each VIIRS product is fetched and filtered in its own
 * job step (a busy fire season can mean thousands of CSV rows), then merged
 * and stored in KV, which /api/fire-hotspots serves.
 */
export const FIRMS_SITE = "https://firms.modaps.eosdis.nasa.gov/";
export const FIRMS_PRODUCTS = ["VIIRS_SNPP_NRT", "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT"] as const;
/** west,south,east,north: Mongolia's extent with room for the buffer. */
const AREA = "87,41,120.6,52.8";
export const FIRMS_DAYS = 2;
const MAX_HOTSPOTS = 2_000;
export const FIRMS_KV_KEY = "firms:latest:v1";

export interface FirmsSnapshot {
  /** null only when no refresh has ever succeeded and the key was refused. */
  readonly payload: FireHotspotPayload | null;
  readonly storedAt: number;
  /** Set when the last refresh failed because the key was refused. */
  readonly keyProblem?: boolean;
}

export type FirmsPart =
  | { readonly ok: true; readonly hotspots: readonly FireHotspot[] }
  | { readonly ok: false; readonly keyProblem: boolean; readonly error: string };

export function firmsBase(): Omit<FireHotspotPayload, "configured" | "hotspots" | "messageMn"> {
  return {
    fetchedAt: new Date().toISOString(),
    source: { name: "NASA FIRMS", url: FIRMS_SITE, products: FIRMS_PRODUCTS, provenance: "satellite" },
    windowHours: FIRMS_DAYS * 24,
    bufferKm: BORDER_BUFFER_KM,
  };
}

/** One product: fetch, parse and keep only detections near Mongolia. Never throws. */
export async function fetchFirmsPart(mapKey: string, product: string): Promise<FirmsPart> {
  try {
    const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(mapKey)}/${product}/${AREA}/${FIRMS_DAYS}`;
    const response = await fetch(url, { headers: { Accept: "text/csv" }, signal: AbortSignal.timeout(15_000) });
    const text = await response.text();
    if (!response.ok || !isFirmsCsv(text)) {
      return { ok: false, keyProblem: /map_key/i.test(text), error: `NASA FIRMS ${product} ${response.status}` };
    }
    return { ok: true, hotspots: normalizeFirmsCsv(text).filter((hotspot) => isNearMongolia(hotspot.latitude, hotspot.longitude)) };
  } catch (error) {
    return { ok: false, keyProblem: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Merges the product parts; null when every product failed. */
export function mergeFirms(parts: readonly FirmsPart[]): FireHotspotPayload | null {
  const succeeded = parts.flatMap((part) => (part.ok ? [part.hotspots] : []));
  if (succeeded.length === 0) return null;
  const seen = new Set<string>();
  const hotspots = succeeded.flat()
    .filter((hotspot) => (seen.has(hotspot.id) ? false : (seen.add(hotspot.id), true)))
    .sort((left, right) => Date.parse(right.detectedAt) - Date.parse(left.detectedAt))
    .slice(0, MAX_HOTSPOTS);
  const partial = succeeded.length < FIRMS_PRODUCTS.length;
  return {
    ...firmsBase(),
    configured: true,
    hotspots,
    messageMn: [
      hotspots.length
        ? "Хиймэл дагуулын дулааны цэг. Батлагдсан түймэр эсвэл түүний хил биш."
        : "Сүүлийн 48 цагт Монгол болон хилийн 25 км-т дулааны цэг илрээгүй.",
      partial ? "Нэг хиймэл дагуулын мэдээ татагдаагүй тул жагсаалт дутуу байж болно." : "",
    ].filter(Boolean).join(" "),
  };
}
