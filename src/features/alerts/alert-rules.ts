/**
 * Bad-weather alert rules for push notifications and the in-app banner.
 *
 * Every threshold lives in ALERT_THRESHOLDS below with its reasoning. They
 * are model-based checks over the next ALERT_WINDOW_HOURS of the Open-Meteo
 * forecast, not official warnings: the national service (NAMEM, tsag-agaar.gov.mn)
 * issues those. Values follow common road-weather and agro-meteorology
 * practice and the forecast resolution (~10–25 km); none are validated
 * against Mongolian warning criteria. Change numbers here, keep
 * `tests/alert-rules.test.ts` passing.
 */

export interface AlertHour {
  readonly time: string;
  readonly temperatureC: number;
  readonly apparentTemperatureC: number;
  readonly precipitationMm: number;
  /** Liquid part of the precipitation. */
  readonly rainMm: number;
  readonly snowfallCm: number;
  readonly weatherCode: number;
  readonly windSpeedMps: number;
  readonly windGustMps: number;
  /** null when the model has no visibility for this point. */
  readonly visibilityM: number | null;
  /** CAMS surface dust, µg/m³; null when the air-quality request failed. */
  readonly dustUgM3: number | null;
}

export type AlertGroup = "road" | "herder" | "farmer";

export type AlertType =
  | "road-snow"
  | "road-ice"
  | "road-fog"
  | "road-dust"
  | "road-wind"
  | "herder-blizzard"
  | "herder-cold"
  | "herder-cold-snap"
  | "herder-wind"
  /** Not weather: sent when a herder reports animals missing nearby. */
  | "herder-lost-livestock"
  | "farm-frost"
  | "farm-hail"
  | "farm-heavy-rain"
  | "farm-wind";

export const ALERT_WINDOW_HOURS = 24;

export const ALERT_THRESHOLDS = {
  road: {
    /** Snow that settles on roads: per hour, or in total over the window. */
    snowCmPerHour: 0.5,
    snowCmTotal: 3,
    /**
     * Liquid rain between these air temperatures can freeze on the road.
     * Far below freezing the model's trace "rain" is noise, not glaze.
     */
    iceRainMinC: -6,
    iceRainMaxC: 0.5,
    iceRainMinMm: 0.2,
    /** WMO codes for freezing drizzle and freezing rain. */
    freezingCodes: [56, 57, 66, 67],
    /** Fog: visibility under 1 km is the usual "dense fog" road threshold. */
    fogVisibilityM: 1_000,
    fogCodes: [45, 48],
    /** One foggy model hour is often noise; require this many. */
    fogMinHours: 2,
    /** Dust: CAMS surface dust in a Gobi dust event runs into the thousands. */
    dustUgM3: 500,
    /** Gusts that push high vehicles and blow snow or sand across roads. */
    gustMps: 15,
  },
  herder: {
    /** Blizzard: falling snow together with strong wind. */
    blizzardSnowCmPerHour: 0.2,
    blizzardWindMps: 10,
    blizzardGustMps: 15,
    /** Severe cold for animals outdoors (air temperature). */
    coldC: -35,
    /**
     * Cold snap: the temperature at least this much lower than at the same
     * hour a day earlier. Comparing same hours keeps the normal day–night
     * swing (often 15 °C in the Gobi) from counting.
     */
    coldSnapDropC: 10,
    /** Damaging wind for gers, shelters and herds. */
    gustMps: 18,
  },
  farmer: {
    /** Air frost at 2 m; ground frost comes earlier, so 0 °C is already late. */
    frostC: 0,
    /** Frost only matters in the growing season (local months, 1–12). */
    seasonStartMonth: 5,
    seasonEndMonth: 9,
    /** WMO thunderstorm-with-hail codes. Only a model signal. */
    hailCodes: [96, 99],
    /** Heavy rain: a downpour in one hour, or the 24 h total. */
    rainMmPerHour: 10,
    rainMmTotal: 25,
    /** Lodging and greenhouse damage. */
    gustMps: 15,
  },
} as const;

export const ALERT_DEFINITIONS: Readonly<Record<AlertType, { readonly group: AlertGroup; readonly labelMn: string }>> = {
  "road-snow": { group: "road", labelMn: "Цас орж зам хальтиргаатай" },
  "road-ice": { group: "road", labelMn: "Зам мөстөх" },
  "road-fog": { group: "road", labelMn: "Өтгөн манан" },
  "road-dust": { group: "road", labelMn: "Шороон шуурга" },
  "road-wind": { group: "road", labelMn: "Хүчтэй салхи (зам)" },
  "herder-blizzard": { group: "herder", labelMn: "Цасан шуурга" },
  "herder-cold": { group: "herder", labelMn: "Хахир хүйтэн" },
  "herder-cold-snap": { group: "herder", labelMn: "Огцом хүйтрэлт" },
  "herder-wind": { group: "herder", labelMn: "Хүчтэй салхи" },
  "herder-lost-livestock": { group: "herder", labelMn: "Ойр хавьд мал алга болсон" },
  "farm-frost": { group: "farmer", labelMn: "Хяруу" },
  "farm-hail": { group: "farmer", labelMn: "Мөндөр" },
  "farm-heavy-rain": { group: "farmer", labelMn: "Аадар бороо" },
  "farm-wind": { group: "farmer", labelMn: "Хүчтэй салхи (тариа)" },
};

export const ALERT_GROUP_LABELS_MN: Readonly<Record<AlertGroup, string>> = {
  road: "Жолооч, зам",
  herder: "Малчин",
  farmer: "Тариаланч",
};

export const ALERT_TYPES = Object.keys(ALERT_DEFINITIONS) as readonly AlertType[];

export function alertTypesFor(group: AlertGroup): readonly AlertType[] {
  return ALERT_TYPES.filter((type) => ALERT_DEFINITIONS[type].group === group);
}

export function isAlertType(value: unknown): value is AlertType {
  return typeof value === "string" && value in ALERT_DEFINITIONS;
}

export interface WeatherAlert {
  readonly type: AlertType;
  readonly titleMn: string;
  readonly detailMn: string;
  readonly startTime: string;
  readonly endTime: string;
}

const UB_OFFSET_MS = 8 * 60 * 60 * 1_000;

/** "12/8 14:00" in Ulaanbaatar time. */
export function formatAlertTime(iso: string): string {
  const local = new Date(Date.parse(iso) + UB_OFFSET_MS);
  return `${local.getUTCMonth() + 1}/${local.getUTCDate()} ${String(local.getUTCHours()).padStart(2, "0")}:00`;
}

function localMonth(iso: string): number {
  return new Date(Date.parse(iso) + UB_OFFSET_MS).getUTCMonth() + 1;
}

function round(value: number, digits = 1): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** The forecast hours from `now` (the current hour included) for the alert window. */
export function upcomingHours(hours: readonly AlertHour[], now: number): readonly AlertHour[] {
  const currentHour = now - (now % 3_600_000);
  return hours.filter((hour) => Date.parse(hour.time) >= currentHour).slice(0, ALERT_WINDOW_HOURS);
}

function span(hours: readonly AlertHour[], match: (hour: AlertHour) => boolean): { first: AlertHour; last: AlertHour; matched: AlertHour[] } | null {
  const matched = hours.filter(match);
  return matched.length ? { first: matched[0]!, last: matched[matched.length - 1]!, matched } : null;
}

function alert(type: AlertType, detailMn: string, first: AlertHour, last: AlertHour): WeatherAlert {
  return {
    type,
    titleMn: ALERT_DEFINITIONS[type].labelMn,
    detailMn: `${detailMn} (${formatAlertTime(first.time)}-аас)`,
    startTime: first.time,
    endTime: last.time,
  };
}

const maxOf = (hours: readonly AlertHour[], pick: (hour: AlertHour) => number) => Math.max(...hours.map(pick));
const sumOf = (hours: readonly AlertHour[], pick: (hour: AlertHour) => number) => hours.reduce((sum, hour) => sum + pick(hour), 0);

/**
 * Every alert the next ALERT_WINDOW_HOURS trigger, in ALERT_TYPES order.
 * `allHours` should include the past 24 h, which the cold-snap rule compares
 * against.
 */
export function evaluateAlerts(allHours: readonly AlertHour[], now: number): readonly WeatherAlert[] {
  const hours = upcomingHours(allHours, now);
  if (hours.length === 0) return [];
  const road = ALERT_THRESHOLDS.road;
  const herder = ALERT_THRESHOLDS.herder;
  const farmer = ALERT_THRESHOLDS.farmer;
  const alerts: WeatherAlert[] = [];

  const snowTotal = sumOf(hours, (hour) => hour.snowfallCm);
  const snow = span(hours, (hour) => hour.snowfallCm >= road.snowCmPerHour);
  const anySnow = span(hours, (hour) => hour.snowfallCm > 0);
  if ((snow || snowTotal >= road.snowCmTotal) && anySnow) {
    const { first, last } = snow ?? anySnow;
    alerts.push(alert("road-snow", `${round(snowTotal)} см цас орох төлөвтэй`, first, last));
  }

  const ice = span(hours, (hour) => (road.freezingCodes as readonly number[]).includes(hour.weatherCode)
    || (hour.rainMm >= road.iceRainMinMm && hour.temperatureC >= road.iceRainMinC && hour.temperatureC <= road.iceRainMaxC));
  if (ice) alerts.push(alert("road-ice", "Хүйтэн бороо, зам мөстөх магадлалтай", ice.first, ice.last));

  const fog = span(hours, (hour) => (road.fogCodes as readonly number[]).includes(hour.weatherCode)
    || (hour.visibilityM !== null && hour.visibilityM < road.fogVisibilityM));
  if (fog && fog.matched.length >= road.fogMinHours) {
    const known = fog.matched.filter((hour) => hour.visibilityM !== null);
    const lowest = known.length ? Math.min(...known.map((hour) => hour.visibilityM!)) : null;
    alerts.push(alert("road-fog", lowest !== null ? `Үзэгдэх орчин ~${Math.max(50, Math.round(lowest / 50) * 50)} м хүртэл` : "Манан татах төлөвтэй", fog.first, fog.last));
  }

  const dust = span(hours, (hour) => hour.dustUgM3 !== null && hour.dustUgM3 >= road.dustUgM3);
  if (dust) alerts.push(alert("road-dust", `Агаар дахь тоос ~${Math.round(maxOf(dust.matched, (hour) => hour.dustUgM3 ?? 0))} мкг/м³ (CAMS загвар)`, dust.first, dust.last));

  const roadWind = span(hours, (hour) => hour.windGustMps >= road.gustMps);
  if (roadWind) alerts.push(alert("road-wind", `Салхи ${round(maxOf(roadWind.matched, (hour) => hour.windGustMps), 0)} м/с хүртэл шуурна`, roadWind.first, roadWind.last));

  const blizzard = span(hours, (hour) => hour.snowfallCm >= herder.blizzardSnowCmPerHour
    && (hour.windSpeedMps >= herder.blizzardWindMps || hour.windGustMps >= herder.blizzardGustMps));
  if (blizzard) alerts.push(alert("herder-blizzard", `Цас орж, салхи ${round(maxOf(blizzard.matched, (hour) => hour.windGustMps), 0)} м/с хүртэл`, blizzard.first, blizzard.last));

  const cold = span(hours, (hour) => hour.temperatureC <= herder.coldC);
  if (cold) alerts.push(alert("herder-cold", `${round(Math.min(...cold.matched.map((hour) => hour.temperatureC)), 0)} °C хүртэл хүйтэрнэ`, cold.first, cold.last));

  const byTime = new Map(allHours.map((hour) => [Date.parse(hour.time), hour.temperatureC]));
  const snapDrop = (hour: AlertHour) => {
    const dayBefore = byTime.get(Date.parse(hour.time) - 24 * 3_600_000);
    return dayBefore === undefined ? 0 : dayBefore - hour.temperatureC;
  };
  const snap = span(hours, (hour) => snapDrop(hour) >= herder.coldSnapDropC);
  if (snap) {
    alerts.push(alert("herder-cold-snap", `Өчигдрийн энэ цагаас ${round(Math.max(...snap.matched.map(snapDrop)), 0)} °C-аар хүйтэн`, snap.first, snap.last));
  }

  const herderWind = span(hours, (hour) => hour.windGustMps >= herder.gustMps);
  if (herderWind) alerts.push(alert("herder-wind", `Салхи ${round(maxOf(herderWind.matched, (hour) => hour.windGustMps), 0)} м/с хүртэл шуурна`, herderWind.first, herderWind.last));

  const frost = span(hours, (hour) => {
    const month = localMonth(hour.time);
    return month >= farmer.seasonStartMonth && month <= farmer.seasonEndMonth && hour.temperatureC <= farmer.frostC;
  });
  if (frost) alerts.push(alert("farm-frost", `${round(Math.min(...frost.matched.map((hour) => hour.temperatureC)))} °C хүртэл хүйтэрнэ`, frost.first, frost.last));

  const hail = span(hours, (hour) => (farmer.hailCodes as readonly number[]).includes(hour.weatherCode));
  if (hail) alerts.push(alert("farm-hail", "Мөндөртэй аянга (загварын дохио, найдвар бага)", hail.first, hail.last));

  const rainTotal = sumOf(hours, (hour) => hour.precipitationMm);
  const downpour = span(hours, (hour) => hour.precipitationMm >= farmer.rainMmPerHour);
  const anyRain = span(hours, (hour) => hour.precipitationMm > 0);
  if ((downpour || rainTotal >= farmer.rainMmTotal) && anyRain) {
    const { first, last } = downpour ?? anyRain;
    alerts.push(alert("farm-heavy-rain", `24 цагт ${round(rainTotal, 0)} мм тунадас`, first, last));
  }

  const farmWind = span(hours, (hour) => hour.windGustMps >= farmer.gustMps);
  if (farmWind) alerts.push(alert("farm-wind", `Салхи ${round(maxOf(farmWind.matched, (hour) => hour.windGustMps), 0)} м/с хүртэл шуурна`, farmWind.first, farmWind.last));

  return alerts;
}

/**
 * Identifies one alert for deduplication: the same type starting on the same
 * Ulaanbaatar day is sent once.
 */
export function alertDedupeKey(alert: WeatherAlert): string {
  const local = new Date(Date.parse(alert.startTime) + UB_OFFSET_MS);
  return `${alert.type}:${local.toISOString().slice(0, 10)}`;
}
