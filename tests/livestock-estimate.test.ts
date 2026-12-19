import assert from "node:assert/strict";
import test from "node:test";

import { estimateLivestockArea, ringScale } from "../src/features/herder-mode/livestock-estimate.ts";
import type { LivestockEstimateInput, LivestockWeatherHour, LonLat } from "../src/features/herder-mode/livestock-estimate.ts";
import { LIVESTOCK_SPECIES, ZONE_LABELS_MN, ZONE_PROBABILITIES, speciesByLabel } from "../src/features/herder-mode/livestock-species.ts";
import { compassLabelMn } from "../src/features/location/places.ts";

const ORIGIN = { latitude: 47.9, longitude: 106.9 };
const KM_PER_LON = 111.32 * Math.cos((ORIGIN.latitude * Math.PI) / 180);

function hours(count: number, overrides: Partial<LivestockWeatherHour> = {}): LivestockWeatherHour[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(Date.UTC(2026, 6, 2, index)).toISOString(),
    windSpeedMps: 2,
    windDirectionDegrees: 270,
    windGustMps: 3,
    snowfallCm: 0,
    ...overrides,
  }));
}

function input(overrides: Partial<LivestockEstimateInput> = {}): LivestockEstimateInput {
  return {
    origin: ORIGIN,
    hours: hours(12),
    speciesLabel: "Хонь",
    radiusKm: 100,
    observedBearingDegrees: null,
    ...overrides,
  };
}

function toKm([longitude, latitude]: LonLat): [number, number] {
  return [(longitude - ORIGIN.longitude) * KM_PER_LON, (latitude - ORIGIN.latitude) * 111.32];
}

function kmFromOrigin(point: LonLat): number {
  return Math.hypot(...toKm(point));
}

/** Zone width (north–south extent) across an east–west drift at x km east. */
function widthAtKm(polygon: readonly LonLat[], x: number): number {
  const ys: number[] = [];
  const points = polygon.map(toKm);
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x1, y1] = points[index]!;
    const [x2, y2] = points[index + 1]!;
    if ((x1 - x) * (x2 - x) <= 0 && x1 !== x2) ys.push(y1 + ((x - x1) / (x2 - x1)) * (y2 - y1));
  }
  return ys.length >= 2 ? Math.max(...ys) - Math.min(...ys) : 0;
}

test("ring radii follow the 2-D Gaussian formula", () => {
  assert.ok(Math.abs(ringScale(0.5) - 1.1774) < 1e-3);
  assert.ok(Math.abs(ringScale(0.95) - 2.4477) < 1e-3);
});

test("calm weather: a fan downwind of the light wind, not a circle, growing with √t", () => {
  const short = estimateLivestockArea(input({ hours: hours(4) }));
  const long = estimateLivestockArea(input({ hours: hours(16) }));
  assert.ok(short && long);
  assert.equal(long.driftHours, 0);
  assert.deepEqual(long.direction, { bearingDegrees: 90, source: "wind", spreadDegrees: 12 });
  // Grazes the old 50% reach east: 1.1774 · √(0.3 · 16) ≈ 2.58 km.
  assert.equal(long.centre.bearingDegrees, 90);
  assert.ok(Math.abs(long.centre.distanceKm - 2.58) < 0.03, `${long.centre.distanceKm}`);
  // 4× the time → 2× the distance (√t).
  assert.ok(Math.abs(long.centre.distanceKm / short.centre.distanceKm - 2) < 0.05);
  for (const ring of long.rings) {
    assert.ok(ring.semiAlongKm > ring.semiCrossKm, `${ring.semiAlongKm} ${ring.semiCrossKm}`);
    // Starts at the sighting: nothing lies more than the sighting error (k · 0.3 km) behind it.
    const east = ring.polygon.map(([lon]) => (lon - ORIGIN.longitude) * KM_PER_LON);
    assert.ok(Math.min(...east) > -ringScale(ring.probability) * 0.3 - 0.05, `${Math.min(...east)}`);
    assert.ok(Math.max(...east) > 2.5);
  }
  // Each zone is wider than the one inside it.
  assert.ok(long.rings[2]!.semiCrossKm > long.rings[0]!.semiCrossKm * 2);
});

test("winds that cancel out give no direction: the zone stays a circle", () => {
  const swinging = hours(16).map((hour, index) => ({ ...hour, windDirectionDegrees: index % 2 ? 90 : 270 }));
  const result = estimateLivestockArea(input({ hours: swinging }));
  assert.ok(result);
  assert.equal(result.direction.source, null);
  assert.equal(result.centre.distanceKm, 0);
  const [first] = result.rings;
  assert.ok(first && Math.abs(first.semiAlongKm - first.semiCrossKm) < 0.05);
  // σ² = 0.3² + 0.3·16 → σ ≈ 2.21 km; first zone = 1.1774 σ ≈ 2.6 km.
  assert.ok(Math.abs(first.semiAlongKm - 2.6) < 0.06, `${first.semiAlongKm}`);
});

test("past week's wind sets the direction when the wind since the sighting was calm and variable", () => {
  const swinging = hours(16).map((hour, index) => ({ ...hour, windDirectionDegrees: index % 2 ? 90 : 270 }));
  const week = Array.from({ length: 48 }, (_, index) => ({
    time: new Date(Date.UTC(2026, 6, 1, index - 24)).toISOString(),
    windSpeedMps: 6,
    windDirectionDegrees: 0,
  }));
  const result = estimateLivestockArea(input({ hours: swinging, windWeek: week }));
  assert.ok(result);
  assert.equal(result.direction.source, "wind");
  assert.equal(result.direction.bearingDegrees, 180);
  assert.equal(result.centre.bearingDegrees, 180);
});

test("a storm from the west drifts the herd east by the computed distance", () => {
  // Sheep: (14 − 6) · 0.22 = 1.76 km/h for 10 h = 17.6 km downwind (east).
  const result = estimateLivestockArea(input({ hours: hours(10, { windSpeedMps: 14, windGustMps: 20 }) }));
  assert.ok(result);
  assert.equal(result.windDriftKm, 17.6);
  assert.equal(result.centre.distanceKm, 17.6);
  assert.equal(result.centre.bearingDegrees, 90);
  assert.equal(compassLabelMn(result.centre.bearingDegrees), "зүүн");
  assert.equal(result.axisBearingDegrees, 90);
  assert.deepEqual(result.prevailingWind, { fromDegrees: 270, meanSpeedMps: 14 });
  const [first] = result.rings;
  assert.ok(first && first.semiAlongKm > first.semiCrossKm);
  assert.equal(result.path.length, 11);
});

test("the zone is a fan: narrow at the sighting, widening downwind", () => {
  const result = estimateLivestockArea(input({ hours: hours(12, { windSpeedMps: 16 }) }));
  assert.ok(result);
  const outer = result.rings[2]!;
  const near = widthAtKm(outer.polygon, 2);
  const far = widthAtKm(outer.polygon, 20);
  assert.ok(near > 0 && far > near * 2, `near ${near} far ${far}`);
  // Nothing of the zone lies far upwind of the sighting.
  for (const point of outer.polygon) assert.ok(toKm(point)[0] > -3, `${toKm(point)[0]}`);
});

test("a tight flock (sheep) makes a narrower fan than horses in the same storm", () => {
  const weather = hours(12, { windSpeedMps: 12 });
  const sheep = estimateLivestockArea(input({ hours: weather }));
  const horses = estimateLivestockArea(input({ hours: weather, speciesLabel: "Адуу" }));
  assert.ok(sheep && horses);
  assert.ok(horses.centre.distanceKm > sheep.centre.distanceKm);
  const ratio = (ring: { semiAlongKm: number; semiCrossKm: number }) => ring.semiCrossKm / ring.semiAlongKm;
  assert.ok(ratio(sheep.rings[1]!) < ratio(horses.rings[1]!) + 0.05);
  assert.ok((horses.rings[2]?.areaKm2 ?? 0) > (sheep.rings[2]?.areaKm2 ?? 0));
});

test("falling snow lengthens the drift and drift is capped per species", () => {
  const dry = estimateLivestockArea(input({ hours: hours(6, { windSpeedMps: 12 }) }));
  const snowy = estimateLivestockArea(input({ hours: hours(6, { windSpeedMps: 12, snowfallCm: 0.4 }) }));
  const gale = estimateLivestockArea(input({ hours: hours(6, { windSpeedMps: 40 }) }));
  assert.ok(dry && snowy && gale);
  assert.ok(snowy.windDriftKm > dry.windDriftKm);
  assert.equal(gale.windDriftKm, 6 * speciesByLabel("Хонь").maxDriftKmh);
});

test("cattle walk back toward a nearby camp in calm hours; sheep do not", () => {
  // Camp 6 km north of the sighting.
  const home = { latitude: ORIGIN.latitude + 6 / 111.32, longitude: ORIGIN.longitude };
  const cattle = estimateLivestockArea(input({ speciesLabel: "Үхэр", hours: hours(10), home }));
  const sheep = estimateLivestockArea(input({ hours: hours(10), home }));
  assert.ok(cattle && sheep);
  assert.equal(cattle.homingKm, 3.5);
  assert.equal(cattle.centre.bearingDegrees, 0);
  assert.ok(cattle.home);
  assert.equal(sheep.homingKm, 0);
  assert.equal(sheep.home, null);
  // Never past the camp.
  const atCamp = estimateLivestockArea(input({ speciesLabel: "Үхэр", hours: hours(48), home }));
  assert.ok(atCamp && Math.abs(atCamp.centre.distanceKm - 6) < 0.05);
  // A camp beyond HOME_MAX_KM does not pull.
  const far = estimateLivestockArea(input({ speciesLabel: "Үхэр", home: { latitude: ORIGIN.latitude + 1, longitude: ORIGIN.longitude } }));
  assert.ok(far && far.home === null && far.homingKm === 0);
});

test("camels wait out a strong storm instead of drifting", () => {
  const storm = estimateLivestockArea(input({ speciesLabel: "Тэмээ", hours: hours(8, { windSpeedMps: 18 }) }));
  const breeze = estimateLivestockArea(input({ speciesLabel: "Тэмээ", hours: hours(8, { windSpeedMps: 12 }) }));
  assert.ok(storm && breeze);
  assert.equal(storm.stormHaltHours, 8);
  assert.equal(storm.windDriftKm, 0);
  assert.ok(breeze.windDriftKm > 0);
});

test("an observed heading moves the centre that way, fading after a few hours", () => {
  const result = estimateLivestockArea(input({ speciesLabel: "Адуу", observedBearingDegrees: 180 }));
  assert.ok(result);
  assert.equal(result.centre.bearingDegrees, 180);
  // At most walk speed × fade time (1.5 km/h × 3 h).
  assert.ok(result.observedWalkKm > 3.5 && result.observedWalkKm <= 4.5, `${result.observedWalkKm}`);
});

test("the search distance caps the centre, the path and every zone", () => {
  const result = estimateLivestockArea(input({ radiusKm: 5, hours: hours(24, { windSpeedMps: 16 }) }));
  assert.ok(result);
  assert.equal(result.limitedByRadius, true);
  assert.ok(result.centre.distanceKm <= 5);
  for (const ring of result.rings) for (const point of ring.polygon) assert.ok(kmFromOrigin(point) <= 5.01);
  for (const point of result.path) assert.ok(kmFromOrigin(point) <= 5.01);
});

test("zones are nested, labelled in order, and the estimate is deterministic", () => {
  const first = estimateLivestockArea(input({ hours: hours(18, { windSpeedMps: 9 }) }));
  const second = estimateLivestockArea(input({ hours: hours(18, { windSpeedMps: 9 }) }));
  assert.deepEqual(first, second);
  assert.ok(first);
  const [inner, middle, outer] = first.rings;
  assert.ok(inner && middle && outer);
  assert.ok(inner.areaKm2 < middle.areaKm2 && middle.areaKm2 < outer.areaKm2);
  assert.deepEqual(first.rings.map((ring) => ring.probability), [...ZONE_PROBABILITIES]);
  assert.equal(ZONE_LABELS_MN.length, ZONE_PROBABILITIES.length);
});

test("seven days of hourly weather stays fast enough for a weak phone", () => {
  const week = hours(168).map((hour, index) => ({ ...hour, windSpeedMps: 4 + (index % 12), windDirectionDegrees: (index * 7) % 360 }));
  const started = performance.now();
  const result = estimateLivestockArea(input({ hours: week, speciesLabel: "Адуу" }));
  const elapsed = performance.now() - started;
  assert.ok(result && result.hours === 168);
  // A desktop runs this in a few ms; a budget phone is ~10× slower.
  assert.ok(elapsed < 40, `${elapsed.toFixed(1)} ms`);
});

test("shifting winds have no prevailing direction", () => {
  const swirling = hours(8).map((hour, index) => ({ ...hour, windSpeedMps: 5, windDirectionDegrees: index * 90 }));
  const result = estimateLivestockArea(input({ hours: swirling }));
  assert.ok(result);
  assert.equal(result.prevailingWind, null);
});

test("every species has a usable config and unknown labels fall back to sheep", () => {
  for (const species of LIVESTOCK_SPECIES) {
    assert.ok(species.defaultRadiusKm >= 2 && species.defaultRadiusKm <= 100);
    assert.ok(species.grazeSpreadKm2PerHour > 0 && species.maxDriftKmh > 0);
    assert.ok(species.headingSpreadDegrees > 0 && species.distanceSpread > 0);
    assert.ok(species.behaviourMn.length > 20);
  }
  assert.equal(speciesByLabel("Гахай").id, "sheep");
});

test("no weather hours means no estimate", () => {
  assert.equal(estimateLivestockArea(input({ hours: [] })), null);
});
