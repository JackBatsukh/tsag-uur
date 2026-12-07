/**
 * Deterministic estimate of where missing livestock may be.
 *
 * No randomness: the same sighting, weather and settings always give the
 * same map. The model is a drifting 2-D Gaussian:
 *
 * 1. Centre. For every hour since the last sighting, wind stronger than the
 *    species' start speed moves the herd downwind at
 *    driftKmhPerMps · (wind − start), capped at maxDriftKmh and raised by
 *    SNOW_DRIFT_BOOST while snow falls. A heading the herder saw adds
 *    observedWalkKmh along that bearing, fading over OBSERVED_HEADING_HOURS.
 * 2. Spread. Variance grows linearly with time from grazing
 *    (σ² = σ₀² + grazeSpread · t, so σ grows with √t), plus a share of the
 *    drifted distance along and across the drift axis: the longer the
 *    drift, the less certain its length.
 * 3. Rings. For a 2-D Gaussian the ellipse holding probability p has
 *    semi-axes σ · √(−2 ln(1 − p)); the 50/80/95% rings use that formula.
 * 4. Search radius. The herder's radius caps the centre and clips the rings.
 *
 * It is an estimate for planning a search, not a location. Terrain, water,
 * fences, other herds and the animals' habits are not modelled; parameters
 * live in `livestock-species.ts` and are not field-validated.
 */

import {
  DRIFT_ALONG_UNCERTAINTY,
  DRIFT_CROSS_UNCERTAINTY,
  OBSERVED_HEADING_HOURS,
  RING_PROBABILITIES,
  SIGHTING_SIGMA_KM,
  SNOW_DRIFT_BOOST,
  SNOW_HOUR_CM,
  speciesByLabel,
} from "./livestock-species.ts";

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
}

export type LonLat = readonly [number, number];

export interface EstimateRing {
  readonly probability: number;
  readonly semiAlongKm: number;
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
  /** Bearing of the ellipse's long axis (the drift direction). */
  readonly axisBearingDegrees: number;
  readonly rings: readonly EstimateRing[];
  readonly limit: { readonly radiusKm: number; readonly polygon: readonly LonLat[] };
  /** Estimated centre at each hour, starting at the sighting. */
  readonly path: readonly LonLat[];
  readonly hours: number;
  /** Hours in which the wind was strong enough to move the herd. */
  readonly driftHours: number;
  readonly windDriftKm: number;
  readonly observedWalkKm: number;
  readonly strongestWindMps: number;
  readonly snowfallCm: number;
  /** Speed-weighted mean wind; null when the wind kept changing direction. */
  readonly prevailingWind: { readonly fromDegrees: number; readonly meanSpeedMps: number } | null;
  /** The radius capped the centre or clipped the outer ring. */
  readonly limitedByRadius: boolean;
}

const KM_PER_DEGREE = 111.32;
const DEG = Math.PI / 180;
const RING_VERTICES = 72;

function round(value: number, digits = 1): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function bearingOf(x: number, y: number): number {
  return ((Math.atan2(x, y) / DEG) + 360) % 360;
}

/** Shoelace area of a closed polygon in km. */
function polygonAreaKm2(points: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x1, y1] = points[index]!;
    const [x2, y2] = points[index + 1]!;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function ringScale(probability: number): number {
  return Math.sqrt(-2 * Math.log(1 - probability));
}

export function estimateLivestockArea(input: LivestockEstimateInput): LivestockEstimate | null {
  const { origin, hours } = input;
  if (hours.length === 0 || !Number.isFinite(origin.latitude) || !Number.isFinite(origin.longitude)) return null;
  const species = speciesByLabel(input.speciesLabel);
  const radiusKm = Number.isFinite(input.radiusKm) && input.radiusKm > 0 ? input.radiusKm : species.defaultRadiusKm;
  const kmPerLongitude = KM_PER_DEGREE * Math.max(0.2, Math.cos(origin.latitude * DEG));
  const toLonLat = (x: number, y: number): LonLat => [
    origin.longitude + x / kmPerLongitude,
    origin.latitude + y / KM_PER_DEGREE,
  ];
  const clampToRadius = (x: number, y: number): [number, number] => {
    const distance = Math.hypot(x, y);
    return distance > radiusKm ? [x * radiusKm / distance, y * radiusKm / distance] : [x, y];
  };

  const observed = input.observedBearingDegrees !== null && Number.isFinite(input.observedBearingDegrees)
    ? input.observedBearingDegrees * DEG
    : null;

  let x = 0;
  let y = 0;
  let windDriftKm = 0;
  let windX = 0;
  let windY = 0;
  let windSpeedSum = 0;
  let observedWalkKm = 0;
  let driftHours = 0;
  let strongestWindMps = 0;
  let snowfallCm = 0;
  const path: LonLat[] = [toLonLat(0, 0)];

  hours.forEach((hour, index) => {
    const wind = Math.max(0, hour.windSpeedMps);
    strongestWindMps = Math.max(strongestWindMps, wind, hour.windGustMps);
    snowfallCm += Math.max(0, hour.snowfallCm);
    // Wind direction is where the wind comes from; the herd drifts the other way.
    const downwind = (hour.windDirectionDegrees + 180) * DEG;
    windX += Math.sin(downwind) * wind;
    windY += Math.cos(downwind) * wind;
    windSpeedSum += wind;

    const snowBoost = hour.snowfallCm >= SNOW_HOUR_CM ? 1 + SNOW_DRIFT_BOOST : 1;
    const drift = Math.min(
      species.maxDriftKmh,
      species.driftKmhPerMps * Math.max(0, wind - species.driftStartWindMps) * snowBoost,
    );
    if (drift > 0) {
      driftHours += 1;
      windDriftKm += drift;
      x += Math.sin(downwind) * drift;
      y += Math.cos(downwind) * drift;
    }
    if (observed !== null) {
      // Integral of the fading heading over this hour.
      const walk = species.observedWalkKmh * OBSERVED_HEADING_HOURS
        * (Math.exp(-index / OBSERVED_HEADING_HOURS) - Math.exp(-(index + 1) / OBSERVED_HEADING_HOURS));
      observedWalkKm += walk;
      x += Math.sin(observed) * walk;
      y += Math.cos(observed) * walk;
    }
    const [px, py] = clampToRadius(x, y);
    path.push(toLonLat(px, py));
  });

  const elapsed = hours.length;
  const netDistance = Math.hypot(x, y);
  const [cx, cy] = clampToRadius(x, y);
  const centreCapped = netDistance > radiusKm;
  // Long axis along the net movement; north when the herd did not move.
  const axis = netDistance > 0.05 ? Math.atan2(x, y) : 0;
  const baseVariance = SIGHTING_SIGMA_KM ** 2 + species.grazeSpreadKm2PerHour * elapsed;
  const sigmaAlong = Math.sqrt(baseVariance + (DRIFT_ALONG_UNCERTAINTY * windDriftKm) ** 2
    + (DRIFT_ALONG_UNCERTAINTY * observedWalkKm) ** 2);
  const sigmaCross = Math.sqrt(baseVariance + (DRIFT_CROSS_UNCERTAINTY * windDriftKm) ** 2
    + (DRIFT_CROSS_UNCERTAINTY * observedWalkKm) ** 2);
  const along = [Math.sin(axis), Math.cos(axis)] as const;
  const cross = [Math.cos(axis), -Math.sin(axis)] as const;

  let ringClipped = false;
  const rings = RING_PROBABILITIES.map((probability) => {
    const scale = ringScale(probability);
    const semiAlong = sigmaAlong * scale;
    const semiCross = sigmaCross * scale;
    const km: [number, number][] = [];
    for (let vertex = 0; vertex <= RING_VERTICES; vertex += 1) {
      const angle = (vertex / RING_VERTICES) * 2 * Math.PI;
      const a = Math.cos(angle) * semiAlong;
      const b = Math.sin(angle) * semiCross;
      const rawX = cx + a * along[0] + b * cross[0];
      const rawY = cy + a * along[1] + b * cross[1];
      if (Math.hypot(rawX, rawY) > radiusKm) ringClipped = true;
      km.push(clampToRadius(rawX, rawY));
    }
    return Object.freeze({
      probability,
      semiAlongKm: round(semiAlong, 2),
      semiCrossKm: round(semiCross, 2),
      polygon: Object.freeze(km.map(([px, py]) => toLonLat(px, py))),
      areaKm2: round(polygonAreaKm2(km)),
    });
  });

  const limitPolygon: LonLat[] = [];
  for (let vertex = 0; vertex <= RING_VERTICES; vertex += 1) {
    const angle = (vertex / RING_VERTICES) * 2 * Math.PI;
    limitPolygon.push(toLonLat(Math.sin(angle) * radiusKm, Math.cos(angle) * radiusKm));
  }

  const [centreLongitude, centreLatitude] = toLonLat(cx, cy);
  const windResultant = Math.hypot(windX, windY);
  // Below ~1/3 the winds mostly cancelled out: no single prevailing direction.
  const prevailingWind = windSpeedSum > 0 && windResultant / windSpeedSum >= 0.35
    ? { fromDegrees: Math.round((bearingOf(windX, windY) + 180) % 360), meanSpeedMps: round(windSpeedSum / elapsed) }
    : null;

  return Object.freeze({
    origin: Object.freeze({ latitude: origin.latitude, longitude: origin.longitude }),
    centre: Object.freeze({
      latitude: centreLatitude,
      longitude: centreLongitude,
      distanceKm: round(Math.hypot(cx, cy)),
      bearingDegrees: Math.round(bearingOf(cx, cy)),
    }),
    axisBearingDegrees: Math.round(bearingOf(along[0], along[1])),
    rings: Object.freeze(rings),
    limit: Object.freeze({ radiusKm, polygon: Object.freeze(limitPolygon) }),
    path: Object.freeze(path),
    hours: elapsed,
    driftHours,
    windDriftKm: round(windDriftKm),
    observedWalkKm: round(observedWalkKm),
    strongestWindMps: round(strongestWindMps),
    snowfallCm: round(snowfallCm),
    prevailingWind: prevailingWind ? Object.freeze(prevailingWind) : null,
    limitedByRadius: centreCapped || ringClipped,
  });
}
