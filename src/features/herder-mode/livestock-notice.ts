import { bearingDegrees, compassLabelMn, distanceKm } from "../location/places.ts";

import { LIVESTOCK_SPECIES, MAX_RADIUS_KM } from "./livestock-species.ts";

/**
 * A missing-livestock notice: what a herder sends to people near the search
 * zone, and the rules for who is near it. Pure functions shared by the
 * browser (building, showing) and the Worker (validating, matching).
 */

/** Saved places are rounded to ~5 km and households graze around them. */
export const NOTICE_MARGIN_KM = 5;
export const NOTICE_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
/** Points kept per zone ring; plenty for a zone tens of km wide. */
const MAX_RING_POINTS = 40;
const MAX_SIGHTING_AGE_MS = 7 * 24 * 60 * 60 * 1_000;
const KM_PER_DEGREE = 111.32;

type LonLat = readonly [number, number];
interface LatLon { readonly latitude: number; readonly longitude: number }

export interface NoticeRing {
  readonly probability: number;
  readonly polygon: readonly LonLat[];
}

export interface NoticeDetails {
  readonly species: string;
  readonly count: number;
  /** Colour, brand, ear marks. */
  readonly marks: string;
  /** Where the animals were last seen, in words. */
  readonly place: string;
  /** ISO time of the last sighting. */
  readonly lastSeen: string;
  /** Eight digits. */
  readonly phone: string;
  readonly origin: LatLon;
  readonly centre: LatLon;
  /** Zone rings, any order; the largest decides who is near. */
  readonly rings: readonly NoticeRing[];
}

/** GET /api/livestock-notice?id= */
export type NoticeView =
  | { readonly status: "open"; readonly details: NoticeDetails; readonly createdAt: string }
  | { readonly status: "found" }
  | { readonly status: "gone" };

/** What only the owner sees. */
export interface NoticeProgress {
  readonly status: "sending" | "done" | "found" | "gone";
  readonly sent: number;
}

/** "+976 9911-2233" → "99112233"; null when it is not a Mongolian number. */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[\s()+-]/g, "").replace(/^976(?=\d{8}$)/, "");
  return /^[5-9]\d{7}$/.test(digits) ? digits : null;
}

/** Evenly thins a closed ring; three decimals are about 100 m. */
export function thinRing(polygon: readonly LonLat[], maximum = MAX_RING_POINTS): LonLat[] {
  const step = Math.max(1, polygon.length / maximum);
  const points: LonLat[] = [];
  for (let index = 0; index < maximum && Math.floor(index * step) < polygon.length; index += 1) {
    const [longitude, latitude] = polygon[Math.floor(index * step)]!;
    points.push([Math.round(longitude * 1_000) / 1_000, Math.round(latitude * 1_000) / 1_000]);
  }
  return points;
}

/** Distance from a point to a polygon in km; 0 inside. */
export function distanceToZoneKm(point: LatLon, polygon: readonly LonLat[]): number {
  if (polygon.length < 3) return Number.POSITIVE_INFINITY;
  const perLongitude = KM_PER_DEGREE * Math.cos((point.latitude * Math.PI) / 180);
  const local = polygon.map(([longitude, latitude]) => [
    (longitude - point.longitude) * perLongitude,
    (latitude - point.latitude) * KM_PER_DEGREE,
  ] as const);
  let inside = false;
  let nearest = Number.POSITIVE_INFINITY;
  for (let index = 0, previous = local.length - 1; index < local.length; previous = index, index += 1) {
    const [ax, ay] = local[previous]!;
    const [bx, by] = local[index]!;
    // Does the edge cross the ray from the point (0, 0) to the east?
    if ((ay > 0) !== (by > 0) && ax - (ay * (bx - ax)) / (by - ay) > 0) inside = !inside;
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    const along = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0;
    nearest = Math.min(nearest, Math.hypot(ax + along * dx, ay + along * dy));
  }
  return inside ? 0 : nearest;
}

export function outerRing(details: Pick<NoticeDetails, "rings">): readonly LonLat[] {
  return [...details.rings].sort((left, right) => right.probability - left.probability)[0]?.polygon ?? [];
}

/** Box around the zone and its margin, for the database query. */
export function noticeBox(polygon: readonly LonLat[]): { south: number; north: number; west: number; east: number } {
  const latitudes = polygon.map(([, latitude]) => latitude);
  const longitudes = polygon.map(([longitude]) => longitude);
  const north = Math.max(...latitudes) + NOTICE_MARGIN_KM / KM_PER_DEGREE;
  const margin = NOTICE_MARGIN_KM / (KM_PER_DEGREE * Math.cos((north * Math.PI) / 180));
  return {
    south: Math.min(...latitudes) - NOTICE_MARGIN_KM / KM_PER_DEGREE,
    north,
    west: Math.min(...longitudes) - margin,
    east: Math.max(...longitudes) + margin,
  };
}

/** The person's saved place nearest to the zone, or null when none is near it. */
export function nearestPoint<Point extends LatLon>(points: readonly Point[], polygon: readonly LonLat[]): Point | null {
  let best: Point | null = null;
  let bestKm = NOTICE_MARGIN_KM;
  for (const point of points) {
    const km = distanceToZoneKm(point, polygon);
    if (km <= bestKm && (best === null || km < bestKm)) {
      best = point;
      bestKm = km;
    }
  }
  return best;
}

export function animalsMn(details: Pick<NoticeDetails, "species" | "count">): string {
  return `${details.count} ${details.species.toLowerCase()}`;
}

/** "Танаас ~8 км зүүн зүгт": from the reader's own place to the zone's centre. */
export function whereFromMn(point: LatLon, centre: LatLon): string {
  const km = distanceKm(point, centre);
  return km < 3 ? "Танай хавьд" : `Танаас ~${Math.round(km)} км ${compassLabelMn(bearingDegrees(point, centre))} зүгт`;
}

export function lostPushMessage(id: string, details: NoticeDetails, point: LatLon) {
  const lines = [`${whereFromMn(point, details.centre)} байж магадгүй (тооцоо).`];
  if (details.marks) lines.push(details.marks);
  lines.push(`Харсан бол ${details.phone} руу залгаарай.`);
  return { title: `Алга болсон мал: ${animalsMn(details)}`, body: lines.join("\n"), tag: `lost-${id}`, url: `/herder#lost=${id}` };
}

export function foundPushMessage(id: string) {
  return { title: "Мал олдлоо", body: "Хайж байсан мал олдсон. Тусалсанд баярлалаа.", tag: `lost-${id}`, url: `/herder#lost=${id}` };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function cleanText(value: unknown, maximum: number): string {
  // Control characters could fake extra lines in a notification.
  return typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, maximum) : "";
}

const LINK = /https?:|www\.|[a-z0-9-]\.(com|mn|net|org|ru|cn|info|io|me)\b/i;

function parsePoint(value: unknown): LatLon | null {
  if (!isRecord(value) || typeof value.latitude !== "number" || typeof value.longitude !== "number") return null;
  const { latitude, longitude } = value;
  return latitude >= 41 && latitude <= 52.5 && longitude >= 87 && longitude <= 120.5
    ? { latitude: Math.round(latitude * 1_000) / 1_000, longitude: Math.round(longitude * 1_000) / 1_000 }
    : null;
}

/** Validates what a browser sent; the texts reach other people's phones. */
export function parseNoticeDetails(body: unknown, now: number): NoticeDetails | { readonly error: string } {
  if (!isRecord(body)) return { error: "Мэдээлэл буруу байна." };
  if (body.consent !== true) return { error: "Дугаар, малын мэдээллээ харуулах зөвшөөрлийг тэмдэглэнэ үү." };
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  if (!phone) return { error: "Утасны 8 оронтой дугаараа зөв оруулна уу." };
  const species = LIVESTOCK_SPECIES.find((item) => item.labelMn === body.species)?.labelMn;
  if (!species) return { error: "Малын төрлөө сонгоно уу." };
  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 5_000) return { error: "Малын тоогоо оруулна уу." };
  const time = typeof body.lastSeen === "string" ? Date.parse(body.lastSeen) : Number.NaN;
  const slack = 60 * 60 * 1_000;
  if (!(time > now - MAX_SIGHTING_AGE_MS - slack && time < now + slack)) {
    return { error: "Сүүлд харсан цаг сүүлийн 7 хоногт байх ёстой." };
  }
  const marks = cleanText(body.marks, 120);
  const place = cleanText(body.place, 90);
  if (LINK.test(marks) || LINK.test(place)) return { error: "Тайлбарт вэб хаяг бичих боломжгүй." };
  const origin = parsePoint(body.origin);
  const centre = parsePoint(body.centre);
  if (!origin || !centre) return { error: "Байршил Монголын нутагт байх ёстой." };
  // No zone can be larger than the search distance the app allows.
  const reach = MAX_RADIUS_KM * 1.05;
  const rings = (Array.isArray(body.rings) ? body.rings : []).slice(0, 3).flatMap((ring): NoticeRing[] => {
    if (!isRecord(ring) || typeof ring.probability !== "number" || !(ring.probability > 0 && ring.probability < 1)) return [];
    if (!Array.isArray(ring.polygon) || ring.polygon.length < 3 || ring.polygon.length > MAX_RING_POINTS) return [];
    const valid = ring.polygon.every((point: unknown) => Array.isArray(point) && point.length === 2
      && Number.isFinite(point[0]) && Number.isFinite(point[1])
      && distanceKm(origin, { longitude: point[0] as number, latitude: point[1] as number }) <= reach);
    return valid ? [{ probability: ring.probability, polygon: thinRing(ring.polygon as LonLat[]) }] : [];
  });
  if (rings.length === 0 || distanceKm(origin, centre) > reach) return { error: "Хайх бүсээ эхлээд тооцоолно уу." };
  return { species, count, marks, place, lastSeen: new Date(time).toISOString(), phone, origin, centre, rings };
}
