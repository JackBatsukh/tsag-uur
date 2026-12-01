/**
 * Heuristic likely-location model for missing livestock.
 *
 * A seeded Monte Carlo simulation moves simulated animals hour by hour from
 * the last-seen point through the archived weather:
 * - calm weather: slow grazing as a correlated random walk, mostly resting
 *   at night;
 * - wind, snow and rain: animals drift downwind faster, as herders observe
 *   in storms (sheep and goats turning tail to the wind);
 * - species sets the walking speed, the herder's observed direction biases
 *   the first hours, and the herder's maximum search distance caps travel.
 *
 * The output is a density estimate, not a validated prediction: terrain,
 * fences, water, pasture and the animals' habits are not modelled, and the
 * speed parameters are approximate. The UI must present it that way.
 */

import type { HerderCoordinates, HerderHourlyWeather } from "./types.ts";

export interface LivestockProbabilityInput {
  readonly origin: HerderCoordinates;
  /** Hourly weather from the last-seen time up to now, oldest first. */
  readonly hours: readonly HerderHourlyWeather[];
  readonly species: string;
  readonly maxSearchKm: number;
  /** Direction the animals were seen heading, if any (degrees, 0 = north). */
  readonly observedDirectionDegrees: number | null;
  readonly particleCount?: number;
}

/** A contour of the highest-density region holding `mass` of the probability. */
export interface ProbabilityContour {
  readonly mass: number;
  /** Line segments [[lon, lat], [lon, lat]] from marching squares. */
  readonly segments: readonly (readonly [readonly [number, number], readonly [number, number]])[];
  readonly areaKm2: number;
}

export interface LivestockProbabilityResult {
  /** Simulated end positions [lon, lat] for a heatmap. */
  readonly points: readonly (readonly [number, number])[];
  /** Most likely location (density peak). */
  readonly peak: Readonly<HerderCoordinates & { distanceKm: number; bearingDegrees: number }>;
  readonly contours: readonly ProbabilityContour[];
  /** Mean simulated position per hour, from the last-seen point onward. */
  readonly meanPath: readonly (readonly [number, number])[];
  readonly medianDistanceKm: number;
  readonly hoursSimulated: number;
  readonly stormHours: number;
}

interface SpeciesProfile {
  /** Walking speed while grazing, km/h. */
  readonly calmKmh: number;
  /** Walking speed when drifting before a storm, km/h. */
  readonly stormKmh: number;
}

/** Approximate speeds; not field-validated. */
const SPECIES_PROFILES: Readonly<Record<string, SpeciesProfile>> = {
  Хонь: { calmKmh: 0.35, stormKmh: 2.2 },
  Ямаа: { calmKmh: 0.4, stormKmh: 2.2 },
  Үхэр: { calmKmh: 0.35, stormKmh: 1.6 },
  Сарлаг: { calmKmh: 0.35, stormKmh: 1.4 },
  Адуу: { calmKmh: 0.9, stormKmh: 3.5 },
  Тэмээ: { calmKmh: 0.7, stormKmh: 2.5 },
};
const DEFAULT_PROFILE: SpeciesProfile = { calmKmh: 0.4, stormKmh: 2 };

export const PROBABILITY_MASSES = [0.5, 0.8] as const;
const KM_PER_DEGREE = 111.32;
const GRID_SIZE = 64;
const DEG = Math.PI / 180;

/** Small deterministic PRNG so the same inputs always give the same map. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function hashSeed(input: LivestockProbabilityInput): number {
  const text = [
    input.origin.latitude.toFixed(5),
    input.origin.longitude.toFixed(5),
    input.species,
    input.maxSearchKm,
    input.observedDirectionDegrees ?? "-",
    input.hours[0]?.time ?? "",
    input.hours.length,
  ].join("|");
  let hash = 2_166_136_261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function gaussian(random: () => number): number {
  const u = Math.max(1e-12, random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/** Moves `from` towards `to` (radians) by `weight` along the shorter arc. */
function blendAngle(from: number, to: number, weight: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * weight;
}

/** 0 in calm air, 1 in a strong storm. */
function stormStrength(hour: HerderHourlyWeather): number {
  const wind = Math.max(hour.windGustMps, hour.windSpeedMps);
  const windPart = Math.min(1, Math.max(0, (wind - 6) / 10));
  const precipitationPart =
    (hour.snowfallCm >= 0.1 ? 0.3 : 0) + (hour.precipitationMm >= 1 ? 0.15 : 0);
  return Math.min(1, windPart + (windPart > 0 ? precipitationPart : precipitationPart * 0.5));
}

/** Local solar hour from UTC time and longitude, good enough for day/night. */
function solarHour(isoTime: string, longitude: number): number {
  const date = new Date(isoTime);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + longitude / 15;
  return ((hours % 24) + 24) % 24;
}

interface LocalFrame {
  readonly kmPerLongitude: number;
  readonly origin: HerderCoordinates;
}

function toLonLat(frame: LocalFrame, x: number, y: number): [number, number] {
  return [frame.origin.longitude + x / frame.kmPerLongitude, frame.origin.latitude + y / KM_PER_DEGREE];
}

/** Separable box blur (one pass each way) over a square grid. */
function blurGrid(grid: Float64Array, size: number): void {
  const scratch = new Float64Array(grid.length);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      for (let dx = -1; dx <= 1; dx += 1) sum += grid[y * size + Math.min(size - 1, Math.max(0, x + dx))] ?? 0;
      scratch[y * size + x] = sum / 3;
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy += 1) sum += scratch[Math.min(size - 1, Math.max(0, y + dy)) * size + x] ?? 0;
      grid[y * size + x] = sum / 3;
    }
  }
}

/** Density level enclosing `mass` of the total (highest-density region). */
function densityThreshold(sorted: Float64Array, total: number, mass: number): { level: number; cells: number } {
  let accumulated = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    accumulated += sorted[index] ?? 0;
    if (accumulated >= total * mass) return { level: sorted[index] ?? 0, cells: index + 1 };
  }
  return { level: 0, cells: sorted.length };
}

/** Marching squares iso-line at `level` over cell-centred grid values. */
function isoSegments(
  grid: Float64Array,
  size: number,
  level: number,
  cellToLonLat: (x: number, y: number) => [number, number],
): [[number, number], [number, number]][] {
  const segments: [[number, number], [number, number]][] = [];
  const value = (x: number, y: number) => grid[y * size + x] ?? 0;
  const crossing = (x0: number, y0: number, x1: number, y1: number): [number, number] => {
    const a = value(x0, y0);
    const b = value(x1, y1);
    const t = a === b ? 0.5 : (level - a) / (b - a);
    return cellToLonLat(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
  };
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const tl = value(x, y) >= level ? 8 : 0;
      const tr = value(x + 1, y) >= level ? 4 : 0;
      const br = value(x + 1, y + 1) >= level ? 2 : 0;
      const bl = value(x, y + 1) >= level ? 1 : 0;
      const code = tl | tr | br | bl;
      if (code === 0 || code === 15) continue;
      const top = () => crossing(x, y, x + 1, y);
      const right = () => crossing(x + 1, y, x + 1, y + 1);
      const bottom = () => crossing(x, y + 1, x + 1, y + 1);
      const left = () => crossing(x, y, x, y + 1);
      switch (code) {
        case 1: case 14: segments.push([left(), bottom()]); break;
        case 2: case 13: segments.push([bottom(), right()]); break;
        case 3: case 12: segments.push([left(), right()]); break;
        case 4: case 11: segments.push([top(), right()]); break;
        case 6: case 9: segments.push([top(), bottom()]); break;
        case 7: case 8: segments.push([left(), top()]); break;
        case 5: segments.push([left(), top()], [bottom(), right()]); break;
        case 10: segments.push([top(), right()], [left(), bottom()]); break;
      }
    }
  }
  return segments;
}

export function simulateLivestockProbability(
  input: LivestockProbabilityInput,
): LivestockProbabilityResult | null {
  const { origin, hours } = input;
  if (hours.length === 0) return null;
  const particleCount = input.particleCount ?? 1_500;
  const maxKm = Math.min(100, Math.max(1, Number.isFinite(input.maxSearchKm) ? input.maxSearchKm : 15));
  const profile = SPECIES_PROFILES[input.species] ?? DEFAULT_PROFILE;
  const random = mulberry32(hashSeed(input));
  const frame: LocalFrame = {
    origin,
    kmPerLongitude: KM_PER_DEGREE * Math.max(0.2, Math.cos(origin.latitude * DEG)),
  };
  const observed = input.observedDirectionDegrees !== null && Number.isFinite(input.observedDirectionDegrees)
    ? input.observedDirectionDegrees * DEG
    : null;

  const xs = new Float64Array(particleCount);
  const ys = new Float64Array(particleCount);
  const headings = new Float64Array(particleCount);
  for (let index = 0; index < particleCount; index += 1) {
    headings[index] = observed !== null
      ? observed + gaussian(random) * 25 * DEG
      : random() * 2 * Math.PI;
  }

  const meanPath: [number, number][] = [[origin.longitude, origin.latitude]];
  let stormHours = 0;
  hours.forEach((hour, hourIndex) => {
    const storm = stormStrength(hour);
    if (storm >= 0.5) stormHours += 1;
    // Wind direction is where it comes FROM; animals drift downwind.
    const downwind = (hour.windDirectionDegrees + 180) * DEG;
    const solar = solarHour(hour.time, origin.longitude);
    const night = solar < 6 || solar >= 21;
    const restChance = storm > 0.3 ? 0.05 : night ? 0.75 : 0.35;
    // The herder's sighting matters most in the first hours.
    const observedPull = observed !== null ? 0.45 * Math.exp(-hourIndex / 4) : 0;
    let sumX = 0;
    let sumY = 0;

    for (let index = 0; index < particleCount; index += 1) {
      let heading = (headings[index] ?? 0) + gaussian(random) * (45 - 25 * storm) * DEG;
      if (storm > 0) heading = blendAngle(heading, downwind + gaussian(random) * 22 * DEG, 0.85 * storm);
      if (observed !== null) heading = blendAngle(heading, observed, observedPull);
      headings[index] = heading;

      if (random() >= restChance) {
        const speed = profile.calmKmh * (1 - storm) + profile.stormKmh * storm;
        const distance = speed * (0.4 + random() * 1.2);
        let x = (xs[index] ?? 0) + Math.sin(heading) * distance;
        let y = (ys[index] ?? 0) + Math.cos(heading) * distance;
        const radius = Math.hypot(x, y);
        if (radius > maxKm) {
          x *= maxKm / radius;
          y *= maxKm / radius;
        }
        xs[index] = x;
        ys[index] = y;
      }
      sumX += xs[index] ?? 0;
      sumY += ys[index] ?? 0;
    }
    meanPath.push(toLonLat(frame, sumX / particleCount, sumY / particleCount));
  });

  // Density grid over the particle extent (square cells, padded).
  let extent = 0.5;
  for (let index = 0; index < particleCount; index += 1) {
    extent = Math.max(extent, Math.abs(xs[index] ?? 0), Math.abs(ys[index] ?? 0));
  }
  extent *= 1.15;
  const cellKm = (2 * extent) / GRID_SIZE;
  const density = new Float64Array(GRID_SIZE * GRID_SIZE);
  for (let index = 0; index < particleCount; index += 1) {
    const cx = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(((xs[index] ?? 0) + extent) / cellKm)));
    const cy = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor((extent - (ys[index] ?? 0)) / cellKm)));
    density[cy * GRID_SIZE + cx] = (density[cy * GRID_SIZE + cx] ?? 0) + 1;
  }
  blurGrid(density, GRID_SIZE);
  blurGrid(density, GRID_SIZE);

  const cellToKm = (gx: number, gy: number): [number, number] => [
    -extent + (gx + 0.5) * cellKm,
    extent - (gy + 0.5) * cellKm,
  ];
  const cellToLonLat = (gx: number, gy: number): [number, number] => {
    const [x, y] = cellToKm(gx, gy);
    return toLonLat(frame, x, y);
  };

  let peakIndex = 0;
  for (let index = 1; index < density.length; index += 1) {
    if ((density[index] ?? 0) > (density[peakIndex] ?? 0)) peakIndex = index;
  }
  const [peakX, peakY] = cellToKm(peakIndex % GRID_SIZE, Math.floor(peakIndex / GRID_SIZE));
  const [peakLongitude, peakLatitude] = toLonLat(frame, peakX, peakY);

  const sorted = Float64Array.from(density).sort().reverse();
  const total = sorted.reduce((sum, value) => sum + value, 0);
  const contours = PROBABILITY_MASSES.map((mass) => {
    const { level, cells } = densityThreshold(sorted, total, mass);
    return Object.freeze({
      mass,
      segments: Object.freeze(isoSegments(density, GRID_SIZE, level, cellToLonLat)),
      areaKm2: Math.round(cells * cellKm * cellKm * 10) / 10,
    });
  });

  const distances = Array.from(xs, (x, index) => Math.hypot(x, ys[index] ?? 0)).sort((a, b) => a - b);
  const points = Array.from(xs, (x, index) => toLonLat(frame, x, ys[index] ?? 0) as readonly [number, number]);

  return Object.freeze({
    points: Object.freeze(points),
    peak: Object.freeze({
      latitude: peakLatitude,
      longitude: peakLongitude,
      distanceKm: Math.round(Math.hypot(peakX, peakY) * 10) / 10,
      bearingDegrees: Math.round(((Math.atan2(peakX, peakY) / DEG) + 360) % 360),
    }),
    contours: Object.freeze(contours),
    meanPath: Object.freeze(meanPath),
    medianDistanceKm: Math.round((distances[Math.floor(distances.length / 2)] ?? 0) * 10) / 10,
    hoursSimulated: hours.length,
    stormHours,
  });
}

const COMPASS_MN = ["хойд", "зүүн хойд", "зүүн", "зүүн өмнөд", "өмнөд", "баруун өмнөд", "баруун", "баруун хойд"] as const;

/** 0–360° → Mongolian 8-point compass label. */
export function compassLabelMn(bearingDegrees: number): string {
  const index = Math.round((((bearingDegrees % 360) + 360) % 360) / 45) % 8;
  return COMPASS_MN[index] ?? "хойд";
}
