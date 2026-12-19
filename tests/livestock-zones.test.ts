import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { estimateLivestockArea } from "../src/features/herder-mode/livestock-estimate.ts";
import type { LivestockEstimateInput, LivestockWeatherHour } from "../src/features/herder-mode/livestock-estimate.ts";
import { FOREST_DRIFT_FACTOR, WINTER_GRAZE_DISTANCE_RATIO } from "../src/features/herder-mode/livestock-species.ts";
import { decodeNaturalZones, grazingSeason, naturalZoneAt } from "../src/features/herder-mode/natural-zones.ts";
import type { NaturalZoneFile, NaturalZoneMap } from "../src/features/herder-mode/natural-zones.ts";

const ORIGIN = { latitude: 47.9, longitude: 106.9 };

function hours(count: number, start: number, overrides: Partial<LivestockWeatherHour> = {}): LivestockWeatherHour[] {
  return Array.from({ length: count }, (_, index) => ({
    time: new Date(start + index * 3_600_000).toISOString(),
    windSpeedMps: 2,
    windDirectionDegrees: 270,
    windGustMps: 4,
    snowfallCm: 0,
    ...overrides,
  }));
}

function input(overrides: Partial<LivestockEstimateInput> = {}): LivestockEstimateInput {
  return { origin: ORIGIN, hours: hours(16, Date.UTC(2026, 6, 2)), speciesLabel: "Хонь", radiusKm: 60, observedBearingDegrees: null, ...overrides };
}

/** A one-cell-per-degree map: forest everywhere, or the given zone. */
function uniformMap(zone: string): NaturalZoneMap {
  const map = decodeNaturalZones({ source: "test", south: 40, west: 86, cellDeg: 1, rows: 14, columns: 36, zones: [zone], rle: [1, 14 * 36] });
  assert.ok(map);
  return map;
}

test("grazing season: May–October is summer–autumn, Ulaanbaatar time", () => {
  assert.equal(grazingSeason("2026-07-01T00:00:00Z"), "summer-autumn");
  assert.equal(grazingSeason("2026-01-15T00:00:00Z"), "winter-spring");
  // 30 April 17:00 UTC is already 1 May in Ulaanbaatar.
  assert.equal(grazingSeason("2026-04-30T17:00:00Z"), "summer-autumn");
  assert.equal(grazingSeason("2026-10-31T16:30:00Z"), "winter-spring");
});

test("winter–spring narrows the calm grazing zone by the cited 4/6 distance ratio", () => {
  const summer = estimateLivestockArea(input());
  const winter = estimateLivestockArea(input({ hours: hours(16, Date.UTC(2026, 0, 10)) }));
  assert.ok(summer && winter);
  assert.equal(summer.setting.season, "summer-autumn");
  assert.equal(winter.setting.season, "winter-spring");
  // σ² = 0.3² + 0.3·16 in summer, 0.3² + 0.3·(4/6)²·16 in winter.
  const expected = Math.sqrt((0.09 + 0.3 * WINTER_GRAZE_DISTANCE_RATIO ** 2 * 16) / (0.09 + 0.3 * 16));
  const ratio = winter.rings[0]!.semiAlongKm / summer.rings[0]!.semiAlongKm;
  assert.ok(Math.abs(ratio - expected) < 0.03, `${ratio} vs ${expected}`);
});

test("forest slows wind drift; other zones do not", () => {
  const storm = hours(10, Date.UTC(2026, 6, 2), { windSpeedMps: 14, windGustMps: 20 });
  const open = estimateLivestockArea(input({ hours: storm }));
  const steppe = estimateLivestockArea(input({ hours: storm, zones: uniformMap("steppe") }));
  const forest = estimateLivestockArea(input({ hours: storm, zones: uniformMap("forest") }));
  assert.ok(open && steppe && forest);
  assert.equal(open.setting.zone, null);
  assert.equal(steppe.setting.zone, "steppe");
  assert.equal(steppe.windDriftKm, open.windDriftKm);
  assert.equal(steppe.setting.forestHours, 0);
  assert.equal(forest.setting.zone, "forest");
  assert.equal(forest.setting.forestHours, 10);
  assert.ok(Math.abs(forest.windDriftKm - open.windDriftKm * FOREST_DRIFT_FACTOR) < 0.11, `${forest.windDriftKm}`);
});

test("zone file: decoding rejects bad run lengths; lookups stay inside the grid", () => {
  const bad: NaturalZoneFile = { source: "t", south: 0, west: 0, cellDeg: 1, rows: 2, columns: 2, zones: ["steppe"], rle: [1, 3] };
  assert.equal(decodeNaturalZones(bad), null);
  const map = decodeNaturalZones({ ...bad, rle: [0, 1, 1, 3] });
  assert.ok(map);
  assert.equal(naturalZoneAt(map, 0.5, 0.5), null);
  assert.equal(naturalZoneAt(map, 1.5, 0.5), "steppe");
  assert.equal(naturalZoneAt(map, -0.5, 0.5), null);
  assert.equal(naturalZoneAt(map, 0.5, 2.5), null);
});

test("shipped zone grid places known towns in their zones", () => {
  const file = JSON.parse(readFileSync(new URL("../public/data/mn-zones.json", import.meta.url), "utf8")) as NaturalZoneFile;
  const map = decodeNaturalZones(file);
  assert.ok(map);
  assert.equal(naturalZoneAt(map, 47.92, 106.92), "forest-steppe"); // Ulaanbaatar
  assert.equal(naturalZoneAt(map, 43.57, 104.42), "desert-steppe"); // Dalanzadgad
  assert.equal(naturalZoneAt(map, 48.07, 114.53), "steppe"); // Choibalsan
  assert.equal(naturalZoneAt(map, 47.61, 97.55), "alpine"); // Otgontenger
});
