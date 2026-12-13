"use client";

import { useEffect, useState } from "react";

import { insidePointBounds, roundToGrid } from "./point-forecast";
import type { PointForecast } from "./point-forecast";

const STORAGE_KEY = "tsag-uur-point-forecast-v1";
// A copy older than this is shown as "хуучирсан" until the fresh one arrives.
const FRESH_MS = 90 * 60 * 1_000;
// A server-rendered copy younger than this is not fetched again: the API's
// own cache would answer with the same data.
const REFETCH_AFTER_MS = 15 * 60 * 1_000;
// A copy older than this is not shown at all.
const MAX_AGE_MS = 24 * 60 * 60 * 1_000;

export type PointForecastState =
  | { readonly status: "loading" }
  | { readonly status: "outside" }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void }
  /** stale: a saved or server-side older copy; `fetchedAt` says how old. */
  | { readonly status: "ready" | "stale"; readonly forecast: PointForecast };

interface Stored {
  readonly key: string;
  readonly forecast: PointForecast;
}

function readStored(key: string): PointForecast | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as Stored | null;
    if (stored?.key !== key) return null;
    const age = Date.now() - Date.parse(stored.forecast.fetchedAt);
    return Number.isFinite(age) && age < MAX_AGE_MS ? stored.forecast : null;
  } catch {
    return null;
  }
}

function store(key: string, forecast: PointForecast): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ key, forecast } satisfies Stored));
  } catch {
    // Storage full or blocked: the next visit simply waits for the network.
  }
}

function isFresh(forecast: PointForecast): boolean {
  return !forecast.stale && Date.now() - Date.parse(forecast.fetchedAt) < FRESH_MS;
}

/**
 * Now / 48 h / 10 days for a point (rounded to ~5 km before it leaves the
 * device). The last forecast for the same place is shown at once from this
 * device, marked stale when old, then replaced by the network copy.
 */
export function usePointForecast(
  latitude: number,
  longitude: number,
  /** A server-rendered forecast for some point, used until the fetch returns. */
  initial?: { readonly latitude: number; readonly longitude: number; readonly forecast: PointForecast },
): PointForecastState {
  const inside = insidePointBounds(latitude, longitude);
  const key = inside ? `${roundToGrid(latitude)},${roundToGrid(longitude)}` : "";
  const [state, setState] = useState<{ key: string; value: PointForecastState }>(() => (
    initial
      ? {
        key: `${roundToGrid(initial.latitude)},${roundToGrid(initial.longitude)}`,
        // "ready" on both server and client so hydration matches; the effect
        // below re-labels an old copy at once.
        value: { status: initial.forecast.stale ? "stale" : "ready", forecast: initial.forecast },
      }
      : { key: "", value: { status: "loading" } }
  ));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const saved = readStored(key);
    // Deferred a tick so the first paint is not held up by parsing.
    const showSaved = window.setTimeout(() => {
      setState((current) => {
        // A server-rendered copy of this place: keep it, but say if it is old.
        if (current.key === key && "forecast" in current.value) {
          const shown = current.value.forecast;
          return isFresh(shown) || current.value.status === "stale" ? current : { key, value: { status: "stale", forecast: shown } };
        }
        return saved ? { key, value: { status: isFresh(saved) ? "ready" : "stale", forecast: saved } } : current;
      });
    }, 0);
    const initialKey = initial ? `${roundToGrid(initial.latitude)},${roundToGrid(initial.longitude)}` : "";
    if (initial && initialKey === key && attempt === 0
      && Date.now() - Date.parse(initial.forecast.fetchedAt) < REFETCH_AFTER_MS) {
      return () => window.clearTimeout(showSaved);
    }
    const [lat, lon] = key.split(",");
    fetch(`/api/point-forecast?lat=${lat}&lon=${lon}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as PointForecast | { readonly error?: string };
        if (!response.ok || !("current" in body)) throw new Error("error" in body && body.error ? body.error : `HTTP ${response.status}`);
        window.clearTimeout(showSaved);
        setState({ key, value: { status: body.stale ? "stale" : "ready", forecast: body } });
        if (!body.stale) store(key, body);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        window.clearTimeout(showSaved);
        setState({
          key,
          value: saved
            ? { status: "stale", forecast: saved }
            : {
              status: "error",
              message: "Урьдчилсан мэдээ татагдсангүй. Сүлжээгээ шалгаад дахин оролдоно уу.",
              retry: () => setAttempt((count) => count + 1),
            },
        });
      });
    return () => {
      window.clearTimeout(showSaved);
      controller.abort();
    };
    // `initial` is the server's one-off value; only the place and retries matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  if (!inside) return { status: "outside" };
  return state.key === key ? state.value : { status: "loading" };
}
