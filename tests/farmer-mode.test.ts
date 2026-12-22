import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFarmAdvice,
  daysListMn,
  fromDayMn,
  relativeDayMn,
  windowMn,
  frostAdvice,
  harvestAdvice,
  irrigationAdvice,
  isOffSeason,
  plantingAdvice,
  sprayAdvice,
  windHailAdvice,
} from "../src/features/farmer-mode/farm-advisory.ts";
import { FARM_DAILY_VARIABLES, FARM_HOURLY_VARIABLES, normalizeOpenMeteoFarm } from "../src/features/farmer-mode/farm-forecast.ts";
import type { FarmForecast } from "../src/features/farmer-mode/farm-forecast.ts";
import type { WheatStage } from "../src/features/farmer-mode/farm-season.ts";
import type { FarmAdvice } from "../src/features/farmer-mode/farm-advisory.ts";
import { deltaTC } from "../src/features/farmer-mode/farm-rules.ts";
import {
  FARMER_STORAGE_KEY,
  migrateLegacyFarmerState,
  parseFarmerState,
  serializeFarmerState,
} from "../src/features/farmer-mode/storage.ts";

// ---- Fixture: an Open-Meteo-shaped response built in the test ----

interface DayInput {
  readonly min?: number;
  readonly max?: number;
  readonly rain?: number;
  readonly gust?: number;
  readonly et0?: number;
  readonly code?: number;
  readonly soil?: number;
}

interface HourInput {
  readonly t: number;
  readonly rh: number;
  readonly rain: number;
  readonly wind: number;
  readonly gust: number;
}

const FIRST_DATE = Date.UTC(2026, 5, 1); // June 1; days 0–6 past, 7–13 coming.
const TODAY_INDEX = 7;
const dateAt = (index: number) => new Date(FIRST_DATE + index * 86_400_000).toISOString().slice(0, 10);

/** Calm, mild, dry midsummer day; hours default to good spraying weather in daylight. */
const DEFAULT_DAY: Required<DayInput> = { min: 10, max: 24, rain: 0, gust: 6, et0: 4, code: 1, soil: 14 };
const defaultHour = (hour: number): HourInput => ({ t: hour >= 8 && hour <= 18 ? 20 : 12, rh: 55, rain: 0, wind: 2.5, gust: 5 });

function body(
  days: readonly DayInput[] = [],
  hourFn: (dayIndex: number, hour: number) => Partial<HourInput> = () => ({}),
  nowHour = "06:00",
) {
  const dayList = Array.from({ length: 14 }, (_, index) => ({ ...DEFAULT_DAY, ...days[index] }));
  const daily: Record<string, unknown[]> = { time: dayList.map((_, index) => dateAt(index)) };
  const column = (pick: (day: Required<DayInput>, index: number) => unknown) => dayList.map(pick);
  daily.temperature_2m_max = column((day) => day.max);
  daily.temperature_2m_min = column((day) => day.min);
  daily.precipitation_sum = column((day) => day.rain);
  daily.precipitation_probability_max = column((day) => (day.rain > 0 ? 70 : 5));
  daily.wind_speed_10m_max = column((day) => day.gust * 0.6);
  daily.wind_gusts_10m_max = column((day) => day.gust);
  daily.et0_fao_evapotranspiration = column((day) => day.et0);
  daily.relative_humidity_2m_min = column(() => 40);
  daily.weather_code = column((day) => day.code);
  daily.sunrise = column((_, index) => `${dateAt(index)}T05:30`);
  daily.sunset = column((_, index) => `${dateAt(index)}T21:00`);
  const hourly: Record<string, unknown[]> = { time: [] };
  for (const name of FARM_HOURLY_VARIABLES) hourly[name] = [];
  dayList.forEach((day, dayIndex) => {
    for (let hour = 0; hour < 24; hour += 1) {
      const value = { ...defaultHour(hour), ...hourFn(dayIndex, hour) };
      hourly.time!.push(`${dateAt(dayIndex)}T${String(hour).padStart(2, "0")}:00`);
      hourly.temperature_2m!.push(value.t);
      hourly.relative_humidity_2m!.push(value.rh);
      hourly.precipitation!.push(value.rain);
      hourly.wind_speed_10m!.push(value.wind);
      hourly.wind_gusts_10m!.push(value.gust);
      hourly.weather_code!.push(1);
      hourly.soil_temperature_6cm!.push(day.soil);
      hourly.soil_moisture_9_to_27cm!.push(0.25);
    }
  });
  return {
    latitude: 49.48, longitude: 105.92, elevation: 685, timezone: "Asia/Ulaanbaatar",
    current: { time: `${dateAt(TODAY_INDEX)}T${nowHour}` },
    daily, hourly,
  };
}

const forecast = (...args: Parameters<typeof body>): FarmForecast => normalizeOpenMeteoFarm(body(...args), "2026-06-08T00:00:00.000Z");
/** Days input indexed from today (0 = today). */
const coming = (overrides: Record<number, DayInput>): DayInput[] =>
  Array.from({ length: 14 }, (_, index) => overrides[index - TODAY_INDEX] ?? {});
const input = { cropType: "wheat", maturity: "unknown" } as const;

// ---- Normalisation ----

test("normalisation splits past and coming days and starts hours at now", () => {
  const result = forecast([], () => ({}), "06:20");
  assert.equal(result.today, dateAt(TODAY_INDEX));
  assert.equal(result.days.filter((day) => day.past).length, 7);
  assert.equal(result.days.filter((day) => !day.past).length, 7);
  assert.equal(result.hours[0]?.time, `${dateAt(TODAY_INDEX)}T06:00`);
  assert.equal(result.hours.length, 72);
  assert.equal(result.days[0]?.soilTemp6cmC, 14, "daily mean of hourly soil temperature");
});

test("normalisation rejects a response missing a variable", () => {
  for (const name of [FARM_DAILY_VARIABLES[0], FARM_HOURLY_VARIABLES[0]]) {
    const broken = body();
    delete (broken.daily as Record<string, unknown>)[name];
    delete (broken.hourly as Record<string, unknown>)[name];
    assert.throws(() => normalizeOpenMeteoFarm(broken, ""), /missing/);
  }
});

// ---- Rules ----

test("Delta T matches the Stull wet-bulb reference value", () => {
  // Stull (2011): 20 °C, 50 % RH → wet bulb ≈ 13.7 °C.
  assert.ok(Math.abs(deltaTC(20, 50) - 6.3) < 0.15, String(deltaTC(20, 50)));
});

test("frost: at or below 0 °C is avoid, 0–2 °C is watch, warmer is good", () => {
  assert.equal(frostAdvice(forecast(coming({ 2: { min: -1 } }))).level, "avoid");
  assert.equal(frostAdvice(forecast(coming({ 4: { min: 1.5 } }))).level, "watch");
  assert.equal(frostAdvice(forecast()).level, "good");
  assert.match(frostAdvice(forecast(coming({ 2: { min: -1 } }))).unknownsMn.join(" "), /2–4 °C/);
});

test("frozen soil all week is off-season for field work, not a fake recommendation", () => {
  const winter = forecast(Array.from({ length: 14 }, () => ({ min: -27, max: -18, soil: -20, et0: 0.2 })));
  assert.equal(isOffSeason(winter), true);
  assert.equal(buildFarmAdvice(forecast(), { cropType: "potato", maturity: "unknown" }).length, 6, "in season: all six rules");
  const advice = buildFarmAdvice(winter, input);
  assert.deepEqual(advice.map((item) => item.id), ["season"], "calm winter: one card");
  assert.equal(advice[0]?.level, "off-season");
  for (const rule of [frostAdvice, sprayAdvice, irrigationAdvice]) assert.equal(rule(winter).level, "off-season");
  assert.equal(plantingAdvice(winter, input).level, "off-season");
});

test("spray windows need light wind, moderate Delta T, daylight and no rain soon", () => {
  const good = sprayAdvice(forecast());
  assert.equal(good.level, "good");
  assert.ok(good.windows.length >= 1);
  for (const window of good.windows) {
    const hour = Number(window.from.slice(11, 13));
    assert.ok(hour >= 5 && hour < 21, `daylight only: ${window.from}`);
  }
  const windy = sprayAdvice(forecast([], () => ({ wind: 7, gust: 11 })));
  assert.equal(windy.level, "avoid");
  assert.match(windy.summaryMn, /салхитай/);
  // Rain at 12:00 on today rules out 10:00–12:00 (rain within the next 2 h).
  const rainy = sprayAdvice(forecast([], (day, hour) => (day === TODAY_INDEX && hour === 12 ? { rain: 0.6 } : {})));
  const todayWindows = rainy.windows.filter((window) => window.from.startsWith(dateAt(TODAY_INDEX)));
  for (const window of todayWindows) {
    assert.ok(window.to < `${dateAt(TODAY_INDEX)}T10:00` || window.from > `${dateAt(TODAY_INDEX)}T12:00`, JSON.stringify(window));
  }
});

test("planting needs warm soil several days in a row; potato also needs no frost", () => {
  const cold = forecast(coming({ 0: { soil: 4 }, 1: { soil: 4 }, 2: { soil: 9 }, 3: { soil: 9 }, 4: { soil: 9 }, 5: { soil: 9 }, 6: { soil: 9 } }));
  const potato = plantingAdvice(cold, { cropType: "potato", maturity: "unknown" });
  assert.equal(potato.level, "good");
  assert.equal(potato.windows[0]?.from, dateAt(TODAY_INDEX + 2));
  const frosty = forecast(coming({ 0: { soil: 9, min: -1 }, 1: { soil: 9, min: -1 }, 2: { soil: 9, min: -1 }, 3: { soil: 9, min: -1 }, 4: { soil: 9, min: -1 }, 5: { soil: 9, min: -1 }, 6: { soil: 9, min: -1 } }));
  assert.equal(plantingAdvice(frosty, { cropType: "potato", maturity: "unknown" }).level, "avoid");
  assert.equal(plantingAdvice(frosty, { cropType: "wheat", maturity: "unknown" }).level, "good");
  assert.equal(plantingAdvice(forecast(), { cropType: "greenhouse-vegetables", maturity: "unknown" }).level, "unknown");
});

test("harvest keeps maturity as the farmer's call", () => {
  const unsure = harvestAdvice(forecast(), input);
  assert.equal(unsure.level, "watch");
  assert.match(unsure.unknownsMn.join(" "), /боловсорсон/);
  assert.equal(harvestAdvice(forecast(), { cropType: "wheat", maturity: "ready" }).level, "good");
  const wet = Array.from({ length: 14 }, () => ({ rain: 8 }));
  assert.equal(harvestAdvice(forecast(wet), { cropType: "wheat", maturity: "ready" }).level, "avoid");
});

test("irrigation: wait for coming rain, flag a deficit, never claim field moisture", () => {
  assert.equal(irrigationAdvice(forecast(coming({ 1: { rain: 6 } }))).level, "watch");
  // Past week: ET₀ 4 mm/day × 7 = 28 mm, no rain → 28 mm deficit.
  const dry = irrigationAdvice(forecast());
  assert.equal(dry.level, "watch");
  assert.match(dry.moreMn?.join(" ") ?? "", /28\.0 мм/);
  assert.ok(dry.summaryMn.length <= 60, dry.summaryMn);
  const wetWeek = Array.from({ length: 14 }, (_, index) => (index < TODAY_INDEX ? { rain: 4 } : {}));
  assert.equal(irrigationAdvice(forecast(wetWeek)).level, "good");
  assert.match(dry.unknownsMn.join(" "), /бодит хөрсний чийг/);
});

test("damaging gusts are avoid; a hail weather code is only a watch", () => {
  assert.equal(windHailAdvice(forecast(coming({ 3: { gust: 16 } }))).level, "avoid");
  assert.equal(windHailAdvice(forecast(coming({ 3: { code: 96 } }))).level, "watch");
  assert.equal(windHailAdvice(forecast()).level, "good");
});

// ---- Storage ----

test("farmer storage round-trips and drops invalid entries", () => {
  const state = {
    version: 2 as const,
    fields: [{ id: "a", name: "Голын талбай", location: { latitude: 49.5, longitude: 106, label: "" }, cropType: "potato" as const, plantingDate: "2026-05-20", maturity: "unknown" as const }],
    selectedFieldId: "a",
    notes: [{ id: "n1", fieldId: "a", kind: "irrigation" as const, date: "2026-06-01", text: "20 мм усалсан" }],
  };
  assert.deepEqual(parseFarmerState(serializeFarmerState(state)).state, state);
  const broken = parseFarmerState(JSON.stringify({ ...state, fields: [...state.fields, { id: "b", name: "", cropType: "rice" }] }));
  assert.equal(broken.state.fields.length, 1);
  assert.equal(broken.recovered, true);
  assert.equal(parseFarmerState("{not json").recovered, true);
  assert.equal(FARMER_STORAGE_KEY.endsWith("v2"), true);
});

test("v1 migration keeps a real field and notes but drops the untouched demo field", () => {
  const note = { id: "n", kind: "harvest", date: "2026-06-01", text: "Хураасан" };
  const demo = migrateLegacyFarmerState(JSON.stringify({ version: 1, field: { name: "Демо талбай", cropType: "wheat", location: { latitude: 49.48, longitude: 106.92 } }, notes: [note] }), () => "x");
  assert.equal(demo?.fields.length, 0);
  assert.equal(demo?.notes.length, 1);
  const real = migrateLegacyFarmerState(JSON.stringify({ version: 1, field: { name: "Миний талбай", cropType: "potato", location: { latitude: 49.1, longitude: 105.2 }, maturityObservation: "ready", plantingDate: "2026-05-10" }, notes: [] }), () => "id1");
  assert.deepEqual(real?.fields[0], { id: "id1", name: "Миний талбай", location: { latitude: 49.1, longitude: 105.2, label: "" }, cropType: "potato", plantingDate: "2026-05-10", maturity: "ready" });
  assert.equal(migrateLegacyFarmerState(null, () => "x"), null);
});

test("days are named the way people say them, not as 12/20", () => {
  // 2026-12-20 is a Sunday.
  const today = "2026-12-20";
  assert.equal(relativeDayMn("2026-12-20", today), "өнөөдөр");
  assert.equal(relativeDayMn("2026-12-21", today), "маргааш");
  assert.equal(relativeDayMn("2026-12-22", today), "нөгөөдөр");
  assert.equal(relativeDayMn("2026-12-24", today), "Пүрэв");
  assert.equal(relativeDayMn("2026-12-19", today), "өчигдөр");
  assert.equal(relativeDayMn("2027-01-05", today), "1/5");
  assert.equal(daysListMn(["2026-12-21", "2026-12-24"], today), "маргааш, Пүрэв");
  assert.equal(daysListMn(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"], today), "энэ 7 хоногт 4 өдөр");
  assert.equal(fromDayMn("2026-12-20", today), "өнөөдрөөс");
  assert.equal(fromDayMn("2026-12-21", today), "маргаашаас");
  assert.equal(fromDayMn("2026-12-25", today), "Баасан гарагаас");
  assert.equal(windowMn({ from: "2026-12-21T10:00", to: "2026-12-21T13:00" }, today), "маргааш 10–14 цаг");
});

test("every advice line is short; long text goes to the details", () => {
  for (const advice of [...buildFarmAdvice(forecast(), { cropType: "wheat", maturity: "unknown" }),
    ...buildFarmAdvice(forecast(coming({ 1: { min: -2 }, 2: { min: 1 } })), { cropType: "potato", maturity: "ready" })]) {
    assert.ok(advice.summaryMn.length <= 70, `${advice.id}: ${advice.summaryMn}`);
    assert.doesNotMatch(advice.summaryMn, /\d+\/\d+/, `${advice.id}: ${advice.summaryMn}`);
  }
});

// ---- Season and wheat stage ----

/** The same fixture moved to another month (1–14 of that month). */
function inMonth(month: string, ...args: Parameters<typeof body>): FarmForecast {
  const json = JSON.stringify(body(...args)).replaceAll("2026-06-", `2026-${month}-`);
  return normalizeOpenMeteoFarm(JSON.parse(json), "2026-06-08T00:00:00.000Z");
}

const allText = (advice: readonly FarmAdvice[]) =>
  advice.flatMap((item) => [item.titleMn, item.summaryMn, ...(item.moreMn ?? []), ...item.basisMn, ...item.unknownsMn]).join(" ");

test("a field added in winter gets one plain winter card, never a hail line", () => {
  // December, soil just above zero so it is not "frozen", a hail code in the data.
  const december = inMonth("12", Array.from({ length: 14 }, () => ({ min: -20, max: -8, soil: 0.5, code: 96 })));
  for (const cropType of ["wheat", "potato", "carrot"] as const) {
    const advice = buildFarmAdvice(december, { cropType, maturity: "unknown" });
    assert.deepEqual(advice.map((item) => item.id), ["season"], cropType);
    assert.doesNotMatch(allText(advice), /мөндөр/i, cropType);
    assert.match(advice[0]!.summaryMn, /5-р сард/);
  }
  assert.match(buildFarmAdvice(december, input)[0]!.summaryMn, /~5 сарын дараа/);
  const windyDecember = inMonth("12", Array.from({ length: 14 }, () => ({ min: -20, max: -8, soil: 0.5, gust: 18 })));
  const windy = buildFarmAdvice(windyDecember, input);
  assert.deepEqual(windy.map((item) => item.id), ["season", "wind"], "damaging wind still shows");
  assert.equal(windy[1]!.titleMn, "Салхи");
});

test("hail is a summer matter: watched in June, not mentioned in October", () => {
  assert.equal(windHailAdvice(forecast(coming({ 3: { code: 96 } }))).level, "watch");
  const october = windHailAdvice(inMonth("10", coming({ 3: { code: 96 } })));
  assert.equal(october.level, "good");
  assert.equal(october.titleMn, "Салхи");
  assert.match(windHailAdvice(forecast(coming({ 3: { code: 96 } })), "potato").summaryMn, /Хучлага/);
  assert.doesNotMatch(windHailAdvice(forecast(coming({ 3: { code: 96 } })), "wheat").summaryMn, /Хучлага/, "a wheat field cannot be covered");
  assert.doesNotMatch(allText([october]), /мөндөр/i);
});

test("wheat shows only the cards for its stage, the stage first", () => {
  const ids = (stage: WheatStage) => buildFarmAdvice(forecast(), { ...input, stage }).map((item) => item.id);
  assert.deepEqual(ids("not-sown"), ["stage", "planting", "wind"]);
  assert.deepEqual(ids("tillering"), ["stage", "frost", "wind", "spray", "irrigation"]);
  assert.deepEqual(ids("grain-fill"), ["stage", "frost", "wind", "spray", "irrigation", "harvest"]);
  assert.deepEqual(ids("ripe"), ["stage", "harvest", "wind"]);
  assert.deepEqual(ids("harvested"), ["stage", "wind"]);
  assert.equal(buildFarmAdvice(forecast(), { ...input, stage: "ripe" })[1]!.level, "good", "ripe = ready to harvest");
  // Not picked: the usual stage for June, said to be a guess.
  const guessed = buildFarmAdvice(forecast(), input)[0]!;
  assert.equal(guessed.titleMn, "Бутлалт (ихэвчлэн)");
  assert.equal(buildFarmAdvice(forecast(), { ...input, stage: "flowering" })[0]!.titleMn, "Цэцэглэлт");
});

test("frost limit follows the wheat stage", () => {
  const nights = (min: number) => forecast(coming({ 2: { min } }));
  assert.equal(frostAdvice(nights(-3), "tillering").level, "good", "tillering wheat stands −3 °C");
  assert.equal(frostAdvice(nights(-12), "tillering").level, "avoid");
  assert.equal(frostAdvice(nights(-0.5), "flowering").level, "watch");
  assert.equal(frostAdvice(nights(-1.5), "flowering").level, "avoid");
  assert.equal(frostAdvice(nights(-1.5), "grain-fill").level, "watch");
  assert.match(frostAdvice(nights(-1.5), "flowering").basisMn.join(" "), /−1|-1 °C/);
  assert.equal(frostAdvice(nights(-0.5)).level, "avoid", "other crops: 0 °C");
});

test("flowering wheat is told that water matters most now", () => {
  assert.match(irrigationAdvice(forecast(), "flowering").moreMn?.join(" ") ?? "", /Цэцэглэлтийн үед ус дутвал/);
  assert.doesNotMatch(irrigationAdvice(forecast(), "tillering").moreMn?.join(" ") ?? "", /Цэцэглэлтийн/);
});

test("the wheat stage is stored, and dropped for other crops or bad values", () => {
  const field = { id: "w", name: "Талбай", location: null, cropType: "wheat" as const, plantingDate: null, maturity: "unknown" as const, stage: "heading" as const };
  const state = { version: 2 as const, fields: [field], selectedFieldId: "w", notes: [] };
  assert.deepEqual(parseFarmerState(serializeFarmerState(state)).state, state);
  const potato = parseFarmerState(JSON.stringify({ ...state, fields: [{ ...field, cropType: "potato" }] })).state.fields[0]!;
  assert.equal("stage" in potato, false);
  assert.equal("stage" in parseFarmerState(JSON.stringify({ ...state, fields: [{ ...field, stage: "boot" }] })).state.fields[0]!, false);
});

test("winter and stage lines are short too", () => {
  const december = inMonth("12", Array.from({ length: 14 }, () => ({ min: -20, max: -8, soil: 0.5 })));
  const lines = [
    ...buildFarmAdvice(december, input),
    ...buildFarmAdvice(december, { cropType: "greenhouse-vegetables", maturity: "unknown" }),
    ...(["not-sown", "emergence", "tillering", "heading", "flowering", "grain-fill", "ripe", "harvested"] as const)
      .flatMap((stage) => buildFarmAdvice(forecast(coming({ 1: { min: -2 } })), { ...input, stage })),
  ];
  for (const advice of lines) {
    assert.ok(advice.summaryMn.length <= 70, `${advice.id}: ${advice.summaryMn}`);
    assert.doesNotMatch(advice.summaryMn, /\d+\/\d+/, `${advice.id}: ${advice.summaryMn}`);
  }
});
