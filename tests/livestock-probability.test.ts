import assert from "node:assert/strict";
import test from "node:test";

import {
  compassLabelMn,
  simulateLivestockProbability,
} from "../src/features/herder-mode/livestock-probability.ts";
import type { LivestockProbabilityInput } from "../src/features/herder-mode/livestock-probability.ts";
import type { HerderHourlyWeather } from "../src/features/herder-mode/types.ts";

const ORIGIN = { latitude: 47.9, longitude: 106.9 };

/** Daytime UTC hours (≈ 13:00–01:00 local solar time at 106.9°E start at 06 UTC). */
function hours(count: number, overrides: Partial<HerderHourlyWeather> = {}): HerderHourlyWeather[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(Date.UTC(2026, 10, 2, 0 + index)).toISOString(),
    temperatureC: -5,
    apparentTemperatureC: -9,
    precipitationProbabilityPercent: 0,
    precipitationMm: 0,
    snowfallCm: 0,
    weatherCode: 1,
    windSpeedMps: 2,
    windDirectionDegrees: 270,
    windGustMps: 3,
    visibilityM: 20_000,
    ...overrides,
  }));
}

function input(overrides: Partial<LivestockProbabilityInput> = {}): LivestockProbabilityInput {
  return {
    origin: ORIGIN,
    hours: hours(12),
    species: "Хонь",
    maxSearchKm: 30,
    observedDirectionDegrees: null,
    particleCount: 800,
    ...overrides,
  };
}

function kmFromOrigin([longitude, latitude]: readonly [number, number]): number {
  const x = (longitude - ORIGIN.longitude) * 111.32 * Math.cos((ORIGIN.latitude * Math.PI) / 180);
  const y = (latitude - ORIGIN.latitude) * 111.32;
  return Math.hypot(x, y);
}

test("storm from the west drifts the likely area east (downwind)", () => {
  const result = simulateLivestockProbability(input({
    hours: hours(12, { windDirectionDegrees: 270, windSpeedMps: 14, windGustMps: 18, snowfallCm: 0.5 }),
  }));
  assert.ok(result);
  assert.ok(result.peak.bearingDegrees > 55 && result.peak.bearingDegrees < 125, `bearing ${result.peak.bearingDegrees}`);
  assert.ok(result.peak.distanceKm > 5);
  assert.equal(result.stormHours, 12);
  assert.equal(compassLabelMn(result.peak.bearingDegrees), "зүүн");
});

test("calm weather keeps animals near the last-seen point", () => {
  const calm = simulateLivestockProbability(input());
  const storm = simulateLivestockProbability(input({
    hours: hours(12, { windSpeedMps: 14, windGustMps: 18 }),
  }));
  assert.ok(calm && storm);
  assert.ok(calm.medianDistanceKm < 3, `median ${calm.medianDistanceKm}`);
  assert.ok(storm.medianDistanceKm > calm.medianDistanceKm * 3);
});

test("the herder's maximum search distance caps every simulated position", () => {
  const result = simulateLivestockProbability(input({
    maxSearchKm: 4,
    hours: hours(48, { windSpeedMps: 16, windGustMps: 22 }),
  }));
  assert.ok(result);
  for (const point of result.points) assert.ok(kmFromOrigin(point) <= 4.01);
});

test("an observed heading biases the likely area in calm weather", () => {
  const result = simulateLivestockProbability(input({ observedDirectionDegrees: 180, species: "Адуу" }));
  assert.ok(result);
  assert.ok(result.peak.bearingDegrees > 135 && result.peak.bearingDegrees < 225, `bearing ${result.peak.bearingDegrees}`);
});

test("horses travel farther than sheep in the same weather", () => {
  const weather = hours(24, { windSpeedMps: 9, windGustMps: 12 });
  const sheep = simulateLivestockProbability(input({ hours: weather, maxSearchKm: 100 }));
  const horses = simulateLivestockProbability(input({ hours: weather, maxSearchKm: 100, species: "Адуу" }));
  assert.ok(sheep && horses);
  assert.ok(horses.medianDistanceKm > sheep.medianDistanceKm);
});

test("results are deterministic and the 80% region contains the 50% region", () => {
  const first = simulateLivestockProbability(input({ hours: hours(18, { windGustMps: 11 }) }));
  const second = simulateLivestockProbability(input({ hours: hours(18, { windGustMps: 11 }) }));
  assert.deepEqual(first, second);
  assert.ok(first);
  const [half, most] = first.contours;
  assert.ok(half && most);
  assert.ok(half.areaKm2 > 0 && most.areaKm2 > half.areaKm2);
  assert.ok(half.segments.length > 0 && most.segments.length > 0);
  assert.equal(first.meanPath.length, 19);
});

test("no weather hours means no estimate", () => {
  assert.equal(simulateLivestockProbability(input({ hours: [] })), null);
});
