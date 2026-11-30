"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import type { WeatherMapProps } from "./map-engine.types";

/** Upper bound on how long the map waits for an idle period after first paint. */
const MAP_IDLE_TIMEOUT_MS = 1_500;

function MapLoadingState() {
  return (
    <div className="map-state map-state--loading" role="status" aria-label="MapLibre газрын зураг ачаалж байна">
      <span className="map-state__spinner" aria-hidden="true" />
      <span className="sr-only">MapLibre газрын зураг ачаалж байна</span>
    </div>
  );
}

const WeatherMapClient = dynamic(
  () => import("./weather-map").then((module) => module.WeatherMap),
  { ssr: false, loading: MapLoadingState },
);

/**
 * Resolves to true once the browser has painted the server-rendered shell and
 * then reached an idle period. MapLibre's module evaluation and WebGL setup is
 * a single long main-thread task; starting it during hydration holds back the
 * first paint of the text UI, so it is deferred until after that paint.
 */
function useAfterFirstPaintIdle(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let idleHandle: number | undefined;
    let timeoutHandle: number | undefined;
    // The rAF callback runs before the next frame; the timeout queued from it
    // runs after that frame has been painted.
    const frameHandle = window.requestAnimationFrame(() => {
      timeoutHandle = window.setTimeout(() => {
        const markReady = () => setReady(true);
        if ("requestIdleCallback" in window) {
          idleHandle = window.requestIdleCallback(markReady, { timeout: MAP_IDLE_TIMEOUT_MS });
        } else {
          markReady();
        }
      }, 0);
    });

    return () => {
      window.cancelAnimationFrame(frameHandle);
      if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
      if (idleHandle !== undefined) window.cancelIdleCallback(idleHandle);
    };
  }, []);

  return ready;
}

export function DynamicWeatherMap(props: WeatherMapProps) {
  const ready = useAfterFirstPaintIdle();
  // Same fixed-size placeholder as the dynamic() loading state, so swapping
  // in the map does not shift layout.
  return ready ? <WeatherMapClient {...props} /> : <MapLoadingState />;
}
