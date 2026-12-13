import assert from "node:assert/strict";
import test from "node:test";

import {
  insidePointBounds,
  normalizeOpenMeteoPoint,
  roundToGrid,
} from "../src/features/weather-point/point-forecast.ts";

// Shape of a real Open-Meteo response (trimmed to 3 hours and 2 days).
function fixture() {
  return {
    latitude: 47.90861,
    longitude: 106.86567,
    utc_offset_seconds: 28_800,
    timezone: "Asia/Ulaanbaatar",
    elevation: 1287,
    current: {
      time: "2026-12-13T21:30",
      temperature_2m: -24.4,
      apparent_temperature: -29.3,
      relative_humidity_2m: 63,
      precipitation: 0,
      weather_code: 0,
      is_day: 0,
      cloud_cover: 0,
      pressure_msl: 1047.7,
      wind_speed_10m: 1.63,
      wind_direction_10m: 79,
      wind_gusts_10m: 4,
    },
    hourly: {
      time: ["2026-12-13T21:00", "2026-12-13T22:00", "2026-12-13T23:00"],
      temperature_2m: [-24.1, null, -25.3],
      apparent_temperature: [-29, -29.5, -30.1],
      precipitation_probability: [0, null, 5],
      precipitation: [0, 0, null],
      snowfall: [0, 0, 0],
      weather_code: [0, 1, 2],
      is_day: [0, 0, 0],
      wind_speed_10m: [1.6, 1.7, 2.1],
      wind_direction_10m: [80, 85, 90],
      wind_gusts_10m: [4, 4.2, 4.8],
    },
    daily: {
      time: ["2026-12-13", "2026-12-14"],
      weather_code: [0, 71],
      temperature_2m_max: [-14.2, -12],
      temperature_2m_min: [-26.4, null],
      precipitation_sum: [0, 0.4],
      snowfall_sum: [0, 0.3],
      precipitation_probability_max: [0, 35],
      wind_speed_10m_max: [3.1, 5.2],
      wind_gusts_10m_max: [6.8, 9.9],
      sunrise: ["2026-12-13T08:33", "2026-12-14T08:34"],
      sunset: ["2026-12-13T16:58", "2026-12-14T16:58"],
      uv_index_max: [0.7, 0.7],
    },
  };
}

test("normalises now, hours and days with local times", () => {
  const forecast = normalizeOpenMeteoPoint(fixture(), "2026-12-13T13:31:00.000Z");
  assert.equal(forecast.current.temperatureC, -24.4);
  assert.equal(forecast.current.isDay, false);
  assert.equal(forecast.current.time, "2026-12-13T21:30");
  assert.equal(forecast.utcOffsetSeconds, 28_800);
  assert.equal(forecast.hourly.length, 3);
  assert.equal(forecast.hourly[0]!.time, "2026-12-13T21:00");
  assert.equal(forecast.source.model, "Best Match");
});

test("fills hourly gaps without inventing precipitation", () => {
  const forecast = normalizeOpenMeteoPoint(fixture(), "2026-12-13T13:31:00.000Z");
  // A missing temperature repeats the previous hour; a missing amount is 0.
  assert.equal(forecast.hourly[1]!.temperatureC, -24.1);
  assert.equal(forecast.hourly[2]!.precipitationMm, 0);
  // A missing probability stays unknown, not 0 %.
  assert.equal(forecast.hourly[1]!.precipitationChancePercent, null);
});

test("drops a day without both temperatures", () => {
  const forecast = normalizeOpenMeteoPoint(fixture(), "2026-12-13T13:31:00.000Z");
  assert.deepEqual(forecast.daily.map((day) => day.date), ["2026-12-13"]);
  assert.equal(forecast.daily[0]!.sunset, "2026-12-13T16:58");
});

test("rejects a response without a current temperature", () => {
  const raw = fixture();
  (raw.current as Record<string, unknown>).temperature_2m = null;
  assert.throws(() => normalizeOpenMeteoPoint(raw, "2026-12-13T13:31:00.000Z"));
  assert.throws(() => normalizeOpenMeteoPoint({}, "2026-12-13T13:31:00.000Z"));
});

test("rounds to ~5 km and keeps to Mongolia", () => {
  assert.equal(roundToGrid(47.9188), 47.9);
  assert.equal(roundToGrid(106.9176), 106.9);
  assert.equal(roundToGrid(47.976), 48);
  assert.equal(insidePointBounds(47.9, 106.9), true);
  assert.equal(insidePointBounds(55.7, 37.6), false);
  assert.equal(insidePointBounds(Number.NaN, 106.9), false);
});

test("labels hours, days, temperatures and wind for display", async () => {
  const format = await import("../src/features/weather-point/forecast-format.ts");
  assert.equal(format.hourOf("2026-12-13T21:00"), "21");
  assert.equal(format.dayLabel("2026-12-13", "2026-12-13"), "Өнөөдөр");
  assert.equal(format.dayLabel("2026-12-14", "2026-12-13"), "Маргааш");
  assert.equal(format.dayLabel("2026-12-15", "2026-12-13"), "Мягмар");
  assert.equal(format.dayLabel("2027-01-01", "2026-12-31"), "Маргааш");
  assert.equal(format.formatTemperature(-24.4), "−24");
  assert.equal(format.formatTemperature(-0.4), "0");
  assert.equal(format.formatTemperature(3.6), "4");
  assert.equal(format.windCardinalMn(0), "Х");
  assert.equal(format.windCardinalMn(79), "З");
  assert.equal(format.windCardinalMn(359), "Х");
});

test("picks a sky from weather first, then the sun", async () => {
  const { skyFor } = await import("../src/features/weather-point/forecast-format.ts");
  assert.equal(skyFor(63, true), "rain");
  assert.equal(skyFor(71, true), "snow");
  assert.equal(skyFor(71, false), "night");
  assert.equal(skyFor(0, true, "2026-12-13T12:00", "2026-12-13T08:33", "2026-12-13T16:58"), "day");
  assert.equal(skyFor(0, true, "2026-12-13T08:50", "2026-12-13T08:33", "2026-12-13T16:58"), "dawn");
  assert.equal(skyFor(1, false, "2026-12-13T17:30", "2026-12-13T08:33", "2026-12-13T16:58"), "dusk");
  assert.equal(skyFor(0, false, "2026-12-13T23:00", "2026-12-13T08:33", "2026-12-13T16:58"), "night");
});
