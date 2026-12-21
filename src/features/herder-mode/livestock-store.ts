"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { requestWeather, roundedKm } from "@/lib/weather-request";

import { LIVESTOCK_CHANGE_EVENT, subscribeLivestock } from "./livestock-map-flag";
import type { LivestockWeatherHour } from "./livestock-estimate";
import { MAX_RADIUS_KM, MIN_RADIUS_KM, speciesByLabel } from "./livestock-species";
import { sightingTimeProblem } from "./safety";
import { decodeNaturalZones } from "./natural-zones";
import type { NaturalZoneFile, NaturalZoneMap } from "./natural-zones";
import { assembleTerrain, demTilesFor, terrainRadiusFor } from "./terrain";
import type { TerrainGrid, WaterFeatures } from "./terrain";
import type { LivestockSearchPayload, LivestockSighting, MissingLivestockDraft, WindHour } from "./types";

/**
 * The missing-livestock draft and the weather fetched for it, shared by the
 * herder screen and the main map. Both live only in this browser.
 */
const DRAFT_KEY = "tsag-uur-herder-v2-livestock";
const WEATHER_KEY = "tsag-uur-livestock-weather-v1";
const TERRAIN_KEY = "tsag-uur-livestock-terrain-v2";
const MAX_PREVIOUS_SIGHTINGS = 5;

export const EMPTY_LIVESTOCK_DRAFT: MissingLivestockDraft = {
  species: "Хонь",
  count: "",
  lastSeenTime: "",
  lastSeenPlace: "",
  directionNote: "",
  lastSeenLatitude: "",
  lastSeenLongitude: "",
  lastSeenPlaceLabel: "",
  observedDirectionDegrees: "",
  maxSearchKm: "",
  previousSightings: [],
};

export interface LivestockWeatherSnapshot {
  /** Sighting the weather belongs to; see `weatherKey`. */
  readonly key: string;
  readonly fetchedAt: string;
  readonly hours: readonly LivestockWeatherHour[];
  /** Hourly wind of the past 7 days; missing in snapshots stored before. */
  readonly windWeek?: readonly WindHour[];
}

const cache = new Map<string, { raw: string | null; value: unknown }>();

function readJson<Value>(key: string, parse: (raw: string) => Value | null, fallback: Value): Value {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    raw = null;
  }
  const cached = cache.get(key);
  if (cached && cached.raw === raw) return cached.value as Value;
  let value = fallback;
  if (raw !== null) {
    try {
      value = parse(raw) ?? fallback;
    } catch {
      value = fallback;
    }
  }
  cache.set(key, { raw, value });
  return value;
}

function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Storage full or blocked: keep the value in memory for this page so
    // the form stays editable.
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      raw = null;
    }
    cache.set(key, { raw, value });
    return false;
  } finally {
    window.dispatchEvent(new Event(LIVESTOCK_CHANGE_EVENT));
  }
}

function parseDraft(raw: string): MissingLivestockDraft {
  const stored = JSON.parse(raw) as Partial<MissingLivestockDraft>;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const previous = Array.isArray(stored.previousSightings)
    ? stored.previousSightings.filter((sighting): sighting is LivestockSighting =>
      typeof sighting === "object" && sighting !== null
      && Number.isFinite(sighting.latitude) && Number.isFinite(sighting.longitude)
      && typeof sighting.time === "string")
    : [];
  return {
    species: speciesByLabel(text(stored.species)).labelMn,
    count: text(stored.count),
    lastSeenTime: text(stored.lastSeenTime),
    lastSeenPlace: text(stored.lastSeenPlace),
    directionNote: text(stored.directionNote),
    lastSeenLatitude: text(stored.lastSeenLatitude),
    lastSeenLongitude: text(stored.lastSeenLongitude),
    lastSeenPlaceLabel: text(stored.lastSeenPlaceLabel),
    observedDirectionDegrees: text(stored.observedDirectionDegrees),
    // Drafts before the slider stored "15" for every species; keep any
    // value the herder chose, but treat the old default as "species default".
    maxSearchKm: text(stored.maxSearchKm) === "15" && !("previousSightings" in stored) ? "" : text(stored.maxSearchKm),
    previousSightings: previous.slice(-MAX_PREVIOUS_SIGHTINGS),
  };
}

function parseWeather(raw: string): LivestockWeatherSnapshot | null {
  const stored = JSON.parse(raw) as Partial<LivestockWeatherSnapshot>;
  return typeof stored.key === "string" && typeof stored.fetchedAt === "string" && Array.isArray(stored.hours)
    ? stored as LivestockWeatherSnapshot
    : null;
}

export interface LivestockTerrainSnapshot {
  /** "lat,lon" of the sighting (5 decimals) the grid was fetched for. */
  readonly point: string;
  /** Half-width the grid covers, km. */
  readonly radiusKm: number;
  readonly grid: TerrainGrid;
}

function parseTerrain(raw: string): LivestockTerrainSnapshot | null {
  const stored = JSON.parse(raw) as Partial<LivestockTerrainSnapshot>;
  return typeof stored.point === "string" && typeof stored.radiusKm === "number" && stored.grid
    && Array.isArray(stored.grid.elevationsM) && stored.grid.elevationsM.length === stored.grid.rows * stored.grid.columns
    ? stored as LivestockTerrainSnapshot
    : null;
}

const readDraft = () => readJson(DRAFT_KEY, parseDraft, EMPTY_LIVESTOCK_DRAFT);
const readTerrain = () => readJson<LivestockTerrainSnapshot | null>(TERRAIN_KEY, parseTerrain, null);
const readWeather = () => readJson<LivestockWeatherSnapshot | null>(WEATHER_KEY, parseWeather, null);

export function useLivestockDraft(): MissingLivestockDraft {
  return useSyncExternalStore(subscribeLivestock, readDraft, () => EMPTY_LIVESTOCK_DRAFT);
}

export function useLivestockWeather(): LivestockWeatherSnapshot | null {
  return useSyncExternalStore(subscribeLivestock, readWeather, () => null);
}

/** The elevation grid for the current sighting, if it was fetched. */
export function useLivestockTerrain(draft: MissingLivestockDraft): TerrainGrid | null {
  const snapshot = useSyncExternalStore(subscribeLivestock, readTerrain, () => null);
  const point = lastSeenPoint(draft);
  return snapshot && point && snapshot.point === `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}` ? snapshot.grid : null;
}

const staticRequests = new Map<string, Promise<unknown>>();

/**
 * A static data file, fetched once per page and only when `enabled` (an
 * estimate is on screen). null until loaded, on failure, or when `parse`
 * rejects it; a failed fetch is retried the next time it is needed.
 */
function useStaticData<T>(url: string, enabled: boolean, parse: (raw: unknown) => T | null): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let request = staticRequests.get(url) as Promise<T | null> | undefined;
    if (!request) {
      request = fetch(url)
        .then((response) => (response.ok ? response.json() as Promise<unknown> : null))
        .then((raw) => (raw === null ? null : parse(raw)))
        .catch(() => null);
      staticRequests.set(url, request);
    }
    void request.then((result) => {
      if (result === null) staticRequests.delete(url);
      if (active) setValue(result);
    });
    return () => { active = false; };
  }, [enabled, parse, url]);
  return value;
}

const parseWater = (raw: unknown) => raw as WaterFeatures;
const parseZones = (raw: unknown) => decodeNaturalZones(raw as NaturalZoneFile);

/** Major rivers and lakes (~25 KB gzip). */
export function useWaterFeatures(enabled: boolean): WaterFeatures | null {
  return useStaticData("/data/mn-water.json", enabled, parseWater);
}

/** Natural-zone grid (~3 KB gzip). */
export function useNaturalZones(enabled: boolean): NaturalZoneMap | null {
  return useStaticData("/data/mn-zones.json", enabled, parseZones);
}

/** Saves the draft; false when the browser refused to store it. */
export function saveLivestockDraft(draft: MissingLivestockDraft): boolean {
  return writeJson(DRAFT_KEY, draft);
}

export function lastSeenPoint(draft: MissingLivestockDraft): { latitude: number; longitude: number } | null {
  if (!draft.lastSeenLatitude.trim() || !draft.lastSeenLongitude.trim()) return null;
  const latitude = Number(draft.lastSeenLatitude);
  const longitude = Number(draft.lastSeenLongitude);
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
}

/** Identifies the sighting a weather snapshot was fetched for. */
export function weatherKey(draft: MissingLivestockDraft): string | null {
  const point = lastSeenPoint(draft);
  const time = Date.parse(draft.lastSeenTime);
  return point && Number.isFinite(time) ? `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)},${time}` : null;
}

export function radiusKm(draft: MissingLivestockDraft): number {
  const value = Number(draft.maxSearchKm);
  return draft.maxSearchKm.trim() && Number.isFinite(value)
    ? Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, value))
    : speciesByLabel(draft.species).defaultRadiusKm;
}

/**
 * Fetches the model weather since the sighting and stores the hourly wind
 * and snow the estimate needs. Throws an Error with a Mongolian message.
 */
export async function fetchLivestockWeather(draft: MissingLivestockDraft): Promise<void> {
  const point = lastSeenPoint(draft);
  const key = weatherKey(draft);
  if (!point || !key) throw new Error("Сүүлд харсан газар, цагаа оруулна уу.");
  const timeProblem = sightingTimeProblem(draft.lastSeenTime, Date.now());
  if (timeProblem) throw new Error(timeProblem);
  const query = new URLSearchParams({
    lat: String(point.latitude),
    lon: String(point.longitude),
    lastSeen: new Date(draft.lastSeenTime).toISOString(),
  });
  const body = await requestWeather<LivestockSearchPayload>(`/api/livestock-search?${query}`, async () => {
    const { fetchLivestockHistory } = await import("./fetch-livestock-weather");
    const history = await fetchLivestockHistory(
      roundedKm(point.latitude), roundedKm(point.longitude), Date.parse(draft.lastSeenTime), Date.now());
    if (!history) throw new Error("No weather for this time");
    return history;
  }, "Цаг агаарын архив татаж чадсангүй.", { cache: "no-store" });
  const snapshot: LivestockWeatherSnapshot = {
    key,
    fetchedAt: body.fetchedAt,
    hours: body.hourly.map((hour) => ({
      time: hour.time,
      windSpeedMps: hour.windSpeedMps,
      windDirectionDegrees: hour.windDirectionDegrees,
      windGustMps: hour.windGustMps,
      snowfallCm: hour.snowfallCm,
    })),
    windWeek: (body.windWeek ?? []).map((hour) => ({
      time: hour.time,
      windSpeedMps: hour.windSpeedMps,
      windDirectionDegrees: hour.windDirectionDegrees,
    })),
  };
  if (!writeJson(WEATHER_KEY, snapshot)) throw new Error("Тооцоог энэ төхөөрөмжид хадгалж чадсангүй.");
}

const demTileRequests = new Map<string, Promise<Int16Array | null>>();

/** One static 1°x1° elevation tile (5 KB, cached by the browser and the CDN). */
function demTile(name: string): Promise<Int16Array | null> {
  let request = demTileRequests.get(name);
  if (!request) {
    request = fetch(`/data/dem/${name}.bin`)
      .then(async (response) => (response.ok ? new Int16Array(await response.arrayBuffer()) : null))
      .catch(() => null)
      .then((tile) => {
        if (!tile) demTileRequests.delete(name);
        return tile;
      });
    demTileRequests.set(name, request);
  }
  return request;
}

/**
 * Loads the elevation around the sighting from the static tiles. Returns
 * false when it could not (the estimate then runs without terrain); never
 * throws.
 */
export async function fetchLivestockTerrain(draft: MissingLivestockDraft): Promise<boolean> {
  const point = lastSeenPoint(draft);
  if (!point) return false;
  const pointKey = `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`;
  const radius = terrainRadiusFor(radiusKm(draft));
  const existing = readTerrain();
  if (existing && existing.point === pointKey && existing.radiusKm >= radius) return true;
  const names = demTilesFor(point.latitude, point.longitude, radius);
  if (names.length === 0) return false;
  const loaded = await Promise.all(names.map(async (name) => [name, await demTile(name)] as const));
  const tiles = new Map<string, Int16Array>();
  for (const [name, tile] of loaded) if (tile) tiles.set(name, tile);
  const grid = assembleTerrain(point.latitude, point.longitude, radius, tiles);
  return grid !== null && writeJson(TERRAIN_KEY, { point: pointKey, radiusKm: radius, grid } satisfies LivestockTerrainSnapshot);
}
