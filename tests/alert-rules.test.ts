import assert from "node:assert/strict";
import test from "node:test";

import {
  alertDedupeKey,
  alertTypesFor,
  evaluateAlerts,
  formatAlertTime,
  upcomingHours,
} from "../src/features/alerts/alert-rules.ts";
import type { AlertHour, AlertType } from "../src/features/alerts/alert-rules.ts";

/** 24 calm, dry hours starting 2026-12-08 00:00 UTC (08:00 Ulaanbaatar). */
function hours(overrides: Partial<AlertHour> = {}, start = Date.UTC(2026, 11, 8, 0)): AlertHour[] {
  return Array.from({ length: 24 }, (_, index) => ({
    time: new Date(start + index * 3_600_000).toISOString(),
    temperatureC: -10,
    apparentTemperatureC: -15,
    precipitationMm: 0,
    rainMm: 0,
    snowfallCm: 0,
    weatherCode: 1,
    windSpeedMps: 3,
    windGustMps: 5,
    visibilityM: 20_000,
    dustUgM3: 10,
    ...overrides,
  }));
}

function withHour(list: AlertHour[], index: number, overrides: Partial<AlertHour>): AlertHour[] {
  return list.map((hour, at) => (at === index ? { ...hour, ...overrides } : hour));
}

/** Evaluates from the list's first hour. */
const evaluate = (list: AlertHour[]) => evaluateAlerts(list, Date.parse(list[0]!.time));
const types = (list: AlertHour[]): AlertType[] => evaluate(list).map((alert) => alert.type);

test("calm weather raises nothing", () => {
  assert.deepEqual(types(hours()), []);
});

test("snow with strong wind is a road-snow alert and a blizzard", () => {
  const list = hours({ snowfallCm: 0.6, windSpeedMps: 12, windGustMps: 16, precipitationMm: 0.4 });
  const found = types(list);
  assert.ok(found.includes("road-snow"));
  assert.ok(found.includes("herder-blizzard"));
  assert.ok(found.includes("road-wind"));
  assert.ok(!found.includes("road-ice"), "snow is not freezing rain");
  const snow = evaluate(list).find((alert) => alert.type === "road-snow");
  assert.match(snow?.detailMn ?? "", /14.4 см/);
});

test("light snow adds up to a road-snow alert over the window", () => {
  assert.ok(types(hours({ snowfallCm: 0.2 })).includes("road-snow"));
  assert.ok(!types(hours({ snowfallCm: 0.1 })).includes("road-snow"));
});

test("freezing rain and rain just below 0 °C are road ice; trace model rain at −10 °C is not", () => {
  assert.ok(types(withHour(hours(), 5, { weatherCode: 66 })).includes("road-ice"));
  assert.ok(types(withHour(hours({ temperatureC: -1 }), 5, { rainMm: 0.3, precipitationMm: 0.3 })).includes("road-ice"));
  assert.ok(!types(withHour(hours({ temperatureC: 3 }), 5, { rainMm: 0.3, precipitationMm: 0.3 })).includes("road-ice"));
  assert.ok(!types(withHour(hours({ temperatureC: -10.4 }), 5, { rainMm: 0.1, precipitationMm: 0.1, weatherCode: 51 })).includes("road-ice"));
});

test("fog from low visibility or the fog code; unknown visibility alone is not fog", () => {
  const fog = evaluate(withHour(withHour(hours(), 3, { visibilityM: 420 }), 4, { visibilityM: 900 })).find((alert) => alert.type === "road-fog");
  assert.match(fog?.detailMn ?? "", /400 м/);
  assert.ok(types(withHour(withHour(hours(), 3, { weatherCode: 45 }), 4, { weatherCode: 45 })).includes("road-fog"));
  assert.ok(!types(withHour(hours(), 3, { weatherCode: 45 })).includes("road-fog"), "one foggy hour is not enough");
  assert.deepEqual(types(hours({ visibilityM: null })), []);
});

test("dust needs the CAMS value over the threshold", () => {
  assert.ok(types(withHour(hours(), 10, { dustUgM3: 900 })).includes("road-dust"));
  assert.deepEqual(types(hours({ dustUgM3: null })), []);
});

test("severe cold and a sharp cold snap", () => {
  assert.ok(types(hours({ temperatureC: -36 })).includes("herder-cold"));
  // Yesterday −2 °C all day, today −14 °C: a cold snap from the first hour.
  const twoDays = [...hours({ temperatureC: -2 }, Date.UTC(2026, 11, 7, 0)), ...hours({ temperatureC: -14 })];
  const snap = evaluateAlerts(twoDays, Date.UTC(2026, 11, 8, 0));
  assert.deepEqual(snap.map((alert) => alert.type), ["herder-cold-snap"]);
  assert.match(snap[0]?.detailMn ?? "", /12 °C/);
  // A 16 °C day–night swing repeated each day is not a cold snap.
  const swing = (start: number) => hours({}, start).map((hour, index) => ({ ...hour, temperatureC: -12 + 8 * Math.sin((index / 24) * 2 * Math.PI) }));
  assert.deepEqual(evaluateAlerts([...swing(Date.UTC(2026, 11, 7, 0)), ...swing(Date.UTC(2026, 11, 8, 0))], Date.UTC(2026, 11, 8, 0)), []);
});

test("gust thresholds differ per group", () => {
  const found = types(hours({ windGustMps: 16 }));
  assert.ok(found.includes("road-wind") && found.includes("farm-wind"));
  assert.ok(!found.includes("herder-wind"), "herders use 18 m/s");
  assert.ok(types(hours({ windGustMps: 19 })).includes("herder-wind"));
});

test("frost counts only in the growing season", () => {
  const june = hours({ temperatureC: -1 }, Date.UTC(2026, 5, 1, 12));
  assert.ok(types(june).includes("farm-frost"));
  assert.ok(!types(hours({ temperatureC: -20 })).includes("farm-frost"));
});

test("hail code and heavy rain", () => {
  const summer = hours({ temperatureC: 20 }, Date.UTC(2026, 6, 1, 0));
  assert.ok(types(withHour(summer, 4, { weatherCode: 96 })).includes("farm-hail"));
  assert.ok(types(withHour(summer, 4, { precipitationMm: 12 })).includes("farm-heavy-rain"));
  assert.ok(types(summer.map((hour) => ({ ...hour, precipitationMm: 1.2 }))).includes("farm-heavy-rain"));
  assert.ok(!types(summer.map((hour) => ({ ...hour, precipitationMm: 0.5 }))).includes("farm-heavy-rain"));
});

test("window, groups, time labels and dedupe keys", () => {
  const list = hours();
  const now = Date.parse(list[3]!.time) + 20 * 60_000;
  const upcoming = upcomingHours(list, now);
  assert.equal(upcoming[0]?.time, list[3]?.time);
  assert.equal(upcoming.length, 21);
  assert.deepEqual(alertTypesFor("farmer"), ["farm-frost", "farm-hail", "farm-heavy-rain", "farm-wind"]);
  assert.equal(formatAlertTime("2026-12-08T06:00:00.000Z"), "12/8 14:00");
  const [first] = evaluate(withHour(list, 20, { windGustMps: 16 }));
  assert.ok(first);
  // 20:00 UTC on Dec 8 is already Dec 9 in Ulaanbaatar.
  assert.equal(alertDedupeKey(first), "road-wind:2026-12-09");
});
