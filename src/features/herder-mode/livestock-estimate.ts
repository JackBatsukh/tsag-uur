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
 * 3. Grazing. In calm hours the herd grazes away along one direction: the
 *    heading the herder saw, else downwind of the wind since the sighting
 *    and over the past week, else toward its camp. It covers the 50% reach
 *    k₀·σ_g(t) of the old circle, σ_g² = σ₀² + grazeSpread · t, so the zone
 *    is a fan whose width comes from the heading spread (for wind, the
 *    winds' own circular spread). A zone is the convex hull of small
 *    circles (radius k · σ₀) around every hourly position of every walk;
 *    zones nest by construction. Only with no direction at all does the
 *    zone fall back to the Gaussian circles k · σ_g around the sighting.
 * 4. The search distance chosen by the herder caps every point.
 *
 * 5. Terrain, when an elevation grid is given: a drifting herd turns along
 *    slopes steeper than TERRAIN_TURN_SLOPE instead of climbing (so it
 *    follows valleys), climbing slows it, and behind a ridge (ground upwind
 *    LEE_RISE_M higher) it shelters and barely drifts. In calm hours horses
 *    drift downhill and goats uphill. Rivers and lakes stop drift and slope
 *    walks in the ice-free months; frozen ones are crossed.
 *
 * It is an estimate for planning a search, not a location. Small streams,
 * fences and other herds are not modelled; parameters live in
 * `livestock-species.ts` and are not field-validated.
 */

import {
  HOME_MAX_KM,
  LEE_DISTANCE_KM,
  CALM_DIRECTION_MAX_SIGMA_DEGREES,
  FOREST_DRIFT_FACTOR,
  LEE_DRIFT_FACTOR,
  LEE_RISE_M,
  OBSERVED_HEADING_HOURS,
  SIGHTING_SIGMA_KM,
  SNOW_DRIFT_BOOST,
  SLOPE_BIAS_MIN,
  SLOPE_STEP_KM,
  SNOW_HOUR_CM,
  TERRAIN_SLOW_SLOPE,
  TERRAIN_TURN_SLOPE,
  WINTER_GRAZE_DISTANCE_RATIO,
  WATER_STOP_SHARE,
  WIND_DIRECTION_SIGMA_DEGREES,
  ZONE_PROBABILITIES,
  speciesByLabel,
} from "./livestock-species.ts";
import type { LivestockSpecies } from "./livestock-species.ts";
import { grazingSeason, naturalZoneAt } from "./natural-zones.ts";
import type { GrazingSeason, NaturalZone, NaturalZoneMap } from "./natural-zones.ts";
import { firstWaterCrossing, isIceFreeSeason, localWater, terrainSampler } from "./terrain.ts";
import type { LocalWater, TerrainGrid, WaterFeatures } from "./terrain.ts";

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
  /** Elevation grid around the sighting; without it terrain is ignored. */
  readonly terrain?: TerrainGrid | null;
  /** Major rivers and lakes; without them water is ignored. */
  readonly water?: WaterFeatures | null;
  /** Natural-zone grid; without it the forest rule is skipped. */
  readonly zones?: NaturalZoneMap | null;
  /** Wind of the past week (before the sighting too), for the grazing direction. */
  readonly windWeek?: readonly { readonly time: string; readonly windSpeedMps: number; readonly windDirectionDegrees: number }[];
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
  /** How terrain and water entered the estimate (central walk counts). */
  readonly terrain: {
    /** An elevation grid covered the sighting. */
    readonly used: boolean;
    /** Hours the herd turned along a slope instead of climbing. */
    readonly turnHours: number;
    /** Hours it sheltered behind a ridge. */
    readonly shelterHours: number;
    /** "open": rivers and lakes stop the herd; "frozen": they are crossed; null: no water data. */
    readonly water: "open" | "frozen" | null;
    /** Hours a river or lake stopped it. */
    readonly waterStopHours: number;
    /** Rivers and lakes within the search distance. */
    readonly waterNames: readonly string[];
  };
  /** Which way the fan points in calm hours, and why. */
  readonly direction: {
    /** Bearing the herd grazes toward (0 = north); null: no direction, round zone. */
    readonly bearingDegrees: number | null;
    readonly source: "observed" | "wind" | "home" | null;
    /** σ of the heading used for the fan's width, degrees. */
    readonly spreadDegrees: number;
  };
  /** Natural zone and grazing season used for the estimate. */
  readonly setting: {
    /** Zone at the last sighting; null without zone data or outside it. */
    readonly zone: NaturalZone | null;
    /** From the sighting time; winter–spring narrows the grazing spread. */
    readonly season: GrazingSeason;
    /** Hours the herd drifted slower inside forest (central walk). */
    readonly forestHours: number;
  };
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
  readonly turnHours: number;
  readonly shelterHours: number;
  readonly waterStopHours: number;
  readonly forestHours: number;
}

interface Graze {
  /** Bearing of calm-hour grazing, radians. */
  readonly bearing: number;
  /** Distance grazed in hour `index` (km). */
  readonly stepKm: (index: number) => number;
}

interface Ground {
  readonly elevation: ((x: number, y: number) => number | null) | null;
  /** Rivers and lakes that stop the herd now (ice-free), or null. */
  readonly water: LocalWater | null;
  /** True where the natural zone is taiga or mountain forest, or null. */
  readonly forest: ((x: number, y: number) => boolean) | null;
}

/** Slope (m per km) at a point, or null where the grid has no data. */
function slopeAt(elevation: (x: number, y: number) => number | null, x: number, y: number): [number, number] | null {
  const east = elevation(x + SLOPE_STEP_KM, y);
  const west = elevation(x - SLOPE_STEP_KM, y);
  const north = elevation(x, y + SLOPE_STEP_KM);
  const south = elevation(x, y - SLOPE_STEP_KM);
  if (east === null || west === null || north === null || south === null) return null;
  return [(east - west) / (2 * SLOPE_STEP_KM), (north - south) / (2 * SLOPE_STEP_KM)];
}

function walk(
  species: LivestockSpecies,
  hours: readonly LivestockWeatherHour[],
  observed: number | null,
  home: Point | null,
  turn: number,
  scale: number,
  ground: Ground,
  graze: Graze | null,
): Walk {
  let x = 0;
  let y = 0;
  let driftKm = 0;
  let observedKm = 0;
  let homingKm = 0;
  let driftHours = 0;
  let haltHours = 0;
  let turnHours = 0;
  let shelterHours = 0;
  let waterStopHours = 0;
  let forestHours = 0;
  const positions: Point[] = [[0, 0]];
  /** Moves by (dx, dy) unless a river or lake is in the way; then stops short of it. */
  const move = (dx: number, dy: number) => {
    if (ground.water) {
      const crossing = firstWaterCrossing(ground.water, x, y, x + dx, y + dy);
      if (crossing !== null) {
        waterStopHours += 1;
        x += dx * crossing * WATER_STOP_SHARE;
        y += dy * crossing * WATER_STOP_SHARE;
        return;
      }
    }
    x += dx;
    y += dy;
  };
  hours.forEach((hour, index) => {
    const wind = Math.max(0, hour.windSpeedMps);
    const halted = species.stormHaltWindMps !== null && wind >= species.stormHaltWindMps;
    if (halted) haltHours += 1;
    const snowBoost = hour.snowfallCm >= SNOW_HOUR_CM ? 1 + SNOW_DRIFT_BOOST : 1;
    let drift = halted ? 0 : Math.min(
      species.maxDriftKmh,
      species.driftKmhPerMps * Math.max(0, wind - species.driftStartWindMps) * snowBoost,
    ) * scale;
    if (drift > 0) {
      // Wind direction is where the wind comes from; the herd drifts the other way.
      const downwind = (hour.windDirectionDegrees + 180) * DEG + turn;
      let dx = Math.sin(downwind);
      let dy = Math.cos(downwind);
      if (ground.forest?.(x, y)) {
        forestHours += 1;
        drift *= FOREST_DRIFT_FACTOR;
      }
      if (ground.elevation) {
        const here = ground.elevation(x, y);
        const upwind = ground.elevation(x - dx * LEE_DISTANCE_KM, y - dy * LEE_DISTANCE_KM);
        if (here !== null && upwind !== null && upwind - here >= LEE_RISE_M) {
          shelterHours += 1;
          drift *= LEE_DRIFT_FACTOR;
        }
        const slope = slopeAt(ground.elevation, x, y);
        const climb = slope ? slope[0] * dx + slope[1] * dy : 0;
        if (slope && climb > 0) {
          drift /= 1 + climb / TERRAIN_SLOW_SLOPE;
          // Remove a share of the uphill component: at TERRAIN_TURN_SLOPE and
          // steeper the herd walks along the slope, not up it.
          const share = Math.min(1, climb / TERRAIN_TURN_SLOPE);
          const squared = slope[0] ** 2 + slope[1] ** 2;
          const ax = dx - share * (climb / squared) * slope[0];
          const ay = dy - share * (climb / squared) * slope[1];
          const length = Math.hypot(ax, ay);
          if (share >= 0.5) turnHours += 1;
          if (length > 1e-6) { dx = ax / length; dy = ay / length; } else drift = 0;
        }
      }
      if (drift > 0) {
        driftHours += 1;
        driftKm += drift;
        move(dx * drift, dy * drift);
      }
    } else if (!halted && ground.elevation && species.slopeBiasKmh !== 0 && !(home && species.homingKmh > 0)) {
      const slope = slopeAt(ground.elevation, x, y);
      const steepness = slope ? Math.hypot(slope[0], slope[1]) : 0;
      if (slope && steepness >= SLOPE_BIAS_MIN) {
        // Positive bias walks downhill (against the gradient).
        const step = species.slopeBiasKmh * scale / steepness;
        move(-slope[0] * step, -slope[1] * step);
      }
    }
    if (drift <= 0 && !halted && graze && !(home && species.homingKmh > 0)) {
      const step = graze.stepKm(index) * scale;
      move(Math.sin(graze.bearing + turn) * step, Math.cos(graze.bearing + turn) * step);
    }
    if (drift <= 0 && home && !halted && species.homingKmh > 0) {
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
  return { positions, driftKm, observedKm, homingKm, driftHours, haltHours, turnHours, shelterHours, waterStopHours, forestHours };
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

  // Calm-hour grazing direction: what the herder saw, else the wind of the
  // past week (speed-weighted, downwind), else the camp.
  let windX = 0;
  let windY = 0;
  let windSum = 0;
  const firstHour = Date.parse(hours[0]!.time);
  const windSamples = [
    ...(input.windWeek ?? []).filter((hour) => Date.parse(hour.time) < firstHour),
    ...hours,
  ];
  for (const hour of windSamples) {
    const speed = Math.max(0, hour.windSpeedMps);
    if (!Number.isFinite(speed) || !Number.isFinite(hour.windDirectionDegrees)) continue;
    const downwind = (hour.windDirectionDegrees + 180) * DEG;
    windX += Math.sin(downwind) * speed;
    windY += Math.cos(downwind) * speed;
    windSum += speed;
  }
  const windSteadiness = windSum > 0 ? Math.hypot(windX, windY) / windSum : 0;
  let direction: { bearing: number; source: "observed" | "wind" | "home"; sigma: number } | null = null;
  const speciesSigma = Math.hypot(species.headingSpreadDegrees, WIND_DIRECTION_SIGMA_DEGREES) * DEG;
  if (observed !== null) {
    direction = { bearing: observed, source: "observed", sigma: speciesSigma };
  } else if (windSteadiness > 1e-6) {
    // Circular standard deviation √(−2 ln R) of the winds, capped.
    const windSigma = Math.min(CALM_DIRECTION_MAX_SIGMA_DEGREES * DEG, Math.sqrt(-2 * Math.log(Math.min(1, windSteadiness))));
    direction = { bearing: Math.atan2(windX, windY), source: "wind", sigma: Math.hypot(species.headingSpreadDegrees * DEG, windSigma) };
  } else if (home) {
    direction = { bearing: Math.atan2(home[0], home[1]), source: "home", sigma: speciesSigma };
  }
  const headingSigma = direction?.sigma ?? speciesSigma;
  const elapsed = hours.length;
  const sampleEvery = Math.max(1, Math.ceil(elapsed / MAX_SAMPLES_PER_WALK));
  const season = grazingSeason(hours[0]!.time);
  const grazeSpread = species.grazeSpreadKm2PerHour * (season === "winter-spring" ? WINTER_GRAZE_DISTANCE_RATIO ** 2 : 1);
  const grazeSigma = (hour: number) => Math.sqrt(SIGHTING_SIGMA_KM ** 2 + grazeSpread * hour);
  // With a direction the herd walks the 50% reach k₀·√(grazeSpread·t) along it
  // and only the sighting's own uncertainty stays round.
  const reach0 = ringScale(ZONE_PROBABILITIES[0]) * Math.sqrt(grazeSpread);
  const graze: Graze | null = direction && direction.source !== "home"
    ? { bearing: direction.bearing, stepKm: (index) => reach0 * (Math.sqrt(index + 1) - Math.sqrt(index)) }
    : null;
  // A homing species near its camp walks home instead and keeps its round grazing spread.
  const directional = graze !== null && !(home && species.homingKmh > 0);
  const discSigma = (hour: number) => (directional ? SIGHTING_SIGMA_KM : grazeSigma(hour));
  const dirX = new Float64Array(OUTLINE_DIRECTIONS);
  const dirY = new Float64Array(OUTLINE_DIRECTIONS);
  for (let index = 0; index < OUTLINE_DIRECTIONS; index += 1) {
    const angle = (index / OUTLINE_DIRECTIONS) * 2 * Math.PI;
    dirX[index] = Math.sin(angle);
    dirY[index] = Math.cos(angle);
  }

  const zoneMap = input.zones ?? null;
  const elevation = input.terrain ? terrainSampler(input.terrain, origin) : null;
  const elevationUsed = elevation !== null && elevation(0, 0) !== null;
  const nearbyWater = input.water ? localWater(input.water, origin, radiusKm + 5) : null;
  const waterState = nearbyWater ? (isIceFreeSeason(hours[0]!.time) ? "open" : "frozen") : null;
  const ground: Ground = {
    elevation: elevationUsed ? elevation : null,
    water: waterState === "open" && nearbyWater && (nearbyWater.segments.length || nearbyWater.lakes.length) ? nearbyWater : null,
    forest: zoneMap
      ? (x, y) => naturalZoneAt(zoneMap, origin.latitude + y / KM_PER_DEGREE, origin.longitude + x / kmPerLongitude) === "forest"
      : null,
  };

  const central = walk(species, hours, observed, home, 0, 1, ground, graze);
  // Walks are shared between zones; the key is the (turn, scale) pair.
  const walks = new Map<string, Walk>([["0|1", central]]);
  const walkFor = (turn: number, scale: number) => {
    const key = `${turn.toFixed(6)}|${scale.toFixed(6)}`;
    let result = walks.get(key);
    if (!result) {
      result = walk(species, hours, observed, home, turn, scale, ground, graze);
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
          const r = k * discSigma(hour);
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

  let sinceX = 0;
  let sinceY = 0;
  let windSpeedSum = 0;
  let strongestWindMps = 0;
  let snowfallCm = 0;
  for (const hour of hours) {
    const wind = Math.max(0, hour.windSpeedMps);
    strongestWindMps = Math.max(strongestWindMps, wind, hour.windGustMps);
    snowfallCm += Math.max(0, hour.snowfallCm);
    const downwind = (hour.windDirectionDegrees + 180) * DEG;
    sinceX += Math.sin(downwind) * wind;
    sinceY += Math.cos(downwind) * wind;
    windSpeedSum += wind;
  }
  const windResultant = Math.hypot(sinceX, sinceY);
  // Below ~1/3 the winds mostly cancelled out: no single prevailing direction.
  const prevailingWind = windSpeedSum > 0 && windResultant / windSpeedSum >= 0.35
    ? { fromDegrees: Math.round((bearingOf(sinceX, sinceY) + 180) % 360), meanSpeedMps: round(windSpeedSum / elapsed) }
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
    terrain: Object.freeze({
      used: elevationUsed,
      turnHours: central.turnHours,
      shelterHours: central.shelterHours,
      water: waterState,
      waterStopHours: central.waterStopHours,
      waterNames: Object.freeze([...(nearbyWater?.names ?? [])]),
    }),
    direction: Object.freeze({
      bearingDegrees: direction ? Math.round(bearingOf(Math.sin(direction.bearing), Math.cos(direction.bearing))) : null,
      source: direction?.source ?? null,
      spreadDegrees: Math.round(headingSigma / DEG),
    }),
    setting: Object.freeze({
      zone: zoneMap ? naturalZoneAt(zoneMap, origin.latitude, origin.longitude) : null,
      season,
      forestHours: central.forestHours,
    }),
  });
}
