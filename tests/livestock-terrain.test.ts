import assert from "node:assert/strict";
import test from "node:test";

import { estimateLivestockArea } from "../src/features/herder-mode/livestock-estimate.ts";
import type { LivestockEstimateInput, LivestockWeatherHour } from "../src/features/herder-mode/livestock-estimate.ts";
import {
  DEM_CELL_DEG,
  DEM_TILE_CELLS,
  assembleTerrain,
  demTilesFor,
  firstWaterCrossing,
  isIceFreeSeason,
  localWater,
  terrainRadiusFor,
  terrainSampler,
} from "../src/features/herder-mode/terrain.ts";
import type { TerrainGrid, WaterFeatures } from "../src/features/herder-mode/terrain.ts";

const ORIGIN = { latitude: 47.9, longitude: 106.9 };
const KM_PER_LON = 111.32 * Math.cos((ORIGIN.latitude * Math.PI) / 180);
const SUMMER = Date.UTC(2026, 6, 10);
const WINTER = Date.UTC(2026, 0, 10);

/** A grid of 0.02° cells around the sighting with elevation f(x km east, y km north). */
function grid(elevation: (x: number, y: number) => number, radiusKm = 30): TerrainGrid {
  const rows = 2 * Math.ceil(radiusKm / 111.32 / DEM_CELL_DEG);
  const columns = 2 * Math.ceil(radiusKm / KM_PER_LON / DEM_CELL_DEG);
  const south = ORIGIN.latitude - (rows / 2) * DEM_CELL_DEG;
  const west = ORIGIN.longitude - (columns / 2) * DEM_CELL_DEG;
  const values: number[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = (west + (column + 0.5) * DEM_CELL_DEG - ORIGIN.longitude) * KM_PER_LON;
      const y = (south + (row + 0.5) * DEM_CELL_DEG - ORIGIN.latitude) * 111.32;
      values.push(elevation(x, y));
    }
  }
  return { south, west, cellDeg: DEM_CELL_DEG, rows, columns, elevationsM: values, source: "test" };
}

function hours(count: number, start: number, overrides: Partial<LivestockWeatherHour> = {}): LivestockWeatherHour[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(start + index * 3_600_000).toISOString(),
    windSpeedMps: 14,
    windDirectionDegrees: 270,
    windGustMps: 20,
    snowfallCm: 0,
    ...overrides,
  }));
}

function input(overrides: Partial<LivestockEstimateInput> = {}): LivestockEstimateInput {
  return { origin: ORIGIN, hours: hours(10, SUMMER), speciesLabel: "Хонь", radiusKm: 30, observedBearingDegrees: null, ...overrides };
}

/** River running north–south `xKm` east of the sighting. */
function riverAt(xKm: number): WaterFeatures {
  const lon = ORIGIN.longitude + xKm / KM_PER_LON;
  return { source: "test", rivers: [{ n: "Туршилтын гол", c: [[lon, ORIGIN.latitude - 0.5], [lon, ORIGIN.latitude + 0.5]] }], lakes: [] };
}

function eastKm(estimate: NonNullable<ReturnType<typeof estimateLivestockArea>>): number {
  return (estimate.centre.longitude - ORIGIN.longitude) * KM_PER_LON;
}

test("flat ground changes nothing; without a grid terrain is not used", () => {
  const plain = estimateLivestockArea(input());
  const flat = estimateLivestockArea(input({ terrain: grid(() => 1500) }));
  assert.ok(plain && flat);
  assert.equal(plain.terrain.used, false);
  assert.equal(flat.terrain.used, true);
  assert.equal(flat.centre.distanceKm, plain.centre.distanceKm);
  assert.equal(flat.terrain.turnHours, 0);
});

test("a steep ridge across the drift turns the herd along it instead of over it", () => {
  // Ground rises 150 m per km from 4 km east onward.
  const ridge = grid((x) => 1500 + Math.max(0, x - 4) * 150);
  const flat = estimateLivestockArea(input());
  const blocked = estimateLivestockArea(input({ terrain: ridge }));
  assert.ok(flat && blocked);
  assert.ok(blocked.terrain.turnHours > 0);
  assert.ok(eastKm(blocked) < eastKm(flat) - 5, `east ${eastKm(blocked)} vs ${eastKm(flat)}`);
});

test("behind a ridge (higher ground upwind) the herd shelters and barely drifts", () => {
  // Ground 200 m higher per km to the west: the wind comes over the ridge.
  const lee = grid((x) => 1500 + Math.max(0, -x) * 200 + Math.max(0, x) * 0);
  const result = estimateLivestockArea(input({ terrain: lee, hours: hours(4, SUMMER) }));
  const flat = estimateLivestockArea(input({ hours: hours(4, SUMMER) }));
  assert.ok(result && flat);
  assert.ok(result.terrain.shelterHours > 0);
  assert.ok(result.windDriftKm < flat.windDriftKm);
});

test("an open river stops the drift in summer; a frozen one does not in winter", () => {
  const water = riverAt(5);
  const summer = estimateLivestockArea(input({ water }));
  const winter = estimateLivestockArea(input({ water, hours: hours(10, WINTER) }));
  assert.ok(summer && winter);
  assert.equal(summer.terrain.water, "open");
  assert.ok(summer.terrain.waterStopHours > 0);
  assert.ok(eastKm(summer) < 5, `${eastKm(summer)}`);
  assert.deepEqual(summer.terrain.waterNames, ["Туршилтын гол"]);
  assert.equal(winter.terrain.water, "frozen");
  assert.ok(eastKm(winter) > 10, `${eastKm(winter)}`);
});

test("in calm hours horses walk downhill and goats uphill; sheep only graze downwind", () => {
  // Ground falls 30 m per km toward the south; a light west wind sets the grazing direction (east).
  const slope = grid((_, y) => 1500 + y * 30);
  const calm = hours(12, SUMMER, { windSpeedMps: 2, windGustMps: 3 });
  const horse = estimateLivestockArea(input({ speciesLabel: "Адуу", terrain: slope, hours: calm }));
  const goat = estimateLivestockArea(input({ speciesLabel: "Ямаа", terrain: slope, hours: calm }));
  const sheep = estimateLivestockArea(input({ terrain: slope, hours: calm }));
  assert.ok(horse && goat && sheep);
  const northKm = (estimate: typeof horse) => (estimate.centre.latitude - ORIGIN.latitude) * 111.32;
  assert.ok(Math.abs(northKm(horse) + 1.8) < 0.05, `${northKm(horse)}`);
  assert.ok(northKm(goat) > 1);
  assert.ok(Math.abs(northKm(sheep)) < 0.01);
  for (const estimate of [horse, goat, sheep]) assert.ok(eastKm(estimate) > 1);
});

test("terrain estimates stay deterministic and fast with seven days of weather", () => {
  const hilly = grid((x, y) => 1500 + 300 * Math.sin(x / 6) * Math.cos(y / 5), 60);
  const week = hours(168, SUMMER).map((hour, index) => ({ ...hour, windSpeedMps: 5 + (index % 11), windDirectionDegrees: (index * 9) % 360 }));
  const args = input({ terrain: hilly, water: riverAt(8), hours: week, speciesLabel: "Адуу", radiusKm: 60 });
  estimateLivestockArea(args);
  const started = performance.now();
  const first = estimateLivestockArea(args);
  const elapsed = performance.now() - started;
  assert.deepEqual(first, estimateLivestockArea(args));
  assert.ok(elapsed < 40, `${elapsed.toFixed(1)} ms`);
});

test("grid helpers: radius buckets, point layout, sampler and water geometry", () => {
  assert.equal(terrainRadiusFor(10), 15);
  assert.equal(terrainRadiusFor(31), 60);
  assert.equal(terrainRadiusFor(500), 100);
  const sample = terrainSampler(grid((x, y) => 1000 + 10 * x + 20 * y), ORIGIN);
  assert.ok(sample);
  assert.ok(Math.abs((sample(3, -2) ?? 0) - (1000 + 30 - 40)) < 1e-6);
  assert.equal(sample(40, 0), null);
  const near = localWater(riverAt(5), ORIGIN, 20);
  assert.equal(firstWaterCrossing(near, 0, 0, 10, 0)?.toFixed(2), "0.50");
  assert.equal(firstWaterCrossing(near, 0, 0, 4, 0), null);
  assert.equal(isIceFreeSeason("2026-07-01T00:00:00Z"), true);
  assert.equal(isIceFreeSeason("2026-01-15T00:00:00Z"), false);
});

test("static tiles: names cover the search box and assemble into one grid", () => {
  // 47.9 N 106.9 E with 15 km reaches over 48° N and 107° E: four tiles.
  assert.deepEqual(demTilesFor(ORIGIN.latitude, ORIGIN.longitude, 15), ["47_106", "47_107", "48_106", "48_107"]);
  assert.deepEqual(demTilesFor(47.5, 106.5, 15), ["47_106"]);
  assert.deepEqual(demTilesFor(30, 70, 15), []);
  const tile = (base: number) => Int16Array.from({ length: DEM_TILE_CELLS ** 2 }, (_, index) => base + (index % DEM_TILE_CELLS));
  const tiles = new Map([["47_106", tile(1000)], ["47_107", tile(2000)], ["48_106", tile(1000)], ["48_107", tile(2000)]]);
  const assembled = assembleTerrain(ORIGIN.latitude, ORIGIN.longitude, 15, tiles);
  assert.ok(assembled);
  assert.equal(assembled.elevationsM.length, assembled.rows * assembled.columns);
  assert.ok(assembled.elevationsM.includes(1049) && assembled.elevationsM.includes(2000));
  // The point itself lies in cell 45 of tile 106 (106.90-106.92 E).
  const sample = terrainSampler(assembled, ORIGIN);
  assert.ok(sample && Math.abs((sample(0, 0) ?? 0) - 1044.5) < 1e-6);
  assert.equal(assembleTerrain(ORIGIN.latitude, ORIGIN.longitude, 15, new Map([["47_106", tile(1000)]])), null);
});
