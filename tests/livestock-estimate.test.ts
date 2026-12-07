import assert from "node:assert/strict";
import test from "node:test";

import { estimateLivestockArea, ringScale } from "../src/features/herder-mode/livestock-estimate.ts";
import type { LivestockEstimateInput, LivestockWeatherHour } from "../src/features/herder-mode/livestock-estimate.ts";
import { LIVESTOCK_SPECIES, speciesByLabel } from "../src/features/herder-mode/livestock-species.ts";
import { compassLabelMn } from "../src/features/location/places.ts";

const ORIGIN = { latitude: 47.9, longitude: 106.9 };

function hours(count: number, overrides: Partial<LivestockWeatherHour> = {}): LivestockWeatherHour[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(Date.UTC(2026, 10, 2, index)).toISOString(),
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

function kmFromOrigin([longitude, latitude]: readonly [number, number]): number {
  const x = (longitude - ORIGIN.longitude) * 111.32 * Math.cos((ORIGIN.latitude * Math.PI) / 180);
  const y = (latitude - ORIGIN.latitude) * 111.32;
  return Math.hypot(x, y);
}

test("ring radii follow the 2-D Gaussian formula", () => {
  assert.ok(Math.abs(ringScale(0.5) - 1.1774) < 1e-3);
  assert.ok(Math.abs(ringScale(0.95) - 2.4477) < 1e-3);
});

test("calm weather: no drift, a circle around the sighting that grows with √t", () => {
  const short = estimateLivestockArea(input({ hours: hours(4) }));
  const long = estimateLivestockArea(input({ hours: hours(16) }));
  assert.ok(short && long);
  assert.equal(long.centre.distanceKm, 0);
  assert.equal(long.driftHours, 0);
  const [half] = long.rings;
  assert.ok(half);
  assert.equal(half.semiAlongKm, half.semiCrossKm);
  // σ² = 0.3² + 0.3·16 → σ ≈ 2.21 km; 50% ring = 1.1774 σ.
  assert.ok(Math.abs(half.semiAlongKm - 2.6) < 0.05, `${half.semiAlongKm}`);
  // 4× the time → close to 2× the radius (√t), not 4×.
  const ratio = half.semiAlongKm / (short.rings[0]?.semiAlongKm ?? 1);
  assert.ok(ratio > 1.8 && ratio < 2.1, `ratio ${ratio}`);
});

test("a storm from the west drifts the area east with the computed distance", () => {
  // Sheep: (14 − 6) · 0.2 = 1.6 km/h for 10 h = 16 km downwind (east).
  const result = estimateLivestockArea(input({ hours: hours(10, { windSpeedMps: 14, windGustMps: 20 }) }));
  assert.ok(result);
  assert.equal(result.windDriftKm, 16);
  assert.equal(result.centre.distanceKm, 16);
  assert.equal(result.centre.bearingDegrees, 90);
  assert.equal(compassLabelMn(result.centre.bearingDegrees), "зүүн");
  assert.equal(result.axisBearingDegrees, 90);
  assert.deepEqual(result.prevailingWind, { fromDegrees: 270, meanSpeedMps: 14 });
  // Longer along the drift than across it.
  const [half] = result.rings;
  assert.ok(half && half.semiAlongKm > half.semiCrossKm);
  assert.equal(result.path.length, 11);
});

test("falling snow lengthens the drift and drift is capped per species", () => {
  const dry = estimateLivestockArea(input({ hours: hours(6, { windSpeedMps: 12 }) }));
  const snowy = estimateLivestockArea(input({ hours: hours(6, { windSpeedMps: 12, snowfallCm: 0.4 }) }));
  const gale = estimateLivestockArea(input({ hours: hours(6, { windSpeedMps: 40 }) }));
  assert.ok(dry && snowy && gale);
  assert.ok(snowy.windDriftKm > dry.windDriftKm);
  assert.equal(gale.windDriftKm, 6 * speciesByLabel("Хонь").maxDriftKmh);
});

test("horses travel farther and spread wider than sheep in the same weather", () => {
  const weather = hours(24, { windSpeedMps: 10 });
  const sheep = estimateLivestockArea(input({ hours: weather }));
  const horses = estimateLivestockArea(input({ hours: weather, speciesLabel: "Адуу" }));
  assert.ok(sheep && horses);
  assert.ok(horses.centre.distanceKm > sheep.centre.distanceKm);
  assert.ok((horses.rings[2]?.areaKm2 ?? 0) > (sheep.rings[2]?.areaKm2 ?? 0));
});

test("an observed heading moves the centre that way, fading after a few hours", () => {
  const result = estimateLivestockArea(input({ speciesLabel: "Адуу", observedBearingDegrees: 180 }));
  assert.ok(result);
  assert.equal(result.centre.bearingDegrees, 180);
  // At most walk speed × fade time (1.5 km/h × 3 h).
  assert.ok(result.observedWalkKm > 3.5 && result.observedWalkKm <= 4.5, `${result.observedWalkKm}`);
});

test("the search radius caps the centre and clips every ring", () => {
  const result = estimateLivestockArea(input({ radiusKm: 5, hours: hours(24, { windSpeedMps: 16 }) }));
  assert.ok(result);
  assert.equal(result.limitedByRadius, true);
  assert.ok(result.centre.distanceKm <= 5);
  for (const ring of result.rings) {
    for (const point of ring.polygon) assert.ok(kmFromOrigin(point) <= 5.01);
  }
  for (const point of result.path) assert.ok(kmFromOrigin(point) <= 5.01);
});

test("rings are nested and the estimate is deterministic", () => {
  const first = estimateLivestockArea(input({ hours: hours(18, { windSpeedMps: 9 }) }));
  const second = estimateLivestockArea(input({ hours: hours(18, { windSpeedMps: 9 }) }));
  assert.deepEqual(first, second);
  assert.ok(first);
  const [half, most, nearly] = first.rings;
  assert.ok(half && most && nearly);
  assert.ok(half.areaKm2 < most.areaKm2 && most.areaKm2 < nearly.areaKm2);
  assert.deepEqual(first.rings.map((ring) => ring.probability), [0.5, 0.8, 0.95]);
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
  }
  assert.equal(speciesByLabel("Гахай").id, "sheep");
});

test("no weather hours means no estimate", () => {
  assert.equal(estimateLivestockArea(input({ hours: [] })), null);
});
