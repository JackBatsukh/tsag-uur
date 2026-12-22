import { CROP_RULES, deltaTC, FARM_RULES } from "./farm-rules.ts";
import type { FarmDay, FarmForecast, FarmHour } from "./farm-forecast.ts";
import {
  hasGrowingCrop,
  isHailSeason,
  isWinterMonth,
  monthsUntilSowing,
  usualWheatStage,
  WHEAT_FROST_INJURY_C,
  WHEAT_STAGE_FOCUS_MN,
  WHEAT_STAGE_LABELS_MN,
} from "./farm-season.ts";
import type { WheatStage } from "./farm-season.ts";
import type { CropMaturityObservation, CropType } from "./types.ts";

/** good: go ahead · watch: check first · avoid: not now · off-season: frozen soil · unknown: not enough data · info: where the crop is. */
export type AdviceLevel = "good" | "watch" | "avoid" | "off-season" | "unknown" | "info";

export interface TimeWindow {
  readonly from: string;
  readonly to: string;
}

export interface FarmAdvice {
  readonly id: "season" | "stage" | "frost" | "spray" | "planting" | "harvest" | "irrigation" | "wind";
  readonly level: AdviceLevel;
  readonly titleMn: string;
  /** One short line in plain words: what to do and when. */
  readonly summaryMn: string;
  /** Longer explanation shown only when the farmer opens the details. */
  readonly moreMn?: readonly string[];
  /** The forecast values the conclusion rests on. */
  readonly basisMn: readonly string[];
  /** What the rule cannot see; shown so nobody over-trusts it. */
  readonly unknownsMn: readonly string[];
  readonly windows: readonly TimeWindow[];
}

export interface FarmAdviceInput {
  readonly cropType: CropType;
  readonly maturity: CropMaturityObservation;
  /** Wheat only: the stage the farmer picked; absent = the usual one for the month. */
  readonly stage?: WheatStage;
}

const one = (value: number) => value.toFixed(1);
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

function upcoming(forecast: FarmForecast): readonly FarmDay[] {
  return forecast.days.filter((day) => !day.past);
}

function past(forecast: FarmForecast): readonly FarmDay[] {
  return forecast.days.filter((day) => day.past);
}

/** "12/7" style short date, for dates more than a week away. */
export function shortDateMn(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

const WEEKDAYS_MN = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"] as const;
const DAY_MS = 86_400_000;

/** The forecast's own "today" (Ulaanbaatar date): its first day that is not past. */
export function forecastToday(forecast: FarmForecast): string {
  return upcoming(forecast)[0]?.date ?? forecast.days[forecast.days.length - 1]?.date ?? "";
}

/**
 * How people say a day: "өнөөдөр", "маргааш", "нөгөөдөр", then the weekday
 * ("Пүрэв") within the week, "өчигдөр" for yesterday, else "12/7".
 */
export function relativeDayMn(date: string, today: string): string {
  const day = Date.parse(`${date}T00:00:00Z`);
  const base = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(day) || !Number.isFinite(base)) return date;
  const offset = Math.round((day - base) / DAY_MS);
  if (offset === 0) return "өнөөдөр";
  if (offset === 1) return "маргааш";
  if (offset === 2) return "нөгөөдөр";
  if (offset === -1) return "өчигдөр";
  if (offset > 2 && offset < 7) return WEEKDAYS_MN[new Date(day).getUTCDay()]!;
  return shortDateMn(date);
}

/** A list of days in plain words; more than three become "энэ 7 хоногт N өдөр". */
export function daysListMn(dates: readonly string[], today: string): string {
  if (dates.length > 3) return `энэ 7 хоногт ${dates.length} өдөр`;
  return dates.map((date) => relativeDayMn(date, today)).join(", ");
}

/** "маргааш 10–14 цаг" for an hour window, "маргааш" for a day window. */
export function windowMn(window: TimeWindow, today: string): string {
  const day = relativeDayMn(window.from.slice(0, 10), today);
  if (window.from.length <= 10) {
    return window.from === window.to ? day : `${day}–${relativeDayMn(window.to.slice(0, 10), today)}`;
  }
  const endHour = (Number(window.to.slice(11, 13)) + 1) % 24;
  return `${day} ${Number(window.from.slice(11, 13))}–${endHour} цаг`;
}

/** "маргаашаас", "өнөөдрөөс", "Пүрэв гарагаас": from a day, in plain words. */
export function fromDayMn(date: string, today: string): string {
  const day = relativeDayMn(date, today);
  if (day === "өнөөдөр") return "өнөөдрөөс";
  if (day === "маргааш") return "маргаашаас";
  if (day === "нөгөөдөр") return "нөгөөдрөөс";
  if ((WEEKDAYS_MN as readonly string[]).includes(day)) return `${day} гарагаас`;
  return `${day}-с`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The whole coming week has frozen soil: field work and irrigation do not apply. */
export function isOffSeason(forecast: FarmForecast): boolean {
  const temps = upcoming(forecast).map((day) => day.soilTemp6cmC).filter((value): value is number => value !== null);
  return temps.length > 0 && temps.every((value) => value < FARM_RULES.frozenSoilC);
}

function offSeasonAdvice(id: FarmAdvice["id"], titleMn: string, forecast: FarmForecast): FarmAdvice {
  const soil = upcoming(forecast).map((day) => day.soilTemp6cmC).filter((value): value is number => value !== null);
  return {
    id,
    level: "off-season",
    titleMn,
    summaryMn: "Хөрс хөлдүү — тариалангийн ажил хийх үе биш.",
    basisMn: [`6 см-ийн хөрсний дундаж температур ${one(Math.min(...soil))}…${one(Math.max(...soil))} °C (загвар)`],
    unknownsMn: [],
    windows: [],
  };
}

/**
 * Frost for the crop in the ground. With a wheat stage the limit is the
 * injury temperature for that stage (farm-season.ts); otherwise 0 °C.
 */
export function frostAdvice(forecast: FarmForecast, stage?: WheatStage): FarmAdvice {
  const days = upcoming(forecast);
  const injury = stage === undefined ? undefined : WHEAT_FROST_INJURY_C[stage];
  const avoidAt = injury ?? FARM_RULES.frost.avoidAtOrBelowC;
  const watchAt = avoidAt + (FARM_RULES.frost.watchAtOrBelowC - FARM_RULES.frost.avoidAtOrBelowC);
  const frost = days.filter((day) => day.minC <= avoidAt);
  const nearFrost = days.filter((day) => day.minC > avoidAt && day.minC <= watchAt);
  const today = forecastToday(forecast);
  const coldest = days.reduce((low, day) => (day.minC < low.minC ? day : low), days[0]!);
  const basisMn = [
    `Хамгийн хүйтэн шөнө: ${relativeDayMn(coldest.date, today)} (${shortDateMn(coldest.date)}), ${one(coldest.minC)} °C (2 м-ийн агаар)`,
    ...(injury === undefined ? [] : [`${WHEAT_STAGE_LABELS_MN[stage!]} үед ~2 цаг ${injury} °C хохирол учруулдаг (АНУ-ын их сургуулиудын өргөтгөлийн зөвлөмж; Монголд баталгаажаагүй)`]),
  ];
  const unknownsMn = ["Навч, хөрсний гадаргуу тунгалаг, салхигүй шөнө 2 м-ийн агаараас 2–4 °C хүйтэн байж болно.", "Хотгор, голын хөндийд хүйтэн агаар тогтож илүү хүйтэрнэ."];
  if (isOffSeason(forecast)) {
    const offSeason = offSeasonAdvice("frost", "Хяруу", forecast);
    return { ...offSeason, basisMn: [...basisMn, ...offSeason.basisMn] };
  }
  if (frost.length) {
    return {
      id: "frost", level: "avoid", titleMn: "Хяруу",
      summaryMn: injury === undefined
        ? `${capital(daysListMn(frost.map((day) => day.date), today))} хяруу орно. Ургамлаа хучаарай.`
        : `${capital(daysListMn(frost.map((day) => day.date), today))} хяруу таримлыг гэмтээж болно.`,
      moreMn: [
        `${avoidAt} °C ба түүнээс хүйтэн шөнө: ${frost.map((day) => `${relativeDayMn(day.date, today)} ${one(day.minC)} °C`).join(", ")}.`,
        ...(nearFrost.length ? [`${avoidAt}…${watchAt} °C: ${daysListMn(nearFrost.map((day) => day.date), today)}.`] : []),
        ...(injury === undefined ? [] : ["Хяруу орсноос 7 хоногийн дараа түрүү, үрийг шалгаж хохирлыг үнэлнэ."]),
      ],
      basisMn, unknownsMn,
      windows: [...frost, ...nearFrost].map((day) => ({ from: day.date, to: day.date })),
    };
  }
  if (nearFrost.length) {
    return {
      id: "frost", level: "watch", titleMn: "Хяруу",
      summaryMn: `${capital(daysListMn(nearFrost.map((day) => day.date), today))} шөнө ${avoidAt}…${watchAt}° хүйтэн, хяруу унаж магадгүй.`,
      moreMn: [`Агаар ${avoidAt} °C хүрэхгүй ч навч, газрын гадаргуу түүнээс хүйтэн байж болно.`],
      basisMn, unknownsMn,
      windows: nearFrost.map((day) => ({ from: day.date, to: day.date })),
    };
  }
  return {
    id: "frost", level: "good", titleMn: "Хяруу",
    summaryMn: injury === undefined ? "Энэ 7 хоногт хяруу орохгүй." : "Энэ 7 хоногт таримал гэмтээх хүйтэн алга.",
    basisMn, unknownsMn, windows: [],
  };
}

interface SprayHourCheck {
  readonly ok: boolean;
  readonly reason: string | null;
}

function isDaylight(hour: FarmHour, days: readonly FarmDay[]): boolean {
  const day = days.find((candidate) => hour.time.startsWith(candidate.date));
  return Boolean(day && hour.time >= day.sunrise && hour.time < day.sunset);
}

function checkSprayHour(hours: readonly FarmHour[], index: number): SprayHourCheck {
  const rules = FARM_RULES.spray;
  const hour = hours[index]!;
  const delta = deltaTC(hour.tempC, hour.humidityPercent);
  if (hour.tempC < rules.tempMinC) return { ok: false, reason: "хүйтэн" };
  if (hour.tempC > rules.tempMaxC) return { ok: false, reason: "хэт халуун" };
  if (hour.windMps < rules.windMinMps) return { ok: false, reason: "салхигүй" };
  if (hour.windMps > rules.windMaxMps || hour.gustMps > rules.gustMaxMps) return { ok: false, reason: "салхитай" };
  if (delta < rules.deltaTMinC || delta > rules.deltaTMaxC) return { ok: false, reason: delta > rules.deltaTMaxC ? "хэт хуурай" : "хэт чийглэг" };
  for (let after = 0; after <= rules.dryHoursAfter; after += 1) {
    if ((hours[index + after]?.rainMm ?? 0) > 0) return { ok: false, reason: "бороо" };
  }
  return { ok: true, reason: null };
}

export function sprayAdvice(forecast: FarmForecast): FarmAdvice {
  const titleMn = "Шүршлэг";
  if (isOffSeason(forecast)) return offSeasonAdvice("spray", titleMn, forecast);
  const hours = forecast.hours;
  const windows: TimeWindow[] = [];
  const reasons = new Map<string, number>();
  let runStart = -1;
  for (let index = 0; index <= hours.length; index += 1) {
    const hour = hours[index];
    // Night hours and the end of the list close a run without counting as a reason.
    const check: SprayHourCheck = hour && isDaylight(hour, forecast.days) ? checkSprayHour(hours, index) : { ok: false, reason: null };
    if (check.reason) reasons.set(check.reason, (reasons.get(check.reason) ?? 0) + 1);
    if (check.ok && runStart < 0) runStart = index;
    if (!check.ok && runStart >= 0) {
      if (index - runStart >= FARM_RULES.spray.minWindowHours) {
        windows.push({ from: hours[runStart]!.time, to: hours[index - 1]!.time });
      }
      runStart = -1;
    }
  }
  const basisMn = [
    "Цаг тутмын урьдчилсан төлөв, ирэх 72 цаг, зөвхөн өдрийн цагаар",
    "Шалгуур: салхи 3–15 км/ц, ширүүсэлт 7 м/с хүртэл, Delta T 2–8 °C, 5–28 °C, тухайн ба дараагийн 2 цагт бороогүй (GRDC удирдамж)",
  ];
  const unknownsMn = ["Бэлдмэлийн шошгон дээрх нөхцөл энэ шалгуураас давуу.", "Талбайн салхины хаалт, хөрш талбай, усны эх үүсвэрийн зай тооцоогүй."];
  const moreMn = ["Бордоо, хортон шавьж, хогийн ургамлын эм шүршихэд тохирох цаг."];
  const today = forecastToday(forecast);
  if (windows.length) {
    return {
      id: "spray", level: "good", titleMn,
      summaryMn: `${capital(windowMn(windows[0]!, today))} шүршиж болно.`,
      moreMn, basisMn, unknownsMn, windows,
    };
  }
  const top = [...reasons.entries()].sort((left, right) => right[1] - left[1]).slice(0, 2).map(([reason]) => reason);
  return {
    id: "spray", level: "avoid", titleMn,
    summaryMn: `3 хоногт шүршихгүй${top.length ? `: ${top.join(", ")}` : ""}.`,
    moreMn, basisMn, unknownsMn, windows: [],
  };
}

export function plantingAdvice(forecast: FarmForecast, input: FarmAdviceInput): FarmAdvice {
  const titleMn = "Тариалалт";
  const crop = CROP_RULES[input.cropType];
  if (crop.minSoilTempC === null) {
    return {
      id: "planting", level: "unknown", titleMn,
      summaryMn: "Хүлэмжийн доторх дулаанаас хамаарна.",
      basisMn: [], unknownsMn: ["Хүлэмжийн доторх температур, чийг"], windows: [],
    };
  }
  if (isOffSeason(forecast)) return offSeasonAdvice("planting", titleMn, forecast);
  const days = upcoming(forecast);
  const rules = FARM_RULES.planting;
  const minSoil = crop.minSoilTempC;
  const suitable = (day: FarmDay) => day.soilTemp6cmC !== null && day.soilTemp6cmC >= minSoil
    && day.rainMm <= rules.maxRainMm
    && !(crop.frostSensitive && day.minC <= FARM_RULES.frost.avoidAtOrBelowC);
  let start = -1;
  for (let index = 0; index + rules.warmDaysInARow <= days.length; index += 1) {
    if (days.slice(index, index + rules.warmDaysInARow).every(suitable)) {
      start = index;
      break;
    }
  }
  const soilValues = days.map((day) => day.soilTemp6cmC).filter((value): value is number => value !== null);
  const basisMn = [
    `${minSoil} °C ба түүнээс дулаан 6 см-ийн хөрс ${rules.warmDaysInARow} өдөр дараалан шаардлагатай (таримлын соёололтын доод хэм)`,
    soilValues.length ? `Ирэх 7 хоногийн 6 см-ийн хөрс: ${one(Math.min(...soilValues))}…${one(Math.max(...soilValues))} °C (загвар)` : "Хөрсний температурын загварын утга алга",
  ];
  const unknownsMn = ["Таны талбайн хөрсний бодит температур, чийг", "Үрийн сорт, гүн", "Хаврын сүүлчийн хяруу 7 хоногоос хойш тохиолдож болно"];
  if (start >= 0) {
    const first = days[start]!;
    return {
      id: "planting", level: "good", titleMn,
      summaryMn: `${capital(fromDayMn(first.date, forecastToday(forecast)))} тарьж болно.`,
      moreMn: [`Хөрс хангалттай дулаан, ${rules.warmDaysInARow} өдөр дараалан тохиромжтой.`],
      basisMn, unknownsMn, windows: [{ from: first.date, to: days[start + rules.warmDaysInARow - 1]!.date }],
    };
  }
  return {
    id: "planting", level: "avoid", titleMn,
    summaryMn: "Одоо тарихгүй — хөрс хүйтэн эсвэл хяруу, бороотой.",
    basisMn, unknownsMn, windows: [],
  };
}

export function harvestAdvice(forecast: FarmForecast, input: FarmAdviceInput): FarmAdvice {
  const titleMn = "Ургац хураалт";
  if (isOffSeason(forecast)) return offSeasonAdvice("harvest", titleMn, forecast);
  const rules = FARM_RULES.harvest;
  const all = forecast.days;
  const good = all.filter((day, index) => !day.past
    && day.rainMm <= rules.maxRainMm
    && (all[index - 1]?.rainMm ?? 0) <= rules.maxRainDayBeforeMm
    && day.gustMaxMps <= rules.maxGustMps);
  const basisMn = [`Шалгуур: тухайн өдөр ${rules.maxRainMm} мм-ээс бага бороо, өмнөх өдөр ${rules.maxRainDayBeforeMm} мм-ээс бага, ширүүсэлт ${rules.maxGustMps} м/с хүртэл`];
  const unknownsMn = input.maturity === "ready" ? ["Үр, булцууны чийг"] : ["Ургац боловсорсон эсэхийг та талбай дээр шалгана — цаг агаар үүнийг хэлж чадахгүй.", "Үр, булцууны чийг"];
  if (!good.length) {
    return { id: "harvest", level: "avoid", titleMn, summaryMn: "Энэ 7 хоногт хураах хуурай, салхигүй өдөр алга.", basisMn, unknownsMn, windows: [] };
  }
  return {
    id: "harvest", level: input.maturity === "ready" ? "good" : "watch", titleMn,
    summaryMn: `${capital(daysListMn(good.map((day) => day.date), forecastToday(forecast)))} хураахад тохиромжтой.${input.maturity === "ready" ? "" : " Гүйцсэнийг шалгаарай."}`,
    moreMn: [`Хуурай, салхи багатай өдрүүд: ${good.map((day) => relativeDayMn(day.date, forecastToday(forecast))).join(", ")}.`],
    basisMn, unknownsMn, windows: good.map((day) => ({ from: day.date, to: day.date })),
  };
}

export function irrigationAdvice(forecast: FarmForecast, stage?: WheatStage): FarmAdvice {
  const titleMn = "Усалгаа";
  if (isOffSeason(forecast)) return offSeasonAdvice("irrigation", titleMn, forecast);
  const before = past(forecast);
  const next3 = upcoming(forecast).slice(0, 3);
  const rainPast = sum(before.map((day) => day.rainMm));
  const et0Past = sum(before.map((day) => day.et0Mm));
  const rainSoon = sum(next3.map((day) => day.rainMm));
  const deficit = et0Past - rainPast;
  const moisture = upcoming(forecast)[0]?.soilMoisture9to27 ?? null;
  const basisMn = [
    `Өнгөрсөн ${before.length} хоног: бороо ${one(rainPast)} мм, ууршилт (ET₀) ${one(et0Past)} мм → зөрүү ${one(deficit)} мм`,
    `Ирэх 3 өдрийн бороо: ${one(rainSoon)} мм`,
    moisture === null ? "Загварын хөрсний чийг алга" : `Загварын хөрсний чийг 9–27 см: ${Math.round(moisture * 100)}% (эзлэхүүнээр)`,
  ];
  // Alberta Agriculture (Agdex 112/561-2): spring wheat loses most from water shortage at flowering.
  const stageLine = stage === "flowering" || stage === "heading"
    ? ["Цэцэглэлтийн үед ус дутвал цэцэг унаж, ургац хамгийн их буурдаг."]
    : [];
  const unknownsMn = ["Таны хөрсний төрөл, ус барих чадвар", "Таримлын үе шатны ус хэрэглээ (ET₀ нь богино өвсний жишиг)", "Талбайн бодит хөрсний чийг — гараараа эсвэл мэдрэгчээр шалгаарай"];
  if (rainSoon >= FARM_RULES.irrigation.rainSoonMm) {
    return { id: "irrigation", level: "watch", titleMn, summaryMn: "Бороо орно — услахаа түр хүлээгээрэй.", moreMn: [...stageLine, `Ирэх 3 өдөрт ${one(rainSoon)} мм бороо орох төлөвтэй. Бороо орсны дараа хөрсөө шалгаарай.`], basisMn, unknownsMn, windows: [] };
  }
  if (deficit >= FARM_RULES.irrigation.deficitWatchMm) {
    return { id: "irrigation", level: "watch", titleMn, summaryMn: "Хөрс хатаж байна — шалгаад услаарай.", moreMn: [...stageLine, `Сүүлийн 7 хоногт ууршилт бороогоос ${one(deficit)} мм илүү байсан.`], basisMn, unknownsMn, windows: [] };
  }
  return { id: "irrigation", level: "good", titleMn, summaryMn: "Одоохондоо услах шаардлагагүй.", moreMn: [...stageLine, "Сүүлийн 7 хоногийн бороо ууршилтыг ойролцоо нөхсөн."], basisMn, unknownsMn, windows: [] };
}

/** `cropType` wheat: a grain field cannot be covered, so no "cover it" line. */
export function windHailAdvice(forecast: FarmForecast, cropType?: CropType): FarmAdvice {
  const days = upcoming(forecast);
  const hailSeason = isHailSeason(forecastToday(forecast));
  // Outside May–September hail is not a risk worth a line, and saying "no hail" in winter only confuses.
  const titleMn = hailSeason ? "Салхи, мөндөр" : "Салхи";
  const windy = days.filter((day) => day.gustMaxMps >= FARM_RULES.wind.damagingGustMps);
  const hail = hailSeason ? days.filter((day) => FARM_RULES.hailWeatherCodes.includes(day.weatherCode)) : [];
  const strongest = days.reduce((high, day) => (day.gustMaxMps > high.gustMaxMps ? day : high), days[0]!);
  const today = forecastToday(forecast);
  const basisMn = [`Хамгийн хүчтэй ширүүсэлт: ${relativeDayMn(strongest.date, today)}, ${one(strongest.gustMaxMps)} м/с`];
  const unknownsMn = [
    ...(hailSeason ? ["Мөндрийг загвар зөвхөн «мөндөртэй аадар» кодоор илэрхийлдэг — байршил, хэмжээг найдвартай таамаглахгүй."] : []),
    `${FARM_RULES.wind.damagingGustMps} м/с нь Tsag-uur-ийн дотоод босго, албан ёсны сэрэмжлүүлэг биш.`,
  ];
  const summary: string[] = [];
  if (windy.length) summary.push(`${capital(daysListMn(windy.map((day) => day.date), today))} хүчтэй салхи`);
  if (hail.length) summary.push(`${windy.length ? daysListMn(hail.map((day) => day.date), today) : capital(daysListMn(hail.map((day) => day.date), today))} мөндөр орж магадгүй`);
  return {
    id: "wind",
    level: windy.length ? "avoid" : hail.length ? "watch" : "good",
    titleMn,
    summaryMn: summary.length
      ? `${summary.join(", ")}.${cropType === "wheat" ? "" : " Хучлага, хүлэмжээ бэхлээрэй."}`
      : hailSeason ? "Хүчтэй салхи, мөндөр орохгүй." : "Хүчтэй салхи орохгүй.",
    moreMn: windy.length ? [`${FARM_RULES.wind.damagingGustMps} м/с-ээс хүчтэй ширүүсэлт: ${windy.map((day) => `${relativeDayMn(day.date, today)} ${one(day.gustMaxMps)} м/с`).join(", ")}.`] : undefined,
    basisMn, unknownsMn,
    windows: [...windy, ...hail].map((day) => ({ from: day.date, to: day.date })),
  };
}

function winterAdvice(forecast: FarmForecast, cropType: CropType): FarmAdvice {
  const today = forecastToday(forecast);
  const months = monthsUntilSowing(today);
  const soil = upcoming(forecast).map((day) => day.soilTemp6cmC).filter((value): value is number => value !== null);
  const coldest = upcoming(forecast).reduce((low, day) => (day.minC < low.minC ? day : low));
  const greenhouse = cropType === "greenhouse-vegetables";
  return {
    id: "season",
    level: "off-season",
    titleMn: "Өвөл",
    summaryMn: greenhouse
      ? "Гадаа талбайн ажил амарна. Хүлэмжийн дулааныг анхаараарай."
      : `Талбай амарна. Тариалалт ихэвчлэн 5-р сард, ~${months} сарын дараа.`,
    moreMn: [
      // World Bank 1995 (13882-MOG); NAMEM spring sowing advisories.
      "Улаанбуудайг ихэвчлэн 5-р сард тарьж, 9-р сард хураадаг.",
      "ЦУОШГ хавар бүр хөрс гэсэх хугацаа, тариалалтын үеийн хөрсний чийгийн урьдчилсан мэдээ, тариалалтын зөвлөмж гаргадаг (tsag-agaar.gov.mn). 4-р сард шалгаарай.",
      "ЦУОШГ-ын 2023 оны зөвлөмжөөр чийг хангалттай талбайд үрийг 5–6 см, чийг дутуу талбайд 7–8 см гүнд тарина.",
      "Хөрс гэсэж, дулаарахад энд тариалалт, хяруу, усалгааны зөвлөмж гарч эхэлнэ.",
    ],
    basisMn: [
      ...(soil.length ? [`6 см-ийн хөрсний дундаж температур ${one(Math.min(...soil))}…${one(Math.max(...soil))} °C (загвар)`] : []),
      `Хамгийн хүйтэн шөнө: ${relativeDayMn(coldest.date, today)}, ${one(coldest.minC)} °C`,
    ],
    unknownsMn: ["Тариалалтын яг хугацааг тухайн жилийн хөрсний дулаан, чийг шийднэ."],
    windows: [],
  };
}

function stageAdvice(stage: WheatStage, picked: boolean): FarmAdvice {
  return {
    id: "stage",
    level: "info",
    titleMn: `${WHEAT_STAGE_LABELS_MN[stage]}${picked ? "" : " (ихэвчлэн)"}`,
    summaryMn: WHEAT_STAGE_FOCUS_MN[stage],
    moreMn: picked ? undefined : ["Энэ сард улаанбуудай ихэвчлэн энэ үедээ байдаг. Үе шатаа сонговол зөвлөмж таны талбайд илүү таарна."],
    basisMn: [],
    unknownsMn: [],
    windows: [],
  };
}

/** Wheat: only the cards that matter at this stage, the stage itself first. */
function wheatAdvice(forecast: FarmForecast, input: FarmAdviceInput): readonly FarmAdvice[] {
  const stage = input.stage ?? usualWheatStage(forecastToday(forecast));
  const head = stageAdvice(stage, input.stage !== undefined);
  const wind = windHailAdvice(forecast, "wheat");
  if (stage === "not-sown") return [head, plantingAdvice(forecast, input), wind];
  if (stage === "harvested") return [head, wind];
  const harvestInput = { ...input, maturity: stage === "ripe" ? "ready" as const : input.maturity };
  if (stage === "ripe") return [head, harvestAdvice(forecast, harvestInput), wind];
  return [
    head,
    frostAdvice(forecast, stage),
    wind,
    sprayAdvice(forecast),
    irrigationAdvice(forecast, stage),
    ...(stage === "grain-fill" ? [harvestAdvice(forecast, harvestInput)] : []),
  ];
}

export function buildFarmAdvice(forecast: FarmForecast, input: FarmAdviceInput): readonly FarmAdvice[] {
  if (!upcoming(forecast).length) return [];
  const today = forecastToday(forecast);
  const resting = input.cropType === "wheat" && !hasGrowingCrop(input.stage ?? usualWheatStage(today)) && input.stage !== "ripe";
  // Frozen soil, or a winter month with nothing in the ground: one honest
  // card instead of five "not now" ones. Wind only when it is damaging.
  if (isOffSeason(forecast) || (isWinterMonth(today) && (input.cropType !== "wheat" || resting))) {
    const wind = windHailAdvice(forecast, input.cropType);
    return [winterAdvice(forecast, input.cropType), ...(wind.level === "avoid" ? [wind] : [])];
  }
  if (input.cropType === "wheat") return wheatAdvice(forecast, input);
  return [
    frostAdvice(forecast),
    windHailAdvice(forecast, input.cropType),
    sprayAdvice(forecast),
    irrigationAdvice(forecast),
    plantingAdvice(forecast, input),
    harvestAdvice(forecast, input),
  ];
}
