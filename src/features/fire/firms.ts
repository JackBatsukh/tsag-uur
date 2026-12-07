/**
 * NASA FIRMS active-fire detections: CSV parsing, the Mongolia filter and
 * display helpers. A detection is a satellite thermal anomaly in a ~375 m
 * VIIRS pixel, not a confirmed fire or its perimeter.
 */

import { MONGOLIA_OUTLINE } from "./mongolia-outline.ts";

export interface FireHotspot {
  readonly id: string;
  readonly latitude: number;
  readonly longitude: number;
  /** UTC ISO time of the satellite pass. */
  readonly detectedAt: string;
  /** VIIRS: "l" | "n" | "h"; MODIS: 0–100 as text. */
  readonly confidence: string;
  readonly satellite: string;
  readonly instrument: string;
  /** Fire radiative power, MW. */
  readonly frpMw: number | null;
  readonly dayNight: "D" | "N" | null;
  readonly source: "NASA FIRMS";
}

export interface FireHotspotPayload {
  readonly configured: boolean;
  readonly fetchedAt: string;
  readonly source: {
    readonly name: "NASA FIRMS";
    readonly url: string;
    readonly products: readonly string[];
    readonly provenance: "satellite";
  };
  /** Detections from the last `windowHours`, inside Mongolia + `bufferKm`. */
  readonly windowHours: number;
  readonly bufferKm: number;
  readonly hotspots: readonly FireHotspot[];
  /** A refresh failed and this is an older copy. */
  readonly stale?: boolean;
  readonly messageMn: string;
}

/** Detections this far outside the border are kept (fires cross borders). */
export const BORDER_BUFFER_KM = 25;

function csvRow(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (character === "," && !quoted) {
      values.push(current);
      current = "";
    } else current += character;
  }
  values.push(current);
  return values;
}

/** FIRMS answers some errors (e.g. "Invalid MAP_KEY.") with 200 and plain text. */
export function isFirmsCsv(text: string): boolean {
  const header = text.trimStart().split(/\r?\n/, 1)[0]?.toLowerCase() ?? "";
  return header.includes("latitude") && header.includes("longitude");
}

export function normalizeFirmsCsv(csv: string): readonly FireHotspot[] {
  const lines = csv.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = csvRow(lines[0]!).map((value) => value.trim().toLowerCase());
  const position = (name: string) => headers.indexOf(name);
  const latitudeIndex = position("latitude");
  const longitudeIndex = position("longitude");
  const dateIndex = position("acq_date");
  const timeIndex = position("acq_time");
  if ([latitudeIndex, longitudeIndex, dateIndex, timeIndex].some((index) => index < 0)) return [];
  const frpIndex = position("frp");
  const dayNightIndex = position("daynight");

  return lines.slice(1).flatMap((line) => {
    const values = csvRow(line);
    const latitude = Number(values[latitudeIndex]);
    const longitude = Number(values[longitudeIndex]);
    const date = values[dateIndex];
    const time = (values[timeIndex] ?? "").padStart(4, "0");
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !date || !/^\d{4}$/.test(time)) return [];
    const detectedAt = new Date(`${date}T${time.slice(0, 2)}:${time.slice(2)}:00Z`);
    if (Number.isNaN(detectedAt.getTime())) return [];
    const frp = frpIndex >= 0 ? Number(values[frpIndex]) : Number.NaN;
    const dayNight = dayNightIndex >= 0 ? values[dayNightIndex]?.trim().toUpperCase() : "";
    const satellite = values[position("satellite")]?.trim() || "unknown";
    return [{
      id: `${satellite}-${date}-${time}-${latitude.toFixed(4)}-${longitude.toFixed(4)}`,
      latitude,
      longitude,
      detectedAt: detectedAt.toISOString(),
      confidence: values[position("confidence")]?.trim() || "unknown",
      satellite,
      instrument: values[position("instrument")]?.trim() || "VIIRS",
      frpMw: Number.isFinite(frp) ? frp : null,
      dayNight: dayNight === "D" || dayNight === "N" ? dayNight : null,
      source: "NASA FIRMS" as const,
    }];
  });
}

const KM_PER_DEGREE = 111.32;

function insideOutline(latitude: number, longitude: number): boolean {
  let inside = false;
  const ring = MONGOLIA_OUTLINE;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index]!;
    const [x2, y2] = ring[previous]!;
    if ((y1 > latitude) !== (y2 > latitude) && longitude < ((x2 - x1) * (latitude - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

/** Shortest distance from the point to the outline, km (local flat projection). */
function distanceToOutlineKm(latitude: number, longitude: number): number {
  const kmPerLongitude = KM_PER_DEGREE * Math.cos((latitude * Math.PI) / 180);
  const project = ([lon, lat]: readonly [number, number]) => [(lon - longitude) * kmPerLongitude, (lat - latitude) * KM_PER_DEGREE] as const;
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < MONGOLIA_OUTLINE.length; index += 1) {
    const [ax, ay] = project(MONGOLIA_OUTLINE[index]!);
    const [bx, by] = project(MONGOLIA_OUTLINE[(index + 1) % MONGOLIA_OUTLINE.length]!);
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/** Inside Mongolia, or within `bufferKm` of its border. */
export function isNearMongolia(latitude: number, longitude: number, bufferKm = BORDER_BUFFER_KM): boolean {
  if (insideOutline(latitude, longitude)) return true;
  // Cheap reject before the exact distance: Mongolia spans 41.5–52.2°N, 87.7–119.9°E.
  if (latitude < 41 || latitude > 52.8 || longitude < 87 || longitude > 120.6) return false;
  return distanceToOutlineKm(latitude, longitude) <= bufferKm;
}

/** "45 минутын өмнө", "3 цагийн өмнө", "1 өдөр 4 цагийн өмнө". */
export function formatAgeMn(detectedAt: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(detectedAt)) / 60_000));
  if (minutes < 60) return `${minutes} минутын өмнө`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} цагийн өмнө`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} өдөр ${rest} цагийн өмнө` : `${days} өдрийн өмнө`;
}

/** VIIRS l/n/h or MODIS 0–100 → Mongolian level. */
export function confidenceLabelMn(confidence: string): string {
  const value = confidence.trim().toLowerCase();
  if (value === "h" || value === "high") return "өндөр";
  if (value === "n" || value === "nominal") return "дунд";
  if (value === "l" || value === "low") return "бага";
  const numeric = Number(value);
  if (Number.isFinite(numeric) && value !== "") return numeric >= 80 ? "өндөр" : numeric >= 30 ? "дунд" : "бага";
  return "тодорхойгүй";
}
