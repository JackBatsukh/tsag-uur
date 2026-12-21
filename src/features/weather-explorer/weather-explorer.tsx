"use client";

import dynamic from "next/dynamic";
import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { BottomNav } from "@/components/bottom-nav";
import { BottomSheet } from "@/components/bottom-sheet";
import type { SheetSnap } from "@/components/bottom-sheet";
import {
  OpenMeteoWeatherProvider,
  WEATHER_LAYER_DEFINITIONS,
} from "@/features/weather-data";
import type {
  WeatherDataProvider,
  WeatherGridPayload,
  WeatherCoordinates,
  WeatherLayerId,
  WeatherTimeStep,
} from "@/features/weather-data";
import { useResolvedLabel } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { saveLocation, useSavedLocation } from "@/features/location/saved-location";
import { LazyAlertBanner } from "@/features/alerts/lazy-alert-banner";
import { useLivestockOnMap } from "@/features/herder-mode/livestock-map-flag";
import { DynamicWeatherMap, MAP_LAYER_PRESENTATION } from "@/features/map";
import type { MapAreaOverlay } from "@/features/map";
import { ForecastBodyPlaceholder, ForecastHero } from "@/features/weather-point/point-forecast-views";
import type { PointForecast } from "@/features/weather-point/point-forecast";
import { usePointForecast } from "@/features/weather-point/use-point-forecast";
import { useMediaQuery, WIDE_QUERY } from "@/lib/use-media-query";

import { DEFAULT_LOCATION } from "./explorer-config";
import type { WeatherDataStatus } from "./explorer-config";
import { ExplorerHeader } from "./explorer-header";
import { LayersIcon } from "./explorer-icons";
import { ExplorerSidebar } from "./explorer-sidebar";
import { ForecastTimeline } from "./forecast-timeline";
import { LiteMap } from "./lite-map";
import { subscribeLiveUpdates } from "./live-updates";
import { WeatherPointPanel } from "./weather-point-panel";

type ListsModule = typeof import("@/features/weather-point/point-forecast-lists");
const loadLists = () => import("@/features/weather-point/point-forecast-lists");

// Loaded only when a herder put a missing-livestock estimate on the map.
const LivestockMapCard = dynamic(
  () => import("@/features/herder-mode/livestock-map-card").then((module) => module.LivestockMapCard),
  { ssr: false },
);

const LITE_MODE_STORAGE_KEY = "tsag-uur-lite-mode-v2";
const LITE_MODE_CHANGE_EVENT = "tsag-uur-lite-mode-change";
const GRID_URL = "/api/weather-grid";
// The last good grid is kept in the Cache API (not localStorage: ~300 KB of
// JSON would block the main thread) so a failed refresh can still show real,
// clearly dated data instead of nothing.
const GRID_CACHE_NAME = "tsag-uur-weather-grid-v1";
// A grid fetched longer ago than this is labelled stale even if the server
// returned it without a warning. The server refreshes every 3 h and calls it
// overdue after 4.5 h (worker/jobs/grid-schedule.ts).
const STALE_AFTER_MS = 4.5 * 60 * 60 * 1_000;

type WeatherData =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "live" | "stale"; readonly provider: WeatherDataProvider };

/** Stores the raw grid JSON once the browser is idle, off the first-paint path. */
function cacheGridWhenIdle(json: string): void {
  if (!("caches" in window)) return;
  const write = () => {
    void caches.open(GRID_CACHE_NAME)
      .then((cache) => cache.put(GRID_URL, new Response(json, {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      })))
      .catch(() => {
        // Storage full or blocked (private mode): the live grid still works.
      });
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(write, { timeout: 10_000 });
  else globalThis.setTimeout(write, 2_000);
}

async function readCachedGrid(): Promise<WeatherGridPayload | null> {
  if (!("caches" in window)) return null;
  try {
    const cache = await caches.open(GRID_CACHE_NAME);
    const response = await cache.match(GRID_URL);
    if (!response) return null;
    const body = await response.json() as WeatherGridPayload | { readonly error?: string };
    return "grids" in body ? body : null;
  } catch {
    return null;
  }
}

function isOlderThanStaleLimit(payload: WeatherGridPayload): boolean {
  const generatedAt = Date.parse(payload.metadata.generatedAt);
  return !Number.isFinite(generatedAt) || Date.now() - generatedAt > STALE_AFTER_MS;
}

/** Index of the time step that is valid now (the latest one not in the future). */
function currentTimeIndex(timeSteps: readonly WeatherTimeStep[]): number {
  const now = Date.now();
  let index = 0;
  for (let candidate = 0; candidate < timeSteps.length; candidate += 1) {
    if (Date.parse(timeSteps[candidate]!.validTime) <= now) index = candidate;
  }
  return index;
}

function subscribeToLiteMode(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(LITE_MODE_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(LITE_MODE_CHANGE_EVENT, callback);
  };
}

function getLiteModeSnapshot(): boolean {
  const savedPreference = window.localStorage.getItem(LITE_MODE_STORAGE_KEY);
  const saveData = Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      ?.saveData,
  );
  return savedPreference === null
    ? saveData || window.matchMedia("(max-width: 48rem)").matches
    : savedPreference === "true";
}

const subscribeNothing = () => () => {};

/**
 * Ulaanbaatar's forecast that the Cloudflare Worker put into the page
 * (<script id="edge-forecast">, see worker/routes/home.ts). Read once, in the
 * browser only; the static build and `next dev` have none.
 */
function readEdgeForecast(): PointForecast | null {
  if (typeof document === "undefined") return null;
  try {
    const text = document.getElementById("edge-forecast")?.textContent;
    const parsed = text ? JSON.parse(text) as PointForecast : null;
    return parsed && typeof parsed === "object" && "current" in parsed ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The hero during hydration: an opaque element whose content the Worker
 * rendered. React does not hydrate or patch dangerouslySetInnerHTML (nor
 * re-set it while __html is unchanged), so the edge markup stays on screen,
 * untouched, for as long as it is what the client hero would draw: the
 * default place with the very forecast the Worker embedded. Rebuilding
 * identical DOM after hydration would only repaint the LCP element late.
 */
const EDGE_HERO_HTML = { __html: "" };

export function WeatherExplorer() {
  // True during server rendering and hydration only.
  const hydrating = useSyncExternalStore(subscribeNothing, () => false, () => true);
  const [weatherData, setWeatherData] = useState<WeatherData>({ status: "loading" });
  const [reloadToken, setReloadToken] = useState(0);
  const [activeLayer, setActiveLayer] = useState<WeatherLayerId>("temperature");
  const [activeTimeIndex, setActiveTimeIndex] = useState(0);
  // What the user picked here, else their saved location, else Ulaanbaatar.
  const savedLocation = useSavedLocation();
  const [pickedLocation, setPickedLocation] = useState<PickedLocation | null>(null);
  const selectedLocation: PickedLocation = pickedLocation
    ?? (savedLocation ? { ...savedLocation, source: "saved" } : DEFAULT_LOCATION);
  const selectedCoordinates = useMemo<WeatherCoordinates>(
    () => ({ latitude: selectedLocation.latitude, longitude: selectedLocation.longitude }),
    [selectedLocation.latitude, selectedLocation.longitude],
  );
  const placeName = useResolvedLabel(selectedCoordinates, selectedLocation.label);
  // Only differs between server and client in what the hero slot hides.
  const [initialForecast] = useState(readEdgeForecast);
  const pointForecast = usePointForecast(
    selectedCoordinates.latitude,
    selectedCoordinates.longitude,
    initialForecast ? { latitude: DEFAULT_LOCATION.latitude, longitude: DEFAULT_LOCATION.longitude, forecast: initialForecast } : undefined,
  );
  // Latched off the first time the hero's inputs differ from the edge's;
  // the empty slot must never come back once React owns the hero.
  const [edgeHeroShown, setEdgeHeroShown] = useState(true);
  const edgeHeroCurrent = hydrating || (
    initialForecast !== null
    && !pickedLocation
    && selectedLocation === DEFAULT_LOCATION
    && placeName === DEFAULT_LOCATION.label
    && "forecast" in pointForecast
    && pointForecast.forecast === initialForecast
    && pointForecast.status === (initialForecast.stale ? "stale" : "ready")
  );
  if (edgeHeroShown && !edgeHeroCurrent) setEdgeHeroShown(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const liteMode = useSyncExternalStore(
    subscribeToLiteMode,
    getLiteModeSnapshot,
    // Render the lightweight map during SSR/hydration. The browser switches
    // desktop users to the full map immediately after reading their viewport
    // and saved preference, without speculatively downloading MapLibre on
    // first-visit mobile sessions.
    () => true,
  );
  const wide = useMediaQuery(WIDE_QUERY);
  // The long forecast lists render once the page is idle after hydration,
  // as an interruptible transition, so they never form one long task.
  // Their code is a separate chunk, fetched at that moment, so it is not
  // part of the first-load JavaScript.
  const [lists, setLists] = useState<ListsModule | null>(null);
  // True once the lists have rendered or their chunk failed; the map grid
  // waits for it (see below).
  const [listsSettled, setListsSettled] = useState(false);
  useEffect(() => {
    let active = true;
    const show = () => {
      loadLists()
        .then((module) => { if (active) startTransition(() => { setLists(module); setListsSettled(true); }); })
        // Chunk failed (offline before it was cached): keep the placeholder;
        // the hero, map and point panel still work.
        .catch(() => { if (active) setListsSettled(true); });
    };
    if ("requestIdleCallback" in window) {
      const handle = window.requestIdleCallback(show, { timeout: 1_500 });
      return () => { active = false; window.cancelIdleCallback(handle); };
    }
    const handle = globalThis.setTimeout(show, 200);
    return () => { active = false; globalThis.clearTimeout(handle); };
  }, []);
  const [showWindParticles, setShowWindParticles] = useState(true);
  const [mapStatusMessage, setMapStatusMessage] = useState("");
  const livestockShown = useLivestockOnMap();
  const [areaOverlay, setAreaOverlay] = useState<MapAreaOverlay | null>(null);
  // Until the user moves it, the sheet starts low while a livestock estimate
  // is on the map, so the search zone is not hidden behind it.
  const [snapChoice, setSnapChoice] = useState<SheetSnap | null>(null);
  const snap: SheetSnap = snapChoice ?? (livestockShown ? "peek" : "half");

  useEffect(() => {
    const controller = new AbortController();
    const show = (payload: WeatherGridPayload, stale: boolean) => {
      const liveProvider = new OpenMeteoWeatherProvider(payload);
      startTransition(() => {
        setWeatherData({ status: stale ? "stale" : "live", provider: liveProvider });
        setActiveTimeIndex(currentTimeIndex(liveProvider.timeSteps));
      });
    };
    const loadGrid = async () => {
      try {
        // A reload (retry or a live "new grid" hint) revalidates with the
        // server instead of reusing the browser's HTTP-cached copy.
        const response = await fetch(GRID_URL, { signal: controller.signal, cache: reloadToken > 0 ? "no-cache" : "default" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const servedStale = response.headers.has("Warning");
        const json = await response.text();
        const body = JSON.parse(json) as WeatherGridPayload | { readonly error?: string };
        if (!("grids" in body)) throw new Error("Invalid grid payload");
        show(body, servedStale || isOlderThanStaleLimit(body));
        if (!servedStale) cacheGridWhenIdle(json);
      } catch {
        if (controller.signal.aborted) return;
        const cached = await readCachedGrid();
        if (controller.signal.aborted) return;
        if (cached) {
          show(cached, true);
          return;
        }
        setWeatherData({
          status: "error",
          message: "Газрын зургийн мэдээ татагдсангүй. Сүлжээгээ шалгаад дахин оролдоно уу.",
        });
      }
    };
    // The grid (~65 KB gzip) feeds the map layers and the point panel, not the
    // hero. On a first load it comes third: after the hero has painted and
    // the forecast lists (which wait for idle) have rendered, so on slow
    // links it does not compete with hydration or the sheet's content. A
    // retry (reloadToken > 0) starts it at once.
    if (reloadToken === 0 && !listsSettled) return () => controller.abort();
    void loadGrid();
    return () => controller.abort();
  }, [reloadToken, listsSettled]);

  const provider = "provider" in weatherData ? weatherData.provider : null;
  const datasetId = provider?.metadata.datasetId ?? null;
  const datasetIdRef = useRef<string | null>(null);
  useEffect(() => {
    datasetIdRef.current = datasetId;
  }, [datasetId]);

  // Live "new grid published" hints, once the first grid is on screen.
  // Skipped on data-saver connections; the page still works without them.
  const liveEnabled = datasetId !== null;
  useEffect(() => {
    if (!liveEnabled) return;
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    return subscribeLiveUpdates({
      onGridUpdated: (next) => {
        if (next !== datasetIdRef.current) setReloadToken((token) => token + 1);
      },
    });
  }, [liveEnabled]);
  const dataStatus: WeatherDataStatus = weatherData.status;
  const metadata = provider?.metadata ?? null;
  const timeStep = provider ? provider.timeSteps[activeTimeIndex] ?? provider.timeSteps[0] : undefined;
  const activeLayerDefinition =
    WEATHER_LAYER_DEFINITIONS.find((layer) => layer.id === activeLayer) ??
    WEATHER_LAYER_DEFINITIONS[0];
  const layerPresentation = MAP_LAYER_PRESENTATION[activeLayer];
  const selectedSample = useMemo(
    () =>
      provider && timeStep
        ? provider.sample(
            selectedCoordinates.latitude,
            selectedCoordinates.longitude,
            timeStep.id,
          )
        : null,
    [provider, selectedCoordinates, timeStep],
  );

  useEffect(() => {
    const stepCount = provider?.timeSteps.length ?? 0;
    if (!isPlaying || stepCount === 0) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      setActiveTimeIndex((current) =>
        current >= stepCount - 1 ? 0 : current + 1,
      );
    }, 1_600);
    return () => window.clearInterval(interval);
  }, [isPlaying, provider]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const updateLiteMode = useCallback((enabled: boolean) => {
    window.localStorage.setItem(LITE_MODE_STORAGE_KEY, String(enabled));
    window.dispatchEvent(new Event(LITE_MODE_CHANGE_EVENT));
    if (enabled) setIsPlaying(false);
  }, []);

  // Map clicks inspect a point; they do not change the user's saved location.
  const handleCoordinateSelection = useCallback(
    (coordinates: WeatherCoordinates) => {
      setPickedLocation({ ...coordinates, label: "", source: "map" });
      setSnapChoice((current) => (current === "full" ? "half" : current === "closed" ? "peek" : current ?? "half"));
    },
    [],
  );

  const handleLocationSelection = useCallback((location: PickedLocation) => {
    setPickedLocation(location);
    setSnapChoice("half");
    if (location.source === "device" || location.source === "search") saveLocation(location, location.label);
  }, []);

  if (!activeLayerDefinition) return null;

  const forecast = "forecast" in pointForecast ? pointForecast.forecast : null;
  const timeline = provider ? (
    <ForecastTimeline
      timeSteps={provider.timeSteps}
      activeIndex={activeTimeIndex}
      isPlaying={isPlaying}
      onActiveIndexChange={(index) => {
        setActiveTimeIndex(index);
        setIsPlaying(false);
      }}
      onPlayingChange={setIsPlaying}
    />
  ) : null;

  return (
    <main className="explorer ds" data-lite={liteMode}>
      <a className="skip-link" href="#forecast-body">
        Цаг агаарын мэдээ рүү очих
      </a>

      <ExplorerHeader
        onSelectLocation={handleLocationSelection}
        dataStatus={dataStatus}
        generatedAt={metadata?.generatedAt ?? null}
      />

      <span className="sr-only" data-weather-status={dataStatus} aria-live="polite">
        {{
          live: "Газрын зургийн мэдээ шинэчлэгдлээ",
          stale: "Шинэ мэдээ татагдсангүй, хуучирсан мэдээг харуулж байна",
          loading: "Цаг агаарын мэдээ ачаалж байна",
          error: "Газрын зургийн мэдээ татагдсангүй",
        }[dataStatus]}
      </span>

      <div className="explorer-stage">
        <div className="map-stage" data-lite={liteMode} data-livestock={livestockShown}>
          {!liteMode && provider && timeStep ? (
            <DynamicWeatherMap
              provider={provider}
              activeLayer={activeLayer}
              timeSelector={timeStep.id}
              selectedCoordinates={selectedCoordinates}
              onSelectCoordinates={handleCoordinateSelection}
              showWindParticles={showWindParticles}
              areaOverlay={livestockShown ? areaOverlay : null}
              onMapStatusChange={(detail) => {
                setMapStatusMessage(detail.message ?? "");
              }}
            />
          ) : liteMode ? (
            <LiteMap
              sample={selectedSample}
              activeLayer={activeLayerDefinition}
              metadata={metadata}
              onEnableFullMap={() => updateLiteMode(false)}
            />
          ) : null}

          <div className="map-chips">
            <span className="chip map-chip" data-status={liteMode ? "lite" : dataStatus}>
              <i className={`layer-dot layer-dot--${activeLayer}`} aria-hidden="true" />
              {activeLayerDefinition.labelMn}
              <span className="map-chip__source">
                {liteMode ? "· Хэмнэлттэй" : { live: "· GFS", stale: "· Хуучирсан", loading: "· …", error: "· Мэдээгүй" }[dataStatus]}
              </span>
            </span>
            {!liteMode && provider ? (
              <div className="layer-legend" aria-label={`${layerPresentation.labelMn} өнгөний тайлбар`}>
                <span className="layer-legend__gradient" style={{ background: layerPresentation.gradient }} />
                <div className="layer-legend__range">
                  <span>{layerPresentation.minimum}</span>
                  <span>{layerPresentation.unit}</span>
                  <span>{layerPresentation.maximum}</span>
                </div>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="btn btn--secondary map-layers-button"
            aria-expanded={sidebarOpen}
            aria-controls="explorer-sidebar"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <LayersIcon />
            <span>Давхарга</span>
          </button>

          {weatherData.status === "error" ? (
            <div className="map-error notice" data-tone="danger" role="status">
              <span>{weatherData.message}</span>
              <button type="button" className="btn btn--secondary" onClick={() => {
                setWeatherData({ status: "loading" });
                setReloadToken((token) => token + 1);
              }}>
                Дахин оролдох
              </button>
            </div>
          ) : null}

          {livestockShown ? (
            <div className="livestock-anchor">
              <LivestockMapCard
                liteMode={liteMode}
                tappedPoint={selectedLocation.source === "map" ? selectedCoordinates : null}
                onOverlayChange={setAreaOverlay}
              />
            </div>
          ) : null}

          {wide ? <div className="map-timeline">{timeline}</div> : null}

          <p className="sr-only" aria-live="polite">
            {mapStatusMessage}
          </p>
        </div>

        <BottomSheet
          id="forecast-panel"
          label="Цаг агаарын мэдээ"
          snap={snap}
          onSnapChange={setSnapChoice}
          header={edgeHeroShown && edgeHeroCurrent
            ? <div className="hero-slot" data-edge-hero="" suppressHydrationWarning dangerouslySetInnerHTML={EDGE_HERO_HTML} />
            : <div className="hero-slot"><ForecastHero place={placeName} state={pointForecast} /></div>}
          // The server renders the default place. A visitor with a saved
          // place has html[data-saved-place] (set before first paint), which
          // hides that until their own place renders after hydration.
          serverDefault={hydrating && !pickedLocation}
          above={wide || liteMode ? null : timeline}
        >
          <div id="forecast-body" tabIndex={-1} className="forecast-body">
            {/* The server sends only the hero; the lists follow when idle,
                so the first frame and hydration stay small on slow phones. */}
            {forecast && lists ? (
              <lists.ForecastLists forecast={forecast} />
            ) : (
              <ForecastBodyPlaceholder state={pointForecast} />
            )}
            {metadata && timeStep ? (
              <WeatherPointPanel
                sample={selectedSample}
                timeStep={timeStep}
                metadata={metadata}
                stale={dataStatus === "stale"}
              >
                {/* Lite Mode has no map to float the timeline over. */}
                {!wide && liteMode ? timeline : null}
              </WeatherPointPanel>
            ) : null}
            {forecast && lists ? <lists.ForecastSource forecast={forecast} /> : null}
          </div>
        </BottomSheet>

        {sidebarOpen ? (
          <button
            type="button"
            className="layers-backdrop"
            onClick={() => setSidebarOpen(false)}
            aria-label="Давхаргын цэс хаах"
            tabIndex={-1}
          />
        ) : null}
        <ExplorerSidebar
          open={sidebarOpen}
          activeLayer={activeLayer}
          onLayerChange={setActiveLayer}
          onClose={() => setSidebarOpen(false)}
          liteMode={liteMode}
          onLiteModeChange={updateLiteMode}
          showWindParticles={showWindParticles}
          onWindParticlesChange={setShowWindParticles}
        />
      </div>

      <BottomNav
        label="Үндсэн цэс"
        items={[
          { key: "forecast", label: "Мэдээ", icon: "weather", active: (snap === "half" || snap === "full") && !sidebarOpen, controls: "forecast-panel", onSelect: () => { setSidebarOpen(false); setSnapChoice(snap === "half" ? "full" : "half"); } },
          { key: "map", label: "Газрын зураг", icon: "map", active: (snap === "closed" || snap === "peek") && !sidebarOpen, controls: "forecast-panel", onSelect: () => { setSidebarOpen(false); setSnapChoice("closed"); } },
          { key: "layers", label: "Давхарга", icon: "layers", active: sidebarOpen, controls: "explorer-sidebar", onSelect: () => setSidebarOpen((open) => !open) },
          { key: "alerts", label: "Сэрэмж", icon: "bell", href: "/alerts" },
        ]}
      />

      {savedLocation ? <LazyAlertBanner group="road" point={savedLocation} placeLabel={savedLocation.label} /> : null}
    </main>
  );
}

