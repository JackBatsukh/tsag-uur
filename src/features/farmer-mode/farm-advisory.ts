import { CROP_RULES, deltaTC, FARM_RULES } from "./farm-rules.ts";
import type { FarmDay, FarmForecast, FarmHour } from "./farm-forecast.ts";
import type { CropMaturityObservation, CropType } from "./types.ts";

/** good: go ahead · watch: check first · avoid: not now · off-season: frozen soil · unknown: not enough data. */
export type AdviceLevel = "good" | "watch" | "avoid" | "off-season" | "unknown";

export interface TimeWindow {
  readonly from: string;
  readonly to: string;
}

export interface FarmAdvice {
  readonly id: "season" | "frost" | "spray" | "planting" | "harvest" | "irrigation" | "wind";
  readonly level: AdviceLevel;
  readonly titleMn: string;
  readonly summaryMn: string;
  /** The forecast values the conclusion rests on. */
  readonly basisMn: readonly string[];
  /** What the rule cannot see; shown so nobody over-trusts it. */
  readonly unknownsMn: readonly string[];
  readonly windows: readonly TimeWindow[];
}

export interface FarmAdviceInput {
  readonly cropType: CropType;
  readonly maturity: CropMaturityObservation;
}

const one = (value: number) => value.toFixed(1);
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

function upcoming(forecast: FarmForecast): readonly FarmDay[] {
  return forecast.days.filter((day) => !day.past);
}

function past(forecast: FarmForecast): readonly FarmDay[] {
  return forecast.days.filter((day) => day.past);
}

/** "12-07" style short date for lists. */
export function shortDateMn(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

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
    summaryMn: "Хөрс хөлдүү байна — энэ долоо хоногт тариалангийн ажлын улирал биш.",
    basisMn: [`6 см-ийн хөрсний дундаж температур ${one(Math.min(...soil))}…${one(Math.max(...soil))} °C (загвар)`],
    unknownsMn: [],
    windows: [],
  };
}

export function frostAdvice(forecast: FarmForecast): FarmAdvice {
  const days = upcoming(forecast);
  const frost = days.filter((day) => day.minC <= FARM_RULES.frost.avoidAtOrBelowC);
  const nearFrost = days.filter((day) => day.minC > FARM_RULES.frost.avoidAtOrBelowC && day.minC <= FARM_RULES.frost.watchAtOrBelowC);
  const coldest = days.reduce((low, day) => (day.minC < low.minC ? day : low), days[0]!);
  const basisMn = [`Хамгийн хүйтэн шөнө: ${shortDateMn(coldest.date)}, ${one(coldest.minC)} °C (2 м-ийн агаар)`];
  const unknownsMn = ["Навч, хөрсний гадаргуу тунгалаг, салхигүй шөнө 2 м-ийн агаараас 2–4 °C хүйтэн байж болно.", "Хотгор, голын хөндийд хүйтэн агаар тогтож илүү хүйтэрнэ."];
  if (isOffSeason(forecast)) {
    const offSeason = offSeasonAdvice("frost", "Хяруу", forecast);
    return { ...offSeason, basisMn: [...basisMn, ...offSeason.basisMn] };
  }
  if (frost.length) {
    return {
      id: "frost", level: "avoid", titleMn: "Хяруу",
      summaryMn: `${frost.length} шөнө 0 °C буюу түүнээс хүйтэн: ${frost.map((day) => shortDateMn(day.date)).join(", ")}.${nearFrost.length ? ` Мөн ${nearFrost.map((day) => shortDateMn(day.date)).join(", ")}-нд 0–2 °C.` : ""} Мэдрэг ургамлыг хамгаалаарай.`,
      basisMn, unknownsMn,
      windows: [...frost, ...nearFrost].map((day) => ({ from: day.date, to: day.date })),
    };
  }
  if (nearFrost.length) {
    return {
      id: "frost", level: "watch", titleMn: "Хяруу",
      summaryMn: `${nearFrost.map((day) => shortDateMn(day.date)).join(", ")}-нд 0–2 °C хүртэл хүйтэрнэ — газрын гадаргуу дээр хяруу унаж болно.`,
      basisMn, unknownsMn,
      windows: nearFrost.map((day) => ({ from: day.date, to: day.date })),
    };
  }
  return { id: "frost", level: "good", titleMn: "Хяруу", summaryMn: "Ирэх 7 хоногт хяруу унах төлөв алга.", basisMn, unknownsMn, windows: [] };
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
  if (hour.windMps < rules.windMinMps) return { ok: false, reason: "салхигүй (дусал агаарт тогтоно)" };
  if (hour.windMps > rules.windMaxMps || hour.gustMps > rules.gustMaxMps) return { ok: false, reason: "салхитай (шүршлэг хийсэнэ)" };
  if (delta < rules.deltaTMinC || delta > rules.deltaTMaxC) return { ok: false, reason: delta > rules.deltaTMaxC ? "хуурай (дусал ууршина)" : "хэт чийглэг" };
  for (let after = 0; after <= rules.dryHoursAfter; after += 1) {
    if ((hours[index + after]?.rainMm ?? 0) > 0) return { ok: false, reason: "бороо" };
  }
  return { ok: true, reason: null };
}

export function sprayAdvice(forecast: FarmForecast): FarmAdvice {
  const titleMn = "Шүршлэг (бордоо, хортон шавьжийн эм)";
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
  if (windows.length) {
    return {
      id: "spray", level: "good", titleMn,
      summaryMn: `${windows.length} тохиромжтой цонх олдлоо. Эхнийх нь ${shortDateMn(windows[0]!.from.slice(0, 10))} ${windows[0]!.from.slice(11, 16)}-аас.`,
      basisMn, unknownsMn, windows,
    };
  }
  const top = [...reasons.entries()].sort((left, right) => right[1] - left[1]).slice(0, 2).map(([reason]) => reason);
  return {
    id: "spray", level: "avoid", titleMn,
    summaryMn: `Ирэх 72 цагт тохиромжтой цонх алга${top.length ? ` — голчлон ${top.join(", ")}` : ""}.`,
    basisMn, unknownsMn, windows: [],
  };
}

export function plantingAdvice(forecast: FarmForecast, input: FarmAdviceInput): FarmAdvice {
  const titleMn = "Тариалалт";
  const crop = CROP_RULES[input.cropType];
  if (crop.minSoilTempC === null) {
    return {
      id: "planting", level: "unknown", titleMn,
      summaryMn: "Хүлэмжийн тариалалт гаднах хөрсөөс бус хүлэмжийн доторх нөхцөлөөс хамаарна.",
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
      summaryMn: `${shortDateMn(first.date)}-аас хөрс хангалттай дулаан, ${rules.warmDaysInARow} өдөр дараалан тохиромжтой.`,
      basisMn, unknownsMn, windows: [{ from: first.date, to: days[start + rules.warmDaysInARow - 1]!.date }],
    };
  }
  return {
    id: "planting", level: "avoid", titleMn,
    summaryMn: "Ирэх 7 хоногт хөрс хангалттай дулаарахгүй эсвэл хяруу, их бороотой.",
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
    return { id: "harvest", level: "avoid", titleMn, summaryMn: "Ирэх 7 хоногт хуурай, тайван өдөр алга.", basisMn, unknownsMn, windows: [] };
  }
  return {
    id: "harvest", level: input.maturity === "ready" ? "good" : "watch", titleMn,
    summaryMn: `Хуурай, тайван өдрүүд: ${good.map((day) => shortDateMn(day.date)).join(", ")}.${input.maturity === "ready" ? "" : " Боловсролтоо шалгаарай."}`,
    basisMn, unknownsMn, windows: good.map((day) => ({ from: day.date, to: day.date })),
  };
}

export function irrigationAdvice(forecast: FarmForecast): FarmAdvice {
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
  const unknownsMn = ["Таны хөрсний төрөл, ус барих чадвар", "Таримлын үе шатны ус хэрэглээ (ET₀ нь богино өвсний жишиг)", "Талбайн бодит хөрсний чийг — гараараа эсвэл мэдрэгчээр шалгаарай"];
  if (rainSoon >= FARM_RULES.irrigation.rainSoonMm) {
    return { id: "irrigation", level: "watch", titleMn, summaryMn: `Ирэх 3 өдөрт ${one(rainSoon)} мм бороо орох төлөвтэй — услахаасаа өмнө хүлээгээд хөрсөө шалгаарай.`, basisMn, unknownsMn, windows: [] };
  }
  if (deficit >= FARM_RULES.irrigation.deficitWatchMm) {
    return { id: "irrigation", level: "watch", titleMn, summaryMn: `Сүүлийн долоо хоногт ууршилт бороогоос ${one(deficit)} мм илүү — хөрс хатаж болзошгүй, шалгаад шаардлагатай бол услаарай.`, basisMn, unknownsMn, windows: [] };
  }
  return { id: "irrigation", level: "good", titleMn, summaryMn: "Сүүлийн долоо хоногийн бороо ууршилтыг ойролцоо нөхсөн; яаралтай услах шаардлага харагдахгүй.", basisMn, unknownsMn, windows: [] };
}

export function windHailAdvice(forecast: FarmForecast): FarmAdvice {
  const titleMn = "Хүчтэй салхи, мөндөр";
  const days = upcoming(forecast);
  const windy = days.filter((day) => day.gustMaxMps >= FARM_RULES.wind.damagingGustMps);
  const hail = days.filter((day) => FARM_RULES.hailWeatherCodes.includes(day.weatherCode));
  const strongest = days.reduce((high, day) => (day.gustMaxMps > high.gustMaxMps ? day : high), days[0]!);
  const basisMn = [`Хамгийн хүчтэй ширүүсэлт: ${shortDateMn(strongest.date)}, ${one(strongest.gustMaxMps)} м/с`];
  const unknownsMn = ["Мөндрийг загвар зөвхөн «мөндөртэй аадар» кодоор илэрхийлдэг — байршил, хэмжээг найдвартай таамаглахгүй.", `${FARM_RULES.wind.damagingGustMps} м/с нь Tsag-uur-ийн дотоод босго, албан ёсны сэрэмжлүүлэг биш.`];
  const summary: string[] = [];
  if (windy.length) summary.push(`${windy.map((day) => shortDateMn(day.date)).join(", ")}-нд ${FARM_RULES.wind.damagingGustMps} м/с-ээс хүчтэй ширүүсэлт`);
  if (hail.length) summary.push(`${hail.map((day) => shortDateMn(day.date)).join(", ")}-нд мөндөртэй аадрын дохио`);
  return {
    id: "wind",
    level: windy.length ? "avoid" : hail.length ? "watch" : "good",
    titleMn,
    summaryMn: summary.length ? `${summary.join("; ")}. Хучлага, хүлэмжээ бэхлээрэй.` : "Ирэх 7 хоногт хор хохиролтой салхи, мөндрийн дохио алга.",
    basisMn, unknownsMn,
    windows: [...windy, ...hail].map((day) => ({ from: day.date, to: day.date })),
  };
}

export function buildFarmAdvice(forecast: FarmForecast, input: FarmAdviceInput): readonly FarmAdvice[] {
  if (!upcoming(forecast).length) return [];
  // Frozen soil: one honest card instead of five identical "off-season" ones;
  // wind still matters for greenhouses and covers.
  if (isOffSeason(forecast)) {
    const coldest = upcoming(forecast).reduce((low, day) => (day.minC < low.minC ? day : low));
    const season = offSeasonAdvice("season", "Улирал", forecast);
    return [
      {
        ...season,
        summaryMn: `${season.summaryMn} Хяруу, шүршлэг, тариалалт, усалгаа, хураалтын зөвлөмж хөрс гэсэхэд гарна.`,
        basisMn: [...season.basisMn, `Хамгийн хүйтэн шөнө: ${shortDateMn(coldest.date)}, ${one(coldest.minC)} °C`],
      },
      windHailAdvice(forecast),
    ];
  }
  return [
    frostAdvice(forecast),
    windHailAdvice(forecast),
    sprayAdvice(forecast),
    irrigationAdvice(forecast),
    plantingAdvice(forecast, input),
    harvestAdvice(forecast, input),
  ];
}
