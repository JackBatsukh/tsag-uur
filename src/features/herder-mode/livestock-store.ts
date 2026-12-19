"use client";

import { useSyncExternalStore } from "react";

import { LIVESTOCK_CHANGE_EVENT, subscribeLivestock } from "./livestock-map-flag";
import type { LivestockWeatherHour } from "./livestock-estimate";
import { MAX_RADIUS_KM, MIN_RADIUS_KM, speciesByLabel } from "./livestock-species";
import { sightingTimeProblem } from "./safety";
import type { LivestockSearchPayload, LivestockSighting, MissingLivestockDraft, WindHour } from "./types";

/**
 * The missing-livestock draft and the weather fetched for it, shared by the
 * herder screen and the main map. Both live only in this browser.
 */
const DRAFT_KEY = "tsag-uur-herder-v2-livestock";
const WEATHER_KEY = "tsag-uur-livestock-weather-v1";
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

const readDraft = () => readJson(DRAFT_KEY, parseDraft, EMPTY_LIVESTOCK_DRAFT);
const readWeather = () => readJson<LivestockWeatherSnapshot | null>(WEATHER_KEY, parseWeather, null);

export function useLivestockDraft(): MissingLivestockDraft {
  return useSyncExternalStore(subscribeLivestock, readDraft, () => EMPTY_LIVESTOCK_DRAFT);
}

export function useLivestockWeather(): LivestockWeatherSnapshot | null {
  return useSyncExternalStore(subscribeLivestock, readWeather, () => null);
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
  const response = await fetch(`/api/livestock-search?${query}`, { cache: "no-store" });
  const body = await response.json() as LivestockSearchPayload | { readonly error?: string };
  if (!response.ok || !("hourly" in body)) {
    throw new Error("error" in body && body.error ? body.error : "Цаг агаарын архив татаж чадсангүй.");
  }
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
