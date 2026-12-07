import { useSyncExternalStore } from "react";

import type { Coordinates } from "./places";

/**
 * The user's own last location, shared by all modes. Only this device's
 * localStorage holds it, rounded to 3 decimals (≈100 m); it is never sent to
 * a server by this module and the user can clear it.
 */
export interface SavedLocation extends Coordinates {
  readonly label: string;
  readonly savedAt: string;
}

const STORAGE_KEY = "tsag-uur-location-v1";
const CHANGE_EVENT = "tsag-uur-location-change";

const roundTo3 = (value: number) => Math.round(value * 1_000) / 1_000;

function read(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): SavedLocation | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SavedLocation>;
    if (typeof value.latitude !== "number" || typeof value.longitude !== "number") return null;
    return {
      latitude: value.latitude,
      longitude: value.longitude,
      label: typeof value.label === "string" ? value.label : "",
      savedAt: typeof value.savedAt === "string" ? value.savedAt : "",
    };
  } catch {
    return null;
  }
}

export function saveLocation(point: Coordinates, label: string): void {
  const value: SavedLocation = {
    latitude: roundTo3(point.latitude),
    longitude: roundTo3(point.longitude),
    label,
    savedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Storage blocked: the location still works for this visit.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function clearSavedLocation(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

let lastRaw: string | null = null;
let lastValue: SavedLocation | null = null;

function snapshot(): SavedLocation | null {
  const raw = read();
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastValue = parse(raw);
  }
  return lastValue;
}

/** The saved location; null on the server and before anything is saved. */
export function useSavedLocation(): SavedLocation | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

/** Non-reactive read for initial state. */
export function readSavedLocation(): SavedLocation | null {
  return typeof window === "undefined" ? null : snapshot();
}
