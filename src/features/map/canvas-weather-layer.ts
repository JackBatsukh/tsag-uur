import type { Map as MapLibreMap } from "maplibre-gl";

import {
  createParticleWeatherSample,
  sampleParticleWeather,
  sampleWeatherGrid,
  sampleWindVector,
} from "@/features/weather-data";
import type {
  ParticleWeatherSample,
  WeatherGrid,
  WeatherLayerId,
} from "@/features/weather-data";

import { colorLookupTable, colorScaleForWeatherLayer } from "./color-scales";
import { rasterizeWeatherField } from "./weather-field-raster";
import type { FieldRasterInput } from "./weather-field-raster";
import type {
  WeatherOverlayRequest,
  WeatherOverlayResponse,
} from "./weather-overlay-protocol";

/** Model seconds advected per real second; sets on-screen particle speed. */
const SIMULATION_SECONDS_PER_REAL_SECOND = 40_000;
const INITIAL_PARTICLE_ZOOM = 4.1;
/** Soft fade at the model-domain edge, in degrees. */
const FIELD_FEATHER_DEGREES = 1.1;
const CROSSFADE_MS = 420;

interface RenderingProfile {
  readonly frameIntervalMs: number;
  readonly maxDevicePixelRatio: number;
  readonly overlaySampleSize: number;
  /** CSS px² of map per wind particle. */
  readonly areaPerParticle: number;
  readonly maximumParticles: number;
  readonly maximumPrecipitationParticles: number;
}

function renderingProfile(): RenderingProfile {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const connection = (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  }).connection;
  const constrained =
    window.matchMedia("(max-width: 48rem)").matches ||
    cores <= 4 ||
    memory <= 4 ||
    connection?.saveData === true ||
    connection?.effectiveType === "2g" ||
    connection?.effectiveType === "slow-2g";

  if (constrained) {
    return {
      frameIntervalMs: 1_000 / 30,
      maxDevicePixelRatio: 1,
      overlaySampleSize: 7,
      areaPerParticle: 2_600,
      maximumParticles: 420,
      maximumPrecipitationParticles: 220,
    };
  }

  if (cores >= 8 && memory >= 8) {
    return {
      frameIntervalMs: 1_000 / 60,
      maxDevicePixelRatio: 1.5,
      overlaySampleSize: 4,
      areaPerParticle: 1_150,
      maximumParticles: 1_400,
      maximumPrecipitationParticles: 700,
    };
  }

  return {
    frameIntervalMs: 1_000 / 45,
    maxDevicePixelRatio: 1.25,
    overlaySampleSize: 5,
    areaPerParticle: 1_700,
    maximumParticles: 900,
    maximumPrecipitationParticles: 450,
  };
}

function fitCanvas(
  canvas: HTMLCanvasElement,
  pixelRatio = 1,
): Readonly<{ cssWidth: number; cssHeight: number }> {
  const cssWidth = Math.max(1, canvas.clientWidth);
  const cssHeight = Math.max(1, canvas.clientHeight);
  const width = Math.max(1, Math.round(cssWidth * pixelRatio));
  const height = Math.max(1, Math.round(cssHeight * pixelRatio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { cssWidth, cssHeight };
}

function projectedGridCoordinates(
  map: MapLibreMap,
  width: number,
  height: number,
  sampleSize: number,
): Float32Array {
  const longitudes = new Float32Array(width);
  const latitudes = new Float32Array(height);
  for (let x = 0; x < width; x += 1) {
    longitudes[x] = map.unproject([(x + 0.5) * sampleSize, 0]).lng;
  }
  for (let y = 0; y < height; y += 1) {
    latitudes[y] = map.unproject([0, (y + 0.5) * sampleSize]).lat;
  }
  const coordinates = new Float32Array(width * height * 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 2;
      coordinates[offset] = longitudes[x] ?? 0;
      coordinates[offset + 1] = latitudes[y] ?? 0;
    }
  }
  return coordinates;
}

function valuesForLayer(
  grid: WeatherGrid,
  layer: WeatherLayerId,
): Float32Array {
  switch (layer) {
    case "temperature":
      return grid.fields.temperatureC;
    case "wind-speed":
      return grid.fields.windSpeedMps;
    case "precipitation":
      return grid.fields.hourlyPrecipitationMm;
    case "snowfall":
      return grid.fields.snowfallCm;
    case "humidity":
      return grid.fields.relativeHumidityPercent;
    case "pressure":
      return grid.fields.pressureHpa;
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Geographic extent of a canvas at the moment it was rendered. */
interface RenderedView {
  readonly west: number;
  readonly north: number;
  readonly east: number;
  readonly south: number;
}

function currentView(map: MapLibreMap, canvas: HTMLCanvasElement): RenderedView {
  const northWest = map.unproject([0, 0]);
  const southEast = map.unproject([canvas.clientWidth, canvas.clientHeight]);
  return { west: northWest.lng, north: northWest.lat, east: southEast.lng, south: southEast.lat };
}

function sameView(a: RenderedView | null, b: RenderedView): boolean {
  if (!a) return false;
  const tolerance = 1e-9;
  return (
    Math.abs(a.west - b.west) < tolerance &&
    Math.abs(a.north - b.north) < tolerance &&
    Math.abs(a.east - b.east) < tolerance &&
    Math.abs(a.south - b.south) < tolerance
  );
}

/**
 * Positions a canvas rendered for `view` over the current map view using a
 * GPU transform. Web Mercator without rotation or pitch maps any view change
 * to a uniform scale plus translation, so the content tracks pans and zooms
 * exactly until it is re-rendered on moveend.
 */
function followView(map: MapLibreMap, canvas: HTMLCanvasElement, view: RenderedView | null): void {
  if (!view) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width <= 0 || height <= 0) return;
  const topLeft = map.project([view.west, view.north]);
  const bottomRight = map.project([view.east, view.south]);
  const scaleX = (bottomRight.x - topLeft.x) / width;
  const scaleY = (bottomRight.y - topLeft.y) / height;
  const identity =
    Math.abs(topLeft.x) < 0.01 && Math.abs(topLeft.y) < 0.01 &&
    Math.abs(scaleX - 1) < 1e-4 && Math.abs(scaleY - 1) < 1e-4;
  canvas.style.transform = identity
    ? ""
    : `translate(${topLeft.x}px, ${topLeft.y}px) scale(${scaleX}, ${scaleY})`;
}

/**
 * Smooth colour field. Geographic projection stays on the MapLibre thread;
 * bicubic interpolation and colouring run in a Web Worker (with a
 * synchronous fallback). Requests are coalesced so map movement cannot queue
 * transferred buffers. New time steps and layers crossfade in.
 */
export class WeatherOverlayRenderer {
  readonly #map: MapLibreMap;
  readonly #canvas: HTMLCanvasElement;
  readonly #buffer = document.createElement("canvas");
  readonly #previous = document.createElement("canvas");
  readonly #sampleSize: number;
  readonly #lutCache = new Map<WeatherLayerId, Uint8ClampedArray>();
  #worker: Worker | null = null;
  #requestId = 0;
  #disposed = false;
  #inFlight = false;
  #pending: Readonly<{ grid: WeatherGrid; layer: WeatherLayerId }> | null = null;
  #requestMeta: Readonly<{ view: RenderedView; key: string }> | null = null;
  #renderedView: RenderedView | null = null;
  #renderedKey = "";
  #fadeFrame: number | null = null;

  constructor(map: MapLibreMap, canvas: HTMLCanvasElement) {
    this.#map = map;
    this.#canvas = canvas;
    this.#sampleSize = renderingProfile().overlaySampleSize;
    try {
      this.#worker = new Worker(
        new URL("./weather-overlay.worker.ts", import.meta.url),
        { type: "module", name: "weather-overlay" },
      );
      this.#worker.addEventListener("message", this.#handleMessage);
      this.#worker.addEventListener("error", this.#handleWorkerError);
    } catch {
      this.#worker = null;
    }
  }

  render(grid: WeatherGrid, layer: WeatherLayerId): void {
    if (this.#disposed) return;
    if (this.#inFlight) {
      // Keep only the newest state while the worker is busy.
      this.#pending = { grid, layer };
      return;
    }

    const size = fitCanvas(this.#canvas);
    const width = Math.max(1, Math.ceil(size.cssWidth / this.#sampleSize));
    const height = Math.max(1, Math.ceil(size.cssHeight / this.#sampleSize));
    const input = this.#rasterInput(grid, layer, width, height);
    const meta = {
      view: currentView(this.#map, this.#canvas),
      key: `${grid.timeStep.id}|${layer}`,
    };

    if (!this.#worker) {
      this.#present(rasterizeWeatherField(input), width, height, meta);
      return;
    }

    const request: WeatherOverlayRequest = { ...input, requestId: ++this.#requestId };
    this.#requestMeta = meta;
    this.#inFlight = true;
    try {
      this.#worker.postMessage(request, [
        input.coordinates.buffer,
        input.values.buffer,
        input.lut.buffer,
      ]);
    } catch {
      this.#inFlight = false;
      this.#handleWorkerError();
      this.#present(
        rasterizeWeatherField(this.#rasterInput(grid, layer, width, height)),
        width,
        height,
        meta,
      );
    }
  }

  /** Keeps the last rendered field aligned with the map during pan/zoom. */
  followMap(): void {
    followView(this.#map, this.#canvas, this.#renderedView);
  }

  dispose(): void {
    this.#disposed = true;
    this.#pending = null;
    this.#inFlight = false;
    if (this.#fadeFrame !== null) cancelAnimationFrame(this.#fadeFrame);
    this.#worker?.removeEventListener("message", this.#handleMessage);
    this.#worker?.removeEventListener("error", this.#handleWorkerError);
    this.#worker?.terminate();
    this.#worker = null;
  }

  #rasterInput(
    grid: WeatherGrid,
    layer: WeatherLayerId,
    width: number,
    height: number,
  ): FieldRasterInput {
    let lut = this.#lutCache.get(layer);
    if (!lut) {
      lut = colorLookupTable(layer);
      this.#lutCache.set(layer, lut);
    }
    const stops = colorScaleForWeatherLayer(layer);
    return {
      width,
      height,
      coordinates: projectedGridCoordinates(this.#map, width, height, this.#sampleSize),
      values: valuesForLayer(grid, layer).slice(),
      columns: grid.columns,
      rows: grid.rows,
      west: grid.bounds.west,
      south: grid.bounds.south,
      east: grid.bounds.east,
      north: grid.bounds.north,
      longitudeStep: grid.longitudeStep,
      latitudeStep: grid.latitudeStep,
      // A copy, because the worker transfer detaches the buffer.
      lut: lut.slice(),
      lutMinimum: stops[0]?.value ?? 0,
      lutMaximum: stops.at(-1)?.value ?? 1,
      featherDegrees: FIELD_FEATHER_DEGREES,
    };
  }

  #present(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    meta: Readonly<{ view: RenderedView; key: string }>,
  ): void {
    const context = this.#canvas.getContext("2d", { alpha: true });
    const bufferContext = this.#buffer.getContext("2d", { alpha: true });
    if (!context || !bufferContext) return;
    this.#buffer.width = width;
    this.#buffer.height = height;
    bufferContext.putImageData(
      new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer), width, height),
      0,
      0,
    );

    if (this.#fadeFrame !== null) {
      cancelAnimationFrame(this.#fadeFrame);
      this.#fadeFrame = null;
    }
    // Crossfade only when the data changed in place (new time step or layer);
    // a re-render after panning simply replaces the transformed image.
    const crossfade =
      meta.key !== this.#renderedKey &&
      this.#renderedKey !== "" &&
      sameView(this.#renderedView, meta.view) &&
      !prefersReducedMotion();

    this.#renderedView = meta.view;
    this.#renderedKey = meta.key;
    this.followMap();

    if (!crossfade) {
      this.#drawBuffer(context, 1);
      return;
    }

    this.#previous.width = this.#canvas.width;
    this.#previous.height = this.#canvas.height;
    this.#previous.getContext("2d")?.drawImage(this.#canvas, 0, 0);
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / CROSSFADE_MS);
      const eased = progress * progress * (3 - 2 * progress);
      context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
      context.globalAlpha = 1 - eased;
      context.drawImage(this.#previous, 0, 0);
      this.#drawBuffer(context, eased, false);
      context.globalAlpha = 1;
      this.#fadeFrame = progress < 1 ? requestAnimationFrame(step) : null;
    };
    this.#fadeFrame = requestAnimationFrame(step);
  }

  #drawBuffer(context: CanvasRenderingContext2D, alpha: number, clear = true): void {
    if (clear) context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.globalAlpha = alpha;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(this.#buffer, 0, 0, this.#canvas.width, this.#canvas.height);
    context.globalAlpha = 1;
  }

  readonly #handleMessage = (event: MessageEvent<WeatherOverlayResponse>) => {
    const response = event.data;
    this.#inFlight = false;
    if (this.#disposed || response.requestId !== this.#requestId) return;
    const meta = this.#requestMeta;
    const pending = this.#pending;
    this.#pending = null;
    if (meta) this.#present(response.pixels, response.width, response.height, meta);
    if (pending) this.render(pending.grid, pending.layer);
  };

  readonly #handleWorkerError = () => {
    this.#worker?.terminate();
    this.#worker = null;
    this.#inFlight = false;
    const pending = this.#pending;
    this.#pending = null;
    if (pending && !this.#disposed) this.render(pending.grid, pending.layer);
  };
}

export interface WindRendererOptions {
  readonly reducedMotion: boolean;
  readonly enabled: boolean;
}

/** Recorded trail points per wind particle (ring buffer). */
const TRAIL_POINTS = 7;
/** Seconds between recorded trail points; the head segment is always live. */
const TRAIL_INTERVAL_SECONDS = 0.075;
const SPEED_CLASSES = 3;
const PRECIPITATION_KINDS = { rain: 0, snow: 1, dust: 2, idle: 255 } as const;
const ALPHA_BINS = 3;

function speedClass(speedMps: number): number {
  return speedMps < 4 ? 0 : speedMps < 10 ? 1 : 2;
}

function precipitationIntensity(sample: ParticleWeatherSample): number {
  if (sample.condition === "dusty") return Math.min(1, 0.3 + sample.windSpeedMps / 18);
  if (sample.condition !== "rain" && sample.condition !== "snow") return 0;
  return Math.min(1, 0.25 + sample.hourlyPrecipitationMm / 2.5);
}

/** Web Mercator northing, linear in screen y when the map is not rotated. */
function mercatorY(latitude: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360));
}

/**
 * Animated wind trails plus rain, snow and dust particles.
 *
 * Wind particles are advected through the U/V field in geographic space and
 * leave fading trails. Trails are drawn from a short position history and
 * batched into one stroke per (age, speed) bucket, so a frame costs a few
 * dozen draw calls regardless of particle count, and the canvas is fully
 * cleared each frame (no smearing). Precipitation particles only appear
 * where the grid reports rain, snow or dust, with density from intensity.
 */
export class WindParticleRenderer {
  readonly #map: MapLibreMap;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D | null;
  readonly #profile = renderingProfile();
  readonly #intersectionObserver: IntersectionObserver | null;
  readonly #sample = createParticleWeatherSample();
  #grid: WeatherGrid;
  #frameId: number | null = null;
  #lastFrameTime = 0;
  #enabled: boolean;
  #reducedMotion: boolean;
  #disposed = false;
  #visible = true;
  /** Time since the last recorded trail point, so trails span ~0.5 s at any frame rate. */
  #trailClock = 0;
  /** Bumped whenever the map view may have changed. */
  #viewVersion = 0;
  #projectedVersion = -1;
  #renderedView: RenderedView | null = null;
  #spawnArea: RenderedView | null = null;
  #spawnAreaVersion = -1;
  // Linear screen mapping for the current view: x = ax*lng + bx, y = ay*mercY + by.
  #ax = 0;
  #bx = 0;
  #ay = 0;
  #by = 0;
  #linearProjection = false;

  // Wind particles (structure of arrays).
  #count = 0;
  readonly #longitude: Float64Array;
  readonly #latitude: Float64Array;
  readonly #age: Int32Array;
  readonly #maxAge: Int32Array;
  readonly #dying: Uint8Array;
  readonly #speedClass: Uint8Array;
  readonly #headX: Float32Array;
  readonly #headY: Float32Array;
  readonly #trailX: Float32Array;
  readonly #trailY: Float32Array;
  readonly #trailStart: Int32Array;
  readonly #trailLength: Int32Array;

  // Precipitation particles.
  readonly #precipCount: number;
  readonly #px: Float32Array;
  readonly #py: Float32Array;
  readonly #pvx: Float32Array;
  readonly #pvy: Float32Array;
  readonly #plife: Float32Array;
  readonly #pmaxLife: Float32Array;
  readonly #pkind: Uint8Array;
  readonly #psize: Float32Array;
  readonly #pphase: Float32Array;
  readonly #pintensity: Float32Array;
  readonly #pstorm: Uint8Array;

  /** Trail colours per bucket: light for opaque fields, dark over the bare basemap. */
  readonly #lightTrailStyles: readonly string[];
  readonly #darkTrailStyles: readonly string[];
  #trailStyles: readonly string[];
  readonly #trailWidths: readonly number[];

  constructor(
    map: MapLibreMap,
    canvas: HTMLCanvasElement,
    grid: WeatherGrid,
    options: WindRendererOptions,
  ) {
    this.#map = map;
    this.#canvas = canvas;
    this.#context = canvas.getContext("2d", { alpha: true, desynchronized: true });
    this.#grid = grid;
    this.#enabled = options.enabled;
    this.#reducedMotion = options.reducedMotion;

    const capacity = this.#profile.maximumParticles;
    this.#longitude = new Float64Array(capacity);
    this.#latitude = new Float64Array(capacity);
    this.#age = new Int32Array(capacity);
    this.#maxAge = new Int32Array(capacity);
    this.#dying = new Uint8Array(capacity);
    this.#speedClass = new Uint8Array(capacity);
    this.#headX = new Float32Array(capacity);
    this.#headY = new Float32Array(capacity);
    this.#trailX = new Float32Array(capacity * TRAIL_POINTS);
    this.#trailY = new Float32Array(capacity * TRAIL_POINTS);
    this.#trailStart = new Int32Array(capacity);
    this.#trailLength = new Int32Array(capacity);

    const precipCapacity = this.#profile.maximumPrecipitationParticles;
    this.#precipCount = precipCapacity;
    this.#px = new Float32Array(precipCapacity);
    this.#py = new Float32Array(precipCapacity);
    this.#pvx = new Float32Array(precipCapacity);
    this.#pvy = new Float32Array(precipCapacity);
    this.#plife = new Float32Array(precipCapacity);
    this.#pmaxLife = new Float32Array(precipCapacity);
    this.#pkind = new Uint8Array(precipCapacity).fill(PRECIPITATION_KINDS.idle);
    this.#psize = new Float32Array(precipCapacity);
    this.#pphase = new Float32Array(precipCapacity);
    this.#pintensity = new Float32Array(precipCapacity);
    this.#pstorm = new Uint8Array(precipCapacity);

    // Trail bucket = segmentAge * SPEED_CLASSES + speedClass. Newer segments
    // and faster air are brighter; calm air stays subtle.
    const light: string[] = [];
    const dark: string[] = [];
    const widths: number[] = [];
    for (let segment = 0; segment < TRAIL_POINTS; segment += 1) {
      const fade = Math.pow(1 - segment / TRAIL_POINTS, 1.35);
      for (let speed = 0; speed < SPEED_CLASSES; speed += 1) {
        const base = [0.62, 0.82, 0.96][speed] ?? 0.8;
        light.push(`rgba(255, 255, 255, ${(base * fade).toFixed(3)})`);
        dark.push(`rgba(32, 58, 78, ${(base * fade * 0.7).toFixed(3)})`);
        widths.push([1, 1.25, 1.6][speed] ?? 1.2);
      }
    }
    this.#lightTrailStyles = light;
    this.#darkTrailStyles = dark;
    this.#trailStyles = light;
    this.#trailWidths = widths;

    this.#intersectionObserver = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => {
          const entry = entries[0];
          this.#visible = entry?.isIntersecting ?? true;
          if (this.#visible) this.restart();
          else this.#stopFrame();
        })
      : null;
    this.#intersectionObserver?.observe(canvas);
    document.addEventListener("visibilitychange", this.#handleVisibility);

    this.#resizePool(true);
    this.restart();
  }

  /** New time step: keep wind particles flowing through the new field. */
  setGrid(grid: WeatherGrid): void {
    this.#grid = grid;
    // Precipitation belongs to a single time step; respawn it from new data.
    this.#plife.set(this.#pmaxLife);
    this.redrawStatic();
  }

  /**
   * Layers that leave most of the map uncoloured (precipitation, snow) show
   * the light basemap, where white trails vanish; use dark trails there.
   */
  setTrailTone(tone: "light" | "dark"): void {
    this.#trailStyles = tone === "dark" ? this.#darkTrailStyles : this.#lightTrailStyles;
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    this.restart();
  }

  setReducedMotion(reducedMotion: boolean): void {
    this.#reducedMotion = reducedMotion;
    this.restart();
  }

  resize(): void {
    this.restart();
    this.#resizePool(false);
  }

  /** Called on moveend: keep geographic particle positions, rebuild trails. */
  refreshViewport(): void {
    this.restart();
    this.#resizePool(false);
  }

  /** Keeps the last drawn frame aligned with the map during pan/zoom. */
  followMap(): void {
    followView(this.#map, this.#canvas, this.#renderedView);
  }

  restart(): void {
    this.#viewVersion += 1;
    this.#stopFrame();
    fitCanvas(
      this.#canvas,
      Math.min(window.devicePixelRatio || 1, this.#profile.maxDevicePixelRatio),
    );
    this.#canvas.style.transform = "";
    this.#renderedView = null;
    this.#context?.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    // Trails are in screen space; a new view starts them fresh.
    this.#trailLength.fill(0);
    this.#plife.set(this.#pmaxLife);
    if (!this.#enabled || this.#disposed || !this.#visible || document.hidden) return;
    if (this.#reducedMotion) {
      this.redrawStatic();
      return;
    }
    this.#lastFrameTime = performance.now();
    this.#frameId = requestAnimationFrame(this.#drawFrame);
  }

  redrawStatic(): void {
    if (!this.#enabled || !this.#reducedMotion || this.#disposed) return;
    fitCanvas(
      this.#canvas,
      Math.min(window.devicePixelRatio || 1, this.#profile.maxDevicePixelRatio),
    );
    const context = this.#context;
    if (!context) return;
    const cssWidth = Math.max(1, this.#canvas.clientWidth);
    const cssHeight = Math.max(1, this.#canvas.clientHeight);
    const ratio = this.#canvas.width / cssWidth;
    this.#canvas.style.transform = "";
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.save();
    context.scale(ratio, ratio);
    context.strokeStyle = "rgba(255, 255, 255, 0.8)";
    context.fillStyle = "rgba(255, 255, 255, 0.85)";
    context.lineWidth = 1.1;
    for (let y = 28; y < cssHeight; y += 58) {
      for (let x = 28; x < cssWidth; x += 58) {
        const coordinates = this.#map.unproject([x, y]);
        const sample = sampleWeatherGrid(this.#grid, coordinates.lat, coordinates.lng);
        if (!sample) continue;
        const scale = 0.72;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + sample.windUMps * scale, y - sample.windVMps * scale);
        context.stroke();
        if (sample.condition === "snow") {
          context.beginPath();
          context.arc(x, y, 1.7, 0, Math.PI * 2);
          context.fill();
        } else if (sample.condition === "rain") {
          context.beginPath();
          context.moveTo(x - 1, y - 2);
          context.lineTo(x + 1, y + 3);
          context.stroke();
        }
      }
    }
    context.restore();
    this.#renderedView = currentView(this.#map, this.#canvas);
  }

  dispose(): void {
    this.#disposed = true;
    this.#stopFrame();
    this.#intersectionObserver?.disconnect();
    document.removeEventListener("visibilitychange", this.#handleVisibility);
    this.#canvas.width = 1;
    this.#canvas.height = 1;
  }

  readonly #handleVisibility = (): void => {
    if (document.hidden) this.#stopFrame();
    else this.restart();
  };

  #stopFrame(): void {
    if (this.#frameId !== null) cancelAnimationFrame(this.#frameId);
    this.#frameId = null;
  }

  #updateProjection(): void {
    this.#projectedVersion = this.#viewVersion;
    this.#linearProjection = this.#map.getBearing() === 0 && this.#map.getPitch() === 0;
    if (!this.#linearProjection) return;
    const a = this.#map.project([100, 44]);
    const b = this.#map.project([110, 50]);
    this.#ax = (b.x - a.x) / 10;
    this.#bx = a.x - this.#ax * 100;
    const ya = mercatorY(44);
    const yb = mercatorY(50);
    this.#ay = (b.y - a.y) / (yb - ya);
    this.#by = a.y - this.#ay * ya;
  }

  /** Writes the screen position of a point into headX/headY[index]. */
  #project(index: number, longitude: number, latitude: number): void {
    if (this.#linearProjection) {
      this.#headX[index] = this.#ax * longitude + this.#bx;
      this.#headY[index] = this.#ay * mercatorY(latitude) + this.#by;
      return;
    }
    const point = this.#map.project([longitude, latitude]);
    this.#headX[index] = point.x;
    this.#headY[index] = point.y;
  }

  #targetCount(): number {
    const width = this.#canvas.clientWidth;
    const height = this.#canvas.clientHeight;
    return Math.max(
      40,
      Math.min(this.#profile.maximumParticles, Math.round((width * height) / this.#profile.areaPerParticle)),
    );
  }

  #resizePool(initial: boolean): void {
    const target = this.#targetCount();
    for (let index = initial ? 0 : this.#count; index < target; index += 1) {
      this.#spawn(index, true);
    }
    this.#count = target;
  }

  /** Visible part of the model domain, in degrees. */
  #spawnBounds(): RenderedView {
    const bounds = this.#grid.bounds;
    const view = currentView(this.#map, this.#canvas);
    const west = Math.max(bounds.west, view.west);
    const east = Math.min(bounds.east, view.east);
    const south = Math.max(bounds.south, view.south);
    const north = Math.min(bounds.north, view.north);
    return west < east && south < north
      ? { west, east, south, north }
      : { west: bounds.west, east: bounds.east, south: bounds.south, north: bounds.north };
  }

  #spawn(index: number, randomAge: boolean): void {
    if (this.#spawnAreaVersion !== this.#viewVersion || !this.#spawnArea) {
      this.#spawnArea = this.#spawnBounds();
      this.#spawnAreaVersion = this.#viewVersion;
    }
    const area = this.#spawnArea;
    this.#longitude[index] = area.west + Math.random() * (area.east - area.west);
    this.#latitude[index] = area.south + Math.random() * (area.north - area.south);
    const maxAge = 70 + Math.floor(Math.random() * 90);
    this.#maxAge[index] = maxAge;
    this.#age[index] = randomAge ? Math.floor(Math.random() * maxAge) : 0;
    this.#dying[index] = 0;
    this.#trailLength[index] = 0;
    this.#trailStart[index] = 0;
  }

  #pushTrailPoint(index: number): void {
    const base = index * TRAIL_POINTS;
    const length = this.#trailLength[index] ?? 0;
    const start = this.#trailStart[index] ?? 0;
    if (length < TRAIL_POINTS) {
      const slot = (start + length) % TRAIL_POINTS;
      this.#trailX[base + slot] = this.#headX[index] ?? 0;
      this.#trailY[base + slot] = this.#headY[index] ?? 0;
      this.#trailLength[index] = length + 1;
    } else {
      this.#trailX[base + start] = this.#headX[index] ?? 0;
      this.#trailY[base + start] = this.#headY[index] ?? 0;
      this.#trailStart[index] = (start + 1) % TRAIL_POINTS;
    }
  }

  #stepWind(deltaSeconds: number, cssWidth: number, cssHeight: number): void {
    const grid = this.#grid;
    const sample = this.#sample;
    // Geographic advection stays faithful to the U/V grid; zoom scaling keeps
    // on-screen speed calm at local zooms. Constant within a frame.
    const zoomTimeScale = Math.pow(2, INITIAL_PARTICLE_ZOOM - this.#map.getZoom());
    const simulationSeconds =
      deltaSeconds * SIMULATION_SECONDS_PER_REAL_SECOND *
      Math.max(0.018, Math.min(1.65, zoomTimeScale));
    this.#trailClock += deltaSeconds;
    const recordTrail = this.#trailClock >= TRAIL_INTERVAL_SECONDS;
    if (recordTrail) this.#trailClock %= TRAIL_INTERVAL_SECONDS;

    for (let index = 0; index < this.#count; index += 1) {
      if (this.#dying[index]) {
        // Retract the trail from its tail, then respawn: no popping.
        const length = this.#trailLength[index] ?? 0;
        if (length <= 0) {
          this.#spawn(index, false);
        } else if (recordTrail) {
          this.#trailStart[index] = ((this.#trailStart[index] ?? 0) + 1) % TRAIL_POINTS;
          this.#trailLength[index] = length - 1;
        }
        continue;
      }

      const latitude = this.#latitude[index] ?? 0;
      const longitude = this.#longitude[index] ?? 0;
      if (
        !sampleWindVector(grid, latitude, longitude, sample) ||
        (this.#age[index] ?? 0) > (this.#maxAge[index] ?? 0)
      ) {
        this.#dying[index] = 1;
        continue;
      }

      if ((this.#trailLength[index] ?? 0) === 0) {
        this.#project(index, longitude, latitude);
        this.#pushTrailPoint(index);
      }

      const nextLatitude = latitude + (sample.windVMps * simulationSeconds) / 111_320;
      const nextLongitude =
        longitude +
        (sample.windUMps * simulationSeconds) /
          (111_320 * Math.max(0.25, Math.cos((nextLatitude * Math.PI) / 180)));
      this.#latitude[index] = nextLatitude;
      this.#longitude[index] = nextLongitude;
      this.#age[index] = (this.#age[index] ?? 0) + 1;
      this.#speedClass[index] = speedClass(sample.windSpeedMps);
      this.#project(index, nextLongitude, nextLatitude);
      const x = this.#headX[index] ?? 0;
      const y = this.#headY[index] ?? 0;
      if (x < -20 || y < -20 || x > cssWidth + 20 || y > cssHeight + 20) {
        this.#dying[index] = 1;
        continue;
      }
      if (recordTrail) this.#pushTrailPoint(index);
    }
  }

  #drawWind(context: CanvasRenderingContext2D): void {
    const buckets = TRAIL_POINTS * SPEED_CLASSES;
    const paths: Path2D[] = [];
    for (let bucket = 0; bucket < buckets; bucket += 1) paths.push(new Path2D());

    for (let index = 0; index < this.#count; index += 1) {
      const length = this.#trailLength[index] ?? 0;
      if (length === 0) continue;
      const base = index * TRAIL_POINTS;
      const start = this.#trailStart[index] ?? 0;
      const speed = this.#speedClass[index] ?? 0;
      // Live head segment (newest recorded point → current position), unless
      // the particle is retracting.
      const live = !this.#dying[index];
      let newerX = this.#headX[index] ?? 0;
      let newerY = this.#headY[index] ?? 0;
      let segment = 0;
      for (let offset = length - 1; offset >= 0; offset -= 1) {
        const slot = base + ((start + offset) % TRAIL_POINTS);
        const x = this.#trailX[slot] ?? 0;
        const y = this.#trailY[slot] ?? 0;
        if (live || offset < length - 1) {
          const path = paths[segment * SPEED_CLASSES + speed];
          path?.moveTo(newerX, newerY);
          path?.lineTo(x, y);
          segment += 1;
        }
        newerX = x;
        newerY = y;
        if (segment >= TRAIL_POINTS) break;
      }
    }

    context.lineCap = "round";
    for (let bucket = 0; bucket < buckets; bucket += 1) {
      const path = paths[bucket];
      if (!path) continue;
      context.strokeStyle = this.#trailStyles[bucket] ?? "#fff";
      context.lineWidth = this.#trailWidths[bucket] ?? 1;
      context.stroke(path);
    }
  }

  #spawnPrecipitation(index: number, cssWidth: number, cssHeight: number): void {
    const sample = this.#sample;
    // Rejection sampling: density follows precipitation intensity.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const x = Math.random() * cssWidth;
      const y = Math.random() * cssHeight;
      const point = this.#map.unproject([x, y]);
      if (!sampleParticleWeather(this.#grid, point.lat, point.lng, sample)) continue;
      const intensity = precipitationIntensity(sample);
      if (intensity <= 0 || Math.random() > intensity) continue;

      const storm = sample.windSpeedMps >= 9 ? 1 : 0;
      const windX = sample.windUMps;
      const windY = -sample.windVMps;
      this.#px[index] = x;
      this.#py[index] = y;
      this.#pintensity[index] = intensity;
      this.#pstorm[index] = storm;
      this.#pphase[index] = Math.random() * Math.PI * 2;
      this.#plife[index] = 0;
      if (sample.condition === "snow") {
        this.#pkind[index] = PRECIPITATION_KINDS.snow;
        this.#pvx[index] = windX * (storm ? 9 : 4.5);
        this.#pvy[index] = 38 + Math.random() * 34 + windY * 2;
        this.#psize[index] = 0.9 + Math.random() * 1.4 + (storm ? 0.3 : 0);
        this.#pmaxLife[index] = 1.8 + Math.random() * 2.2;
      } else if (sample.condition === "rain") {
        this.#pkind[index] = PRECIPITATION_KINDS.rain;
        this.#pvx[index] = windX * (storm ? 16 : 9);
        this.#pvy[index] = 430 + Math.random() * 180 + windY * 3;
        this.#psize[index] = 1;
        this.#pmaxLife[index] = 0.35 + Math.random() * 0.45;
      } else {
        this.#pkind[index] = PRECIPITATION_KINDS.dust;
        this.#pvx[index] = windX * 14;
        this.#pvy[index] = windY * 14 + (Math.random() - 0.5) * 12;
        this.#psize[index] = 1;
        this.#pmaxLife[index] = 0.8 + Math.random() * 0.9;
      }
      return;
    }
    // Nothing falls here now; try again shortly.
    this.#pkind[index] = PRECIPITATION_KINDS.idle;
    this.#plife[index] = 0;
    this.#pmaxLife[index] = 0.15 + Math.random() * 0.5;
  }

  #stepAndDrawPrecipitation(
    context: CanvasRenderingContext2D,
    deltaSeconds: number,
    time: number,
    cssWidth: number,
    cssHeight: number,
  ): void {
    const rainPaths = [new Path2D(), new Path2D(), new Path2D()];
    const snowPaths = [new Path2D(), new Path2D(), new Path2D()];
    const dustPaths = [new Path2D(), new Path2D(), new Path2D()];
    // Spread respawn sampling across frames.
    let spawnBudget = Math.ceil(this.#precipCount / 20);

    for (let index = 0; index < this.#precipCount; index += 1) {
      const maxLife = this.#pmaxLife[index] ?? 0;
      const life = (this.#plife[index] ?? 0) + deltaSeconds;
      if (life >= maxLife) {
        if (spawnBudget <= 0) continue;
        spawnBudget -= 1;
        this.#spawnPrecipitation(index, cssWidth, cssHeight);
        continue;
      }
      this.#plife[index] = life;
      const kind = this.#pkind[index] ?? PRECIPITATION_KINDS.idle;
      if (kind === PRECIPITATION_KINDS.idle) continue;

      let x = (this.#px[index] ?? 0) + (this.#pvx[index] ?? 0) * deltaSeconds;
      const y = (this.#py[index] ?? 0) + (this.#pvy[index] ?? 0) * deltaSeconds;
      if (kind === PRECIPITATION_KINDS.snow) {
        // Gentle sideways sway for falling flakes.
        x += Math.sin(time * 0.0021 + (this.#pphase[index] ?? 0)) * 16 * deltaSeconds;
      }
      this.#px[index] = x;
      this.#py[index] = y;
      if (x < -10 || y < -10 || x > cssWidth + 10 || y > cssHeight + 10) {
        this.#plife[index] = maxLife;
        continue;
      }

      // Fade in and out over the particle's life; bucket by brightness.
      const progress = life / maxLife;
      const envelope = Math.min(1, progress * 5, (1 - progress) * 4);
      const strength = envelope * (0.45 + 0.55 * (this.#pintensity[index] ?? 0));
      const bin = Math.min(ALPHA_BINS - 1, Math.floor(strength * ALPHA_BINS));

      if (kind === PRECIPITATION_KINDS.rain) {
        const streak = this.#pstorm[index] ? 0.034 : 0.024;
        const path = rainPaths[bin];
        path?.moveTo(x, y);
        path?.lineTo(x - (this.#pvx[index] ?? 0) * streak, y - (this.#pvy[index] ?? 0) * streak);
      } else if (kind === PRECIPITATION_KINDS.snow) {
        const size = this.#psize[index] ?? 1;
        const path = snowPaths[bin];
        path?.moveTo(x + size, y);
        path?.arc(x, y, size, 0, Math.PI * 2);
      } else {
        const path = dustPaths[bin];
        path?.moveTo(x, y);
        path?.lineTo(x - (this.#pvx[index] ?? 0) * 0.05, y - (this.#pvy[index] ?? 0) * 0.05);
      }
    }

    context.lineCap = "round";
    for (let bin = 0; bin < ALPHA_BINS; bin += 1) {
      const alpha = (bin + 1) / ALPHA_BINS;
      const rain = rainPaths[bin];
      if (rain) {
        context.strokeStyle = `rgba(214, 236, 255, ${(0.85 * alpha).toFixed(2)})`;
        context.lineWidth = 1.05;
        context.stroke(rain);
      }
      const snow = snowPaths[bin];
      if (snow) {
        context.fillStyle = `rgba(255, 255, 255, ${(0.95 * alpha).toFixed(2)})`;
        context.fill(snow);
      }
      const dust = dustPaths[bin];
      if (dust) {
        context.strokeStyle = `rgba(222, 176, 112, ${(0.75 * alpha).toFixed(2)})`;
        context.lineWidth = 1.6;
        context.stroke(dust);
      }
    }
  }

  readonly #drawFrame = (now: number): void => {
    if (this.#disposed || !this.#enabled || !this.#visible || document.hidden) return;
    const elapsed = now - this.#lastFrameTime;
    if (elapsed < this.#profile.frameIntervalMs - 1) {
      this.#frameId = requestAnimationFrame(this.#drawFrame);
      return;
    }
    this.#lastFrameTime = now;
    if (this.#map.isMoving()) {
      // The canvas follows the map via a CSS transform until moveend.
      this.#frameId = requestAnimationFrame(this.#drawFrame);
      return;
    }
    const context = this.#context;
    if (!context) return;
    if (this.#projectedVersion !== this.#viewVersion) this.#updateProjection();

    const deltaSeconds = Math.min(elapsed / 1_000, 0.05);
    const cssWidth = Math.max(1, this.#canvas.clientWidth);
    const cssHeight = Math.max(1, this.#canvas.clientHeight);
    const ratio = this.#canvas.width / cssWidth;

    this.#stepWind(deltaSeconds, cssWidth, cssHeight);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.#drawWind(context);
    this.#stepAndDrawPrecipitation(context, deltaSeconds, now, cssWidth, cssHeight);
    context.setTransform(1, 0, 0, 1, 0, 0);
    if (!this.#renderedView) this.#renderedView = currentView(this.#map, this.#canvas);

    this.#frameId = requestAnimationFrame(this.#drawFrame);
  };
}
