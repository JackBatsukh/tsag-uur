"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the missing-livestock estimate is shown on the main map. Kept in
 * its own tiny module so the explorer can check it without loading the
 * estimate code; the estimate card is imported only when this is on.
 */
const MAP_FLAG_KEY = "tsag-uur-livestock-map-v1";
export const LIVESTOCK_CHANGE_EVENT = "tsag-uur-livestock-change";

export function subscribeLivestock(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(LIVESTOCK_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(LIVESTOCK_CHANGE_EVENT, callback);
  };
}

function readFlag(): boolean {
  try {
    return window.localStorage.getItem(MAP_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

export function useLivestockOnMap(): boolean {
  return useSyncExternalStore(subscribeLivestock, readFlag, () => false);
}

export function setLivestockOnMap(shown: boolean): void {
  try {
    if (shown) window.localStorage.setItem(MAP_FLAG_KEY, "1");
    else window.localStorage.removeItem(MAP_FLAG_KEY);
  } catch {
    // Storage blocked: the flag simply does not stick.
  }
  window.dispatchEvent(new Event(LIVESTOCK_CHANGE_EVENT));
}
