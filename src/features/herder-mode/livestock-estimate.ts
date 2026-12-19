/**
 * Deterministic estimate of where missing livestock may be.
 *
 * No randomness: the same sighting, weather and settings always give the
 * same map. The model walks a small, fixed ensemble of herds hour by hour:
 *
 * 1. One walk. Each hour, wind stronger than the species' start speed moves
 *    the herd downwind at driftKmhPerMps · (wind − start), capped at
 *    maxDriftKmh and raised by SNOW_DRIFT_BOOST while snow falls. Camels stop
 *    in winds at or above stormHaltWindMps. In calmer hours a homing species
 *    walks back toward its camp at homingKmh. A heading the herder saw adds
 *    observedWalkKmh along that bearing, fading over OBSERVED_HEADING_HOURS.
 * 2. The ensemble. The same walk is repeated with the heading turned by fixed
 *    multiples of σθ (species spread combined with model wind error) and the
 *    distance scaled by fixed multiples of the species' distance spread.
 *    Heading error grows with distance, so the herds fan out: the zone is
 *    narrow at the sighting and widens downwind.
 * 3. Grazing. Around every hourly position the herd may have grazed σ_g(t)
 *    away, σ_g² = σ₀² + grazeSpread · t. A zone is the convex hull of those
 *    circles (radius k · σ_g with the 2-D Gaussian factor k) over all walks
 *    in the zone; zones are nested by construction. In calm weather the
 *    zones reduce to the Gaussian circles around the sighting.
 * 4. The search distance chosen by the herder caps every point.
 *
 * It is an estimate for planning a search, not a location. Terrain, water,
 * fences and other herds are not modelled; parameters live in
 * `livestock-species.ts` and are not field-validated.
 */

import {
  HOME_MAX_KM,
  OBSERVED_HEADING_HOURS,
  SIGHTING_SIGMA_KM,
  SNOW_DRIFT_BOOST,
  SNOW_HOUR_CM,
  WIND_DIRECTION_SIGMA_DEGREES,
  ZONE_PROBABILITIES,
  speciesByLabel,
} from "./livestock-species.ts";
import type { LivestockSpecies } from "./livestock-species.ts";

export interface LivestockWeatherHour {
  readonly time: string;
  readonly windSpeedMps: number;
  /** Where the wind blows FROM, degrees (meteorological). */
  readonly windDirectionDegrees: number;
  readonly windGustMps: number;
  readonly snowfallCm: number;
}

export interface LivestockEstimateInput {
  readonly origin: { readonly latitude: number; readonly longitude: number };
  /** Hourly weather from the last sighting up to now, oldest first. */
  readonly hours: readonly LivestockWeatherHour[];
  readonly speciesLabel: string;
  readonly radiusKm: number;
  /** Heading the herder saw the animals take (0 = north), if any. */
  readonly observedBearingDegrees: number | null;
  /** The herd's camp, for species that walk home; ignored when far away. */
  readonly home?: { readonly latitude: number; readonly longitude: number } | null;
}

export type LonLat = readonly [number, number];

export interface EstimateRing {
  /** Rank of the zone (0.5 innermost); also selects its colour. */
  readonly probability: number;
  /** Half the zone's length along the main direction, km. */
  readonly semiAlongKm: number;
  /** Half the zone's widest width across it, km. */
  readonly semiCrossKm: number;
  /** Closed ring of [lon, lat], clipped to the search radius. */
  readonly polygon: readonly LonLat[];
  readonly areaKm2: number;
}

export interface LivestockEstimate {
  readonly origin: { readonly latitude: number; readonly longitude: number };
  readonly centre: {
    readonly latitude: number;
    readonly longitude: number;
    readonly distanceKm: number;
    readonly bearingDegrees: number;
  };
  /** Bearing of the zone's main direction (net movement; north when none). */
  readonly axisBearingDegrees: number;
  readonly rings: readonly EstimateRing[];
  readonly limit: { readonly radiusKm: number; readonly polygon: readonly LonLat[] };
  /** Estimated position at each hour of the central walk, from the sighting. */
  readonly path: readonly LonLat[];
  readonly hours: number;
  /** Hours in which the wind was strong enough to move the herd. */
  readonly driftHours: number;
  readonly windDriftKm: number;
  readonly observedWalkKm: number;
  /** Distance walked back toward camp (central walk), km. */
  readonly homingKm: number;
  /** The camp that pulled the herd, when the species homes and it was near. */
  readonly home: { readonly latitude: number; readonly longitude: number } | null;
  /** Hours the animals waited a storm out instead of drifting. */
  readonly stormHaltHours: number;
  readonly strongestWindMps: number;
  readonly snowfallCm: number;
  /** Speed-weighted mean wind; null when the wind kept changing direction. */
  readonly prevailingWind: { readonly fromDegrees: number; readonly meanSpeedMps: number } | null;
  /** The search distance capped the centre or clipped a zone. */
  readonly limitedByRadius: boolean;
}

const KM_PER_DEGREE = 111.32;
const DEG = Math.PI / 180;
/** Directions of the support function that outlines each zone. */
const OUTLINE_DIRECTIONS = 96;
const LIMIT_VERTICES = 72;
/** Hull edges longer than this share of the radius are split before clipping. */
const CLIP_STEP = 0.05;
/** At most this many positions per walk feed the hull. */
const MAX_SAMPLES_PER_WALK = 16;
/** Ensemble offsets in units of each zone's z-score: −1, −½, 0, ½, 1. */
const HEADING_STEPS = [-1, -0.5, 0, 0.5, 1] as const;
const DISTANCE_STEPS = [-1, 0, 1] as const;
/** Smallest distance factor, so no walk runs backwards. */
const MIN_DISTANCE_FACTOR = 0.15;

type Point = readonly [number, number];

function round(value: number, digits = 1): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function bearingOf(x: number, y: number): number {
  return ((Math.atan2(x, y) / DEG) + 360) % 360;
}

/** 2-D Gaussian: the ellipse holding probability p is σ · √(−2 ln(1 − p)). */
export function ringScale(probability: number): number {
  return Math.sqrt(-2 * Math.log(1 - probability));
}

/** One-dimensional two-sided z for probability p (0.5 → 0.674, 0.95 → 1.96). */
function zScore(probability: number): number {
  // Abramowitz & Stegun 26.2.23, error below 5e-4.
  const q = (1 + probability) / 2;
  const t = Math.sqrt(-2 * Math.log(1 - q));
  return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
}

/** Shoelace area of a closed polygon in km². */
function polygonAreaKm2(points: readonly Point[]): number {
  let sum = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x1, y1] = points[index]!;
    const [x2, y2] = points[index + 1]!;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

interface Walk {
  /** Position after each hour (index 0 = the sighting). */
  readonly positions: readonly Point[];
  readonly driftKm: number;
  readonly observedKm: number;
  readonly homingKm: number;
  readonly driftHours: number;
  readonly haltHours: number;
}

function walk(
  species: LivestockSpecies,
  hours: readonly LivestockWeatherHour[],
  observed: number | null,
  home: Point | null,
  turn: number,
  scale: number,
): Walk {
  let x = 0;
  let y = 0;
  let driftKm = 0;
  let observedKm = 0;
  let homingKm = 0;
  let driftHours = 0;
  let haltHours = 0;
  const positions: Point[] = [[0, 0]];
  hours.forEach((hour, index) => {
    const wind = Math.max(0, hour.windSpeedMps);
    const halted = species.stormHaltWindMps !== null && wind >= species.stormHaltWindMps;
    if (halted) haltHours += 1;
    const snowBoost = hour.snowfallCm >= SNOW_HOUR_CM ? 1 + SNOW_DRIFT_BOOST : 1;
    const drift = halted ? 0 : Math.min(
      species.maxDriftKmh,
      species.driftKmhPerMps * Math.max(0, wind - species.driftStartWindMps) * snowBoost,
    ) * scale;
    if (drift > 0) {
      // Wind direction is where the wind comes from; the herd drifts the other way.
      const downwind = (hour.windDirectionDegrees + 180) * DEG + turn;
      driftHours += 1;
      driftKm += drift;
      x += Math.sin(downwind) * drift;
      y += Math.cos(downwind) * drift;
    } else if (home && !halted && species.homingKmh > 0) {
      const dx = home[0] - x;
      const dy = home[1] - y;
      const distance = Math.hypot(dx, dy);
      const step = Math.min(distance, species.homingKmh * scale);
      if (step > 0) {
        homingKm += step;
        x += (dx / distance) * step;
        y += (dy / distance) * step;
      }
    }
    if (observed !== null) {
      // Integral of the fading heading over this hour.
      const fade = Math.exp(-index / OBSERVED_HEADING_HOURS) - Math.exp(-(index + 1) / OBSERVED_HEADING_HOURS);
      const step = species.observedWalkKmh * OBSERVED_HEADING_HOURS * fade * scale;
      observedKm += step;
      x += Math.sin(observed + turn) * step;
      y += Math.cos(observed + turn) * step;
    }
    positions.push([x, y]);
  });
  return { positions, driftKm, observedKm, homingKm, driftHours, haltHours };
}

export function estimateLivestockArea(input: LivestockEstimateInput): LivestockEstimate | null {
  const { origin, hours } = input;
  if (hours.length === 0 || !Number.isFinite(origin.latitude) || !Number.isFinite(origin.longitude)) return null;
  const species = speciesByLabel(input.speciesLabel);
  const radiusKm = Number.isFinite(input.radiusKm) && input.radiusKm > 0 ? input.radiusKm : species.defaultRadiusKm;
  const kmPerLongitude = KM_PER_DEGREE * Math.max(0.2, Math.cos(origin.latitude * DEG));
  const toLonLat = ([x, y]: Point): LonLat => [origin.longitude + x / kmPerLongitude, origin.latitude + y / KM_PER_DEGREE];
  let clipped = false;
  const clamp = ([x, y]: Point): Point => {
    const distance = Math.hypot(x, y);
    if (distance <= radiusKm) return [x, y];
    clipped = true;
    return [x * radiusKm / distance, y * radiusKm / distance];
  };

  const observed = input.observedBearingDegrees !== null && Number.isFinite(input.observedBearingDegrees)
    ? input.observedBearingDegrees * DEG
    : null;
  let home: Point | null = null;
  if (input.home && species.homingKmh > 0 && Number.isFinite(input.home.latitude) && Number.isFinite(input.home.longitude)) {
    const candidate: Point = [
      (input.home.longitude - origin.longitude) * kmPerLongitude,
      (input.home.latitude - origin.latitude) * KM_PER_DEGREE,
    ];
    if (Math.hypot(...candidate) <= HOME_MAX_KM) home = candidate;
  }

  const headingSigma = Math.hypot(species.headingSpreadDegrees, WIND_DIRECTION_SIGMA_DEGREES) * DEG;
  const elapsed = hours.length;
  const sampleEvery = Math.max(1, Math.ceil(elapsed / MAX_SAMPLES_PER_WALK));
  const grazeSigma = (hour: number) => Math.sqrt(SIGHTING_SIGMA_KM ** 2 + species.grazeSpreadKm2PerHour * hour);
  const dirX = new Float64Array(OUTLINE_DIRECTIONS);
  const dirY = new Float64Array(OUTLINE_DIRECTIONS);
  for (let index = 0; index < OUTLINE_DIRECTIONS; index += 1) {
    const angle = (index / OUTLINE_DIRECTIONS) * 2 * Math.PI;
    dirX[index] = Math.sin(angle);
    dirY[index] = Math.cos(angle);
  }

  const central = walk(species, hours, observed, home, 0, 1);
  // Walks are shared between zones; the key is the (turn, scale) pair.
  const walks = new Map<string, Walk>([["0|1", central]]);
  const walkFor = (turn: number, scale: number) => {
    const key = `${turn.toFixed(6)}|${scale.toFixed(6)}`;
    let result = walks.get(key);
    if (!result) {
      result = walk(species, hours, observed, home, turn, scale);
      walks.set(key, result);
    }
    return result;
  };

  // Outline of the convex hull of all discs: for every direction u, the disc
  // edge farthest along u (support function). No sorting, ~25k multiply-adds
  // per zone. Each zone starts from the one inside it, so zones nest.
  const reach = new Float64Array(OUTLINE_DIRECTIONS).fill(-Infinity);
  const supportX = new Float64Array(OUTLINE_DIRECTIONS);
  const supportY = new Float64Array(OUTLINE_DIRECTIONS);
  const zones = ZONE_PROBABILITIES.map((probability) => {
    const z = zScore(probability);
    const k = ringScale(probability);
    for (const headingStep of HEADING_STEPS) {
      for (const distanceStep of DISTANCE_STEPS) {
        const scale = Math.max(MIN_DISTANCE_FACTOR, 1 + distanceStep * z * species.distanceSpread);
        const { positions } = walkFor(headingStep * z * headingSigma, scale);
        for (let hour = 0; hour < positions.length; hour += 1) {
          if (hour % sampleEvery !== 0 && hour !== positions.length - 1) continue;
          const [px, py] = positions[hour]!;
          const r = k * grazeSigma(hour);
          for (let index = 0; index < OUTLINE_DIRECTIONS; index += 1) {
            const ux = dirX[index]!;
            const uy = dirY[index]!;
            const value = px * ux + py * uy + r;
            if (value > reach[index]!) {
              reach[index] = value;
              supportX[index] = px + ux * r;
              supportY[index] = py + uy * r;
            }
          }
        }
      }
    }
    const hull: Point[] = Array.from({ length: OUTLINE_DIRECTIONS + 1 }, (_, index) => {
      const at = index % OUTLINE_DIRECTIONS;
      return [supportX[at]!, supportY[at]!];
    });
    const step = Math.max(0.05, radiusKm * CLIP_STEP);
    const dense: Point[] = [];
    for (let index = 0; index < hull.length - 1; index += 1) {
      const [x1, y1] = hull[index]!;
      const [x2, y2] = hull[index + 1]!;
      const pieces = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / step));
      for (let piece = 0; piece < pieces; piece += 1) {
        const t = piece / pieces;
        dense.push(clamp([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]));
      }
    }
    dense.push(dense[0]!);
    return { probability, km: dense };
  });

  const [endX, endY] = central.positions[central.positions.length - 1]!;
  const netDistance = Math.hypot(endX, endY);
  const axis = netDistance > 0.05 ? Math.atan2(endX, endY) : 0;
  const along = [Math.sin(axis), Math.cos(axis)] as const;
  const across = [Math.cos(axis), -Math.sin(axis)] as const;

  const rings = zones.map(({ probability, km }) => {
    let minAlong = Infinity;
    let maxAlong = -Infinity;
    let minAcross = Infinity;
    let maxAcross = -Infinity;
    for (const [x, y] of km) {
      const a = x * along[0] + y * along[1];
      const c = x * across[0] + y * across[1];
      minAlong = Math.min(minAlong, a); maxAlong = Math.max(maxAlong, a);
      minAcross = Math.min(minAcross, c); maxAcross = Math.max(maxAcross, c);
    }
    return Object.freeze({
      probability,
      semiAlongKm: round((maxAlong - minAlong) / 2, 2),
      semiCrossKm: round((maxAcross - minAcross) / 2, 2),
      polygon: Object.freeze(km.map(toLonLat)),
      areaKm2: round(polygonAreaKm2(km)),
    });
  });

  const path = central.positions.map((position) => toLonLat(clamp(position)));
  const centreKm = clamp([endX, endY]);

  const limitPolygon: LonLat[] = [];
  for (let vertex = 0; vertex <= LIMIT_VERTICES; vertex += 1) {
    const angle = (vertex / LIMIT_VERTICES) * 2 * Math.PI;
    limitPolygon.push(toLonLat([Math.sin(angle) * radiusKm, Math.cos(angle) * radiusKm]));
  }

  let windX = 0;
  let windY = 0;
  let windSpeedSum = 0;
  let strongestWindMps = 0;
  let snowfallCm = 0;
  for (const hour of hours) {
    const wind = Math.max(0, hour.windSpeedMps);
    strongestWindMps = Math.max(strongestWindMps, wind, hour.windGustMps);
    snowfallCm += Math.max(0, hour.snowfallCm);
    const downwind = (hour.windDirectionDegrees + 180) * DEG;
    windX += Math.sin(downwind) * wind;
    windY += Math.cos(downwind) * wind;
    windSpeedSum += wind;
  }
  const windResultant = Math.hypot(windX, windY);
  // Below ~1/3 the winds mostly cancelled out: no single prevailing direction.
  const prevailingWind = windSpeedSum > 0 && windResultant / windSpeedSum >= 0.35
    ? { fromDegrees: Math.round((bearingOf(windX, windY) + 180) % 360), meanSpeedMps: round(windSpeedSum / elapsed) }
    : null;

  const [centreLongitude, centreLatitude] = toLonLat(centreKm);
  return Object.freeze({
    origin: Object.freeze({ latitude: origin.latitude, longitude: origin.longitude }),
    centre: Object.freeze({
      latitude: centreLatitude,
      longitude: centreLongitude,
      distanceKm: round(Math.hypot(...centreKm)),
      bearingDegrees: Math.round(bearingOf(...centreKm)),
    }),
    axisBearingDegrees: Math.round(bearingOf(along[0], along[1])),
    rings: Object.freeze(rings),
    limit: Object.freeze({ radiusKm, polygon: Object.freeze(limitPolygon) }),
    path: Object.freeze(path),
    hours: elapsed,
    driftHours: central.driftHours,
    windDriftKm: round(central.driftKm),
    observedWalkKm: round(central.observedKm),
    homingKm: round(central.homingKm),
    home: home && input.home ? Object.freeze({ latitude: input.home.latitude, longitude: input.home.longitude }) : null,
    stormHaltHours: central.haltHours,
    strongestWindMps: round(strongestWindMps),
    snowfallCm: round(snowfallCm),
    prevailingWind: prevailingWind ? Object.freeze(prevailingWind) : null,
    limitedByRadius: clipped,
  });
}
