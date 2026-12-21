"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibre from "maplibre-gl";
import type { Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { AreaOverlayRenderer } from "@/features/map/area-overlay";
import { createBasemapStyle } from "@/features/map/basemap-config";
import type { MapAreaOverlay } from "@/features/map/map-engine.types";

import "./livestock.css";

interface LivestockAreaMapProps {
  readonly overlay: MapAreaOverlay;
  /** Called once if the map cannot start (no WebGL, worker blocked). */
  readonly onFail: () => void;
}

/** Padding around the zone so the outer ring never touches the edge. */
const FIT_PADDING = 28;

function fit(map: MapLibreMap, renderer: AreaOverlayRenderer, animate: boolean): void {
  const bounds = renderer.bounds();
  if (bounds) map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: 14, duration: animate ? 500 : 0 });
}

/**
 * The livestock search zone on a colour OpenStreetMap: rivers, roads,
 * forest and place names around it, zoomable to about 1 km across. No
 * weather layers, so it starts fast. Loaded only once an estimate exists.
 */
export default function LivestockAreaMap({ overlay, onFail }: LivestockAreaMapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const rendererRef = useRef<AreaOverlayRenderer | null>(null);
  const overlayRef = useRef(overlay);
  const framedKeyRef = useRef<string | null>(null);
  const onFailRef = useRef(onFail);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    onFailRef.current = onFail;
  }, [onFail]);

  useEffect(() => {
    if (!hostRef.current || !svgRef.current) return;
    let map: MapLibreMap;
    try {
      maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      map = new maplibre.Map({
        container: hostRef.current,
        style: createBasemapStyle({ colour: true }),
        bounds: new maplibre.LngLatBounds([87, 41], [120, 52.5]),
        minZoom: 4,
        maxZoom: 15,
        maxBounds: [[80, 38], [128, 56]],
        // One finger scrolls the page; two fingers (or Ctrl + wheel) move the map.
        cooperativeGestures: true,
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
        attributionControl: { compact: true },
        fadeDuration: 0,
      });
    } catch {
      onFailRef.current();
      return;
    }
    mapRef.current = map;
    const renderer = new AreaOverlayRenderer(map, svgRef.current);
    rendererRef.current = renderer;
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new maplibre.ScaleControl({ maxWidth: 100, unit: "metric" }), "bottom-left");
    const schedule = () => renderer.schedule();
    map.on("move", schedule);
    map.on("resize", schedule);
    // Draw and frame the zone before any tile arrives: on a slow network the
    // zone shows at once, and only the tiles around it are downloaded.
    renderer.setData(overlayRef.current);
    framedKeyRef.current = overlayRef.current.key;
    fit(map, renderer, false);
    map.on("load", () => setReady(true));
    return () => {
      renderer.dispose();
      map.remove();
      mapRef.current = null;
      rendererRef.current = null;
      framedKeyRef.current = null;
    };
  }, []);

  useEffect(() => {
    overlayRef.current = overlay;
    const map = mapRef.current;
    const renderer = rendererRef.current;
    if (!map || !renderer) return;
    renderer.setData(overlay);
    // Re-frame only for a new sighting or radius, not on every re-render.
    if (framedKeyRef.current !== overlay.key) {
      framedKeyRef.current = overlay.key;
      fit(map, renderer, true);
    }
  }, [overlay]);

  const recentre = () => {
    if (mapRef.current && rendererRef.current) fit(mapRef.current, rendererRef.current, true);
  };

  return (
    <div className="livestock-area-map" data-ready={ready}>
      <div ref={hostRef} className="livestock-area-map__host" />
      <svg ref={svgRef} className="livestock-area-map__overlay" aria-hidden="true" />
      <button type="button" className="livestock-area-map__recentre" onClick={recentre}>Бүс рүү буцах</button>
    </div>
  );
}
