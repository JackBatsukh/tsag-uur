"use client";

import { useEffect, useRef, useState } from "react";
import type {
  GeoJSONSource,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { createBasemapStyle } from "@/features/map/basemap-config";

import type { LivestockProbabilityResult } from "./livestock-probability";
import type { HerderCoordinates } from "./types";

interface LivestockSearchMapProps {
  readonly location: HerderCoordinates;
  readonly result: LivestockProbabilityResult;
  readonly onSelectLocation: (coordinates: HerderCoordinates) => void;
}

const POINTS_SOURCE = "livestock-probability-points";
const CONTOURS_SOURCE = "livestock-probability-contours";
const PATH_SOURCE = "livestock-probability-path";

function pointsData(result: LivestockProbabilityResult) {
  return {
    type: "FeatureCollection" as const,
    features: result.points.map((point) => ({
      type: "Feature" as const,
      properties: {},
      geometry: { type: "Point" as const, coordinates: [point[0], point[1]] },
    })),
  };
}

function contoursData(result: LivestockProbabilityResult) {
  return {
    type: "FeatureCollection" as const,
    features: result.contours.map((contour) => ({
      type: "Feature" as const,
      properties: { mass: contour.mass },
      geometry: {
        type: "MultiLineString" as const,
        coordinates: contour.segments.map(([from, to]) => [[from[0], from[1]], [to[0], to[1]]]),
      },
    })),
  };
}

function pathData(result: LivestockProbabilityResult) {
  return {
    type: "Feature" as const,
    properties: {},
    geometry: {
      type: "LineString" as const,
      coordinates: result.meanPath.map((point) => [point[0], point[1]]),
    },
  };
}

function markerElement(className: string, label: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  element.setAttribute("aria-label", label);
  element.setAttribute("role", "img");
  return element;
}

export function LivestockSearchMap({
  location,
  result,
  onSelectLocation,
}: LivestockSearchMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const originMarkerRef = useRef<MapLibreMarker | null>(null);
  const peakMarkerRef = useRef<MapLibreMarker | null>(null);
  const onSelectRef = useRef(onSelectLocation);
  const latestRef = useRef({ location, result });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    onSelectRef.current = onSelectLocation;
  }, [onSelectLocation]);

  useEffect(() => {
    latestRef.current = { location, result };
  }, [location, result]);

  useEffect(() => {
    if (!hostRef.current) return;
    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;

    const initialize = async () => {
      try {
        const maplibre = await import("maplibre-gl");
        if (disposed || !hostRef.current) return;
        maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
        const initial = latestRef.current;
        const map = new maplibre.Map({
          container: hostRef.current,
          style: createBasemapStyle(),
          center: [initial.location.longitude, initial.location.latitude],
          zoom: 9,
          minZoom: 3,
          maxZoom: 15,
          cooperativeGestures: true,
        });
        mapRef.current = map;
        map.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
        map.addControl(new maplibre.ScaleControl({ maxWidth: 90, unit: "metric" }), "bottom-left");

        map.once("load", () => {
          if (disposed) return;
          const { result: current, location: origin } = latestRef.current;
          map.addSource(POINTS_SOURCE, { type: "geojson", data: pointsData(current) });
          map.addSource(CONTOURS_SOURCE, { type: "geojson", data: contoursData(current) });
          map.addSource(PATH_SOURCE, { type: "geojson", data: pathData(current) });

          // Density of simulated positions: transparent → yellow → red. The
          // map is fitted to the 80% region, so the spread on screen is about
          // constant; a small per-point weight keeps the peak from saturating
          // and the 50%/80% structure readable.
          map.addLayer({
            id: "livestock-probability-heat",
            type: "heatmap",
            source: POINTS_SOURCE,
            paint: {
              "heatmap-weight": 45 / Math.max(1, current.points.length),
              "heatmap-intensity": 1,
              "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 5, 14, 9, 24, 13, 32],
              "heatmap-opacity": 0.72,
              "heatmap-color": [
                "interpolate", ["linear"], ["heatmap-density"],
                0, "rgba(255, 237, 160, 0)",
                0.12, "rgba(255, 224, 120, 0.45)",
                0.35, "rgb(254, 178, 76)",
                0.6, "rgb(240, 100, 52)",
                0.85, "rgb(208, 28, 60)",
                1, "rgb(128, 0, 70)",
              ],
            },
          });
          map.addLayer({
            id: "livestock-probability-path",
            type: "line",
            source: PATH_SOURCE,
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#1d4f3a", "line-width": 2, "line-dasharray": [1.5, 1.5], "line-opacity": 0.75 },
          });
          map.addLayer({
            id: "livestock-probability-contours",
            type: "line",
            source: CONTOURS_SOURCE,
            layout: { "line-cap": "round" },
            paint: {
              "line-color": ["case", ["==", ["get", "mass"], 0.5], "#7a0a3a", "#b3461f"],
              "line-width": ["case", ["==", ["get", "mass"], 0.5], 2.4, 1.6],
              "line-dasharray": ["case", ["==", ["get", "mass"], 0.5], ["literal", [1, 0]], ["literal", [3, 2]]],
            },
          });

          originMarkerRef.current = new maplibre.Marker({
            element: markerElement("livestock-last-seen-marker", "Сүүлд харсан цэг"),
          })
            .setLngLat([origin.longitude, origin.latitude])
            .addTo(map);
          peakMarkerRef.current = new maplibre.Marker({
            element: markerElement("livestock-peak-marker", "Хамгийн их магадлалтай цэг"),
          })
            .setLngLat([current.peak.longitude, current.peak.latitude])
            .addTo(map);

          map.on("click", (event) => {
            onSelectRef.current({ latitude: event.lngLat.lat, longitude: event.lngLat.lng });
          });
          setStatus("ready");
        });
        map.once("error", () => {
          if (!map.loaded()) setStatus("error");
        });
        resizeObserver = new ResizeObserver(() => map.resize());
        resizeObserver.observe(hostRef.current);
      } catch {
        if (!disposed) setStatus("error");
      }
    };

    void initialize();
    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      originMarkerRef.current?.remove();
      peakMarkerRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (status !== "ready" || !map) return;
    (map.getSource(POINTS_SOURCE) as GeoJSONSource | undefined)?.setData(pointsData(result));
    (map.getSource(CONTOURS_SOURCE) as GeoJSONSource | undefined)?.setData(contoursData(result));
    (map.getSource(PATH_SOURCE) as GeoJSONSource | undefined)?.setData(pathData(result));
    originMarkerRef.current?.setLngLat([location.longitude, location.latitude]);
    peakMarkerRef.current?.setLngLat([result.peak.longitude, result.peak.latitude]);

    // Frame the last-seen point and the 80% region.
    let west = location.longitude;
    let east = location.longitude;
    let south = location.latitude;
    let north = location.latitude;
    const extend = (longitude: number, latitude: number) => {
      west = Math.min(west, longitude);
      east = Math.max(east, longitude);
      south = Math.min(south, latitude);
      north = Math.max(north, latitude);
    };
    for (const contour of result.contours) {
      for (const [from, to] of contour.segments) {
        extend(from[0], from[1]);
        extend(to[0], to[1]);
      }
    }
    map.fitBounds([[west, south], [east, north]], { padding: 48, maxZoom: 13, duration: 450 });
  }, [location, result, status]);

  return (
    <div className="livestock-search-map">
      <div ref={hostRef} className="livestock-search-map__canvas" aria-label="Мал байх магадлалын газрын зураг" />
      <ul className="livestock-search-map__legend" aria-label="Тэмдэглэгээ">
        <li><i className="legend-heat" aria-hidden="true" />Магадлал</li>
        <li><i className="legend-line legend-line--core" aria-hidden="true" />50% бүс</li>
        <li><i className="legend-line legend-line--wide" aria-hidden="true" />80% бүс</li>
        <li><i className="legend-dot legend-dot--peak" aria-hidden="true" />Хамгийн магадлалтай</li>
        <li><i className="legend-dot legend-dot--origin" aria-hidden="true" />Сүүлд харсан</li>
      </ul>
      {status !== "ready" ? (
        <div className="livestock-search-map__status" role="status">
          {status === "loading" ? "Газрын зураг ачаалж байна…" : "Газрын зураг ачаалсангүй. Доорх дүгнэлтийг ашиглана уу."}
        </div>
      ) : null}
    </div>
  );
}
