"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibre from "maplibre-gl";
import type {
  Map as MapLibreMap,
  Marker as MapLibreMarker,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import "./weather-map.css";

import type { WeatherGrid, WeatherLayerId } from "@/features/weather-data";

import { createBasemapStyle } from "./basemap-config";
import {
  WeatherOverlayRenderer,
  WindParticleRenderer,
} from "./canvas-weather-layer";
import type {
  MapEngineStatus,
  MapStatusDetail,
  WeatherMapProps,
} from "./map-engine.types";

const INITIAL_CENTER: [number, number] = [103.8, 46.8];

/** Layers whose colour field is transparent where nothing is happening. */
function trailToneForLayer(layer: WeatherLayerId): "light" | "dark" {
  return layer === "precipitation" || layer === "snowfall" ? "dark" : "light";
}
const INITIAL_ZOOM = 4.1;

export function WeatherMap({
  provider,
  activeLayer,
  timeSelector,
  selectedCoordinates,
  onSelectCoordinates,
  liteMode = false,
  showWindParticles = true,
  className,
  onMapStatusChange,
}: WeatherMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<MapLibreMarker | null>(null);
  const overlayRendererRef = useRef<WeatherOverlayRenderer | null>(null);
  const windRendererRef = useRef<WindParticleRenderer | null>(null);
  const gridRef = useRef<WeatherGrid>(provider.getGrid(timeSelector));
  const activeLayerRef = useRef<WeatherLayerId>(activeLayer);
  const onSelectRef = useRef(onSelectCoordinates);
  const onStatusRef = useRef(onMapStatusChange);
  const showWindParticlesRef = useRef(showWindParticles);
  const [status, setStatus] = useState<MapEngineStatus>("loading");
  const [statusMessage, setStatusMessage] = useState<string>();

  const publishStatus = (detail: MapStatusDetail) => {
    setStatus(detail.status);
    setStatusMessage(detail.message);
    onStatusRef.current?.(detail);
  };

  useEffect(() => {
    onSelectRef.current = onSelectCoordinates;
  }, [onSelectCoordinates]);

  useEffect(() => {
    onStatusRef.current = onMapStatusChange;
  }, [onMapStatusChange]);

  useEffect(() => {
    showWindParticlesRef.current = showWindParticles;
    windRendererRef.current?.setEnabled(showWindParticles);
  }, [showWindParticles]);

  useEffect(() => {
    if (liteMode || !hostRef.current || !overlayRef.current || !particlesRef.current) {
      return;
    }

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let resizeFrame: number | null = null;
    let overlayFrame: number | null = null;
    let initializeTimer: number | null = null;
    let windIdleHandle: number | null = null;
    let windInitializeTimer: ReturnType<typeof setTimeout> | null = null;
    let reducedMotionQuery: MediaQueryList | null = null;

    publishStatus({ status: "loading", message: "Газрын зураг ачаалж байна…" });

    const initialize = async () => {
      try {
        if (disposed || !hostRef.current || !overlayRef.current || !particlesRef.current) {
          return;
        }
        maplibre.setWorkerUrl(
          new URL(
            "maplibre-gl/dist/maplibre-gl-worker.mjs",
            import.meta.url,
          ).toString(),
        );
        const map = new maplibre.Map({
          container: hostRef.current,
          style: createBasemapStyle(),
          center: INITIAL_CENTER,
          zoom: INITIAL_ZOOM,
          minZoom: 3,
          maxZoom: 10,
          maxBounds: [
            [80, 38],
            [128, 56],
          ],
          cooperativeGestures: true,
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
          attributionControl: { compact: true },
          fadeDuration: 0,
        });
        mapRef.current = map;
        overlayRendererRef.current = new WeatherOverlayRenderer(
          map,
          overlayRef.current,
        );
        map.touchZoomRotate.disableRotation();
        map.addControl(
          new maplibre.NavigationControl({
            showCompass: false,
            showZoom: true,
          }),
          "bottom-right",
        );
        map.addControl(
          new maplibre.ScaleControl({ maxWidth: 100, unit: "metric" }),
          "bottom-left",
        );

        const scheduleOverlay = () => {
          if (overlayFrame !== null) cancelAnimationFrame(overlayFrame);
          overlayFrame = requestAnimationFrame(() => {
            if (mapRef.current) {
              overlayRendererRef.current?.render(
                gridRef.current,
                activeLayerRef.current,
              );
              windRendererRef.current?.redrawStatic();
            }
          });
        };

        map.on("load", () => {
          if (disposed || !particlesRef.current) return;
          scheduleOverlay();
          publishStatus({ status: "ready" });

          const initializeWind = () => {
            windIdleHandle = null;
            windInitializeTimer = null;
            if (disposed || !particlesRef.current) return;
            reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
            windRendererRef.current = new WindParticleRenderer(
              map,
              particlesRef.current,
              gridRef.current,
              {
                enabled: showWindParticlesRef.current,
                reducedMotion: reducedMotionQuery.matches,
              },
            );
            windRendererRef.current.setTrailTone(trailToneForLayer(activeLayerRef.current));
            const onMotionChange = (event: MediaQueryListEvent) => {
              windRendererRef.current?.setReducedMotion(event.matches);
            };
            reducedMotionQuery.addEventListener("change", onMotionChange);
            map.once("remove", () => {
              reducedMotionQuery?.removeEventListener("change", onMotionChange);
            });
          };
          if ("requestIdleCallback" in window) {
            windIdleHandle = window.requestIdleCallback(initializeWind, {
              timeout: 1_000,
            });
          } else {
            windInitializeTimer = setTimeout(initializeWind, 200);
          }
        });

        // While the map moves, the last rendered field and particle frame
        // follow it with a GPU transform; both re-render sharply on moveend.
        let followFrame: number | null = null;
        map.on("move", () => {
          if (followFrame !== null) return;
          followFrame = requestAnimationFrame(() => {
            followFrame = null;
            overlayRendererRef.current?.followMap();
            windRendererRef.current?.followMap();
          });
        });
        map.on("moveend", () => {
          if (followFrame !== null) {
            cancelAnimationFrame(followFrame);
            followFrame = null;
          }
          overlayRendererRef.current?.followMap();
          scheduleOverlay();
          windRendererRef.current?.refreshViewport();
        });
        map.on("resize", () => {
          scheduleOverlay();
          windRendererRef.current?.resize();
        });
        map.on("click", (event) => {
          onSelectRef.current({
            latitude: event.lngLat.lat,
            longitude: event.lngLat.lng,
          });
        });
        map.on("error", (event) => {
          if (!map.loaded()) return;
          setStatusMessage(
            event.error?.message?.includes("tile")
              ? "Зарим суурь газрын зураг ачаалагдсангүй. Сүлжээгээ шалгана уу."
              : undefined,
          );
        });

        const canvas = map.getCanvas();
        const onContextLost = (event: Event) => {
          event.preventDefault();
          publishStatus({
            status: "webgl-unavailable",
            message: "Газрын зургийн график тасарлаа. Хөнгөн горимыг ашиглана уу.",
          });
        };
        canvas.addEventListener("webglcontextlost", onContextLost);
        map.once("remove", () => {
          canvas.removeEventListener("webglcontextlost", onContextLost);
        });

        let observedWidth = Math.round(hostRef.current.clientWidth);
        let observedHeight = Math.round(hostRef.current.clientHeight);
        resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (!entry || disposed) return;
          const width = Math.round(entry.contentRect.width);
          const height = Math.round(entry.contentRect.height);
          if (
            width <= 0 ||
            height <= 0 ||
            (width === observedWidth && height === observedHeight)
          ) {
            return;
          }
          observedWidth = width;
          observedHeight = height;
          if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
          resizeFrame = requestAnimationFrame(() => {
            resizeFrame = null;
            if (!disposed) map.resize();
          });
        });
        resizeObserver.observe(hostRef.current);

        // Dynamic CSS and mobile viewport units can settle after MapLibre reads
        // its initial container size. Re-measure once on the next frame even if
        // ResizeObserver has not emitted yet.
        resizeFrame = requestAnimationFrame(() => {
          resizeFrame = null;
          if (!disposed) map.resize();
        });

      } catch (error) {
        if (disposed) return;
        const gpuUnavailable = error instanceof maplibre.GPUInitializationError;
        publishStatus({
          status: gpuUnavailable ? "webgl-unavailable" : "error",
          message:
            gpuUnavailable
              ? "Энэ төхөөрөмж газрын зургийн графикийг дэмжихгүй байна. Хөнгөн горимыг ашиглана уу."
              : error instanceof Error
              ? `Газрын зургийг эхлүүлж чадсангүй: ${error.message}`
              : "Газрын зургийг эхлүүлж чадсангүй.",
        });
      }
    };

    // Let React finish its hydration/commit task before MapLibre performs its
    // synchronous WebGL setup. Keeping those two workloads in separate tasks
    // avoids one oversized main-thread block on slower mobile CPUs.
    initializeTimer = window.setTimeout(() => {
      initializeTimer = null;
      void initialize();
    }, 0);

    return () => {
      disposed = true;
      if (initializeTimer !== null) window.clearTimeout(initializeTimer);
      if (windInitializeTimer !== null) clearTimeout(windInitializeTimer);
      if (windIdleHandle !== null) {
        window.cancelIdleCallback(windIdleHandle);
      }
      if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
      if (overlayFrame !== null) cancelAnimationFrame(overlayFrame);
      resizeObserver?.disconnect();
      windRendererRef.current?.dispose();
      windRendererRef.current = null;
      overlayRendererRef.current?.dispose();
      overlayRendererRef.current = null;
      markerRef.current?.remove();
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [liteMode]);

  useEffect(() => {
    activeLayerRef.current = activeLayer;
    windRendererRef.current?.setTrailTone(trailToneForLayer(activeLayer));
    const map = mapRef.current;
    if (map && map.loaded()) {
      overlayRendererRef.current?.render(gridRef.current, activeLayer);
    }
  }, [activeLayer]);

  useEffect(() => {
    try {
      const grid = provider.getGrid(timeSelector);
      gridRef.current = grid;
      windRendererRef.current?.setGrid(grid);
      const map = mapRef.current;
      if (map && map.loaded()) {
        overlayRendererRef.current?.render(grid, activeLayerRef.current);
      }
    } catch (error) {
      queueMicrotask(() => {
        publishStatus({
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Цагийн алхмын өгөгдлийг харуулж чадсангүй.",
        });
      });
    }
  }, [provider, timeSelector]);

  useEffect(() => {
    const updateMarker = () => {
      const map = mapRef.current;
      if (!map || !selectedCoordinates) return;
      if (!markerRef.current) {
        const element = document.createElement("div");
        element.className = "selected-location-marker";
        element.setAttribute("aria-hidden", "true");
        markerRef.current = new maplibre.Marker({ element, anchor: "center" });
      }
      markerRef.current
        .setLngLat([selectedCoordinates.longitude, selectedCoordinates.latitude])
        .addTo(map);
      if (!map.getBounds().contains([
        selectedCoordinates.longitude,
        selectedCoordinates.latitude,
      ])) {
        map.easeTo({
          center: [selectedCoordinates.longitude, selectedCoordinates.latitude],
          duration: 500,
        });
      }
    };
    updateMarker();
  }, [selectedCoordinates]);

  return (
    <section
      className={["weather-map", className].filter(Boolean).join(" ")}
      aria-label="Монгол орны интерактив цаг агаарын газрын зураг"
    >
      <div ref={hostRef} className="weather-map__basemap" />
      <canvas ref={overlayRef} className="weather-map__overlay" aria-hidden="true" />
      <canvas ref={particlesRef} className="weather-map__particles" aria-hidden="true" />

      {status !== "ready" ? (
        <div className={`map-state map-state--${status}`} role="status" aria-label={status === "loading" ? "Газрын зураг ачаалж байна" : undefined}>
          <span className="map-state__spinner" aria-hidden="true" />
          {status === "loading" ? (
            <span className="sr-only">Газрын зураг ачаалж байна</span>
          ) : (
            <>
              <strong>Газрын зураг боломжгүй</strong>
              {statusMessage ? <p>{statusMessage}</p> : null}
            </>
          )}
        </div>
      ) : statusMessage ? (
        <p className="map-inline-warning" role="status">
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}
