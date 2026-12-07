/**
 * Field weather from the Open-Meteo forecast API (Best Match), normalised
 * for the farmer advice rules. Pure: shared by the API route and tests.
 */

export const FARM_DAILY_VARIABLES = [
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_sum",
  "precipitation_probability_max",
  "wind_speed_10m_max",
  "wind_gusts_10m_max",
  "et0_fao_evapotranspiration",
  "relative_humidity_2m_min",
  "weather_code",
  "sunrise",
  "sunset",
] as const;

export const FARM_HOURLY_VARIABLES = [
  "temperature_2m",
  "relative_humidity_2m",
  "precipitation",
  "wind_speed_10m",
  "wind_gusts_10m",
  "weather_code",
  "soil_temperature_6cm",
  "soil_moisture_9_to_27cm",
] as const;

export const FARM_PAST_DAYS = 7;
export const FARM_FORECAST_DAYS = 7;
/** Hours after "now" kept for hour-by-hour windows (spraying). */
export const FARM_HOURS_AHEAD = 72;

export interface FarmDay {
  /** Local calendar date, "YYYY-MM-DD". */
  readonly date: string;
  /** True for days before today (observed-period model values, not observations). */
  readonly past: boolean;
  readonly minC: number;
  readonly maxC: number;
  readonly rainMm: number;
  readonly rainChancePercent: number | null;
  readonly windMaxMps: number;
  readonly gustMaxMps: number;
  /** FAO-56 reference evapotranspiration for a grass surface, mm/day. */
  readonly et0Mm: number;
  readonly humidityMinPercent: number;
  readonly weatherCode: number;
  readonly sunrise: string;
  readonly sunset: string;
  /** Daily mean model soil temperature at 6 cm; null if the model gave none. */
  readonly soilTemp6cmC: number | null;
  /** Daily mean model volumetric soil moisture 9–27 cm, m³/m³. */
  readonly soilMoisture9to27: number | null;
}

export interface FarmHour {
  /** Local time, "YYYY-MM-DDTHH:mm". */
  readonly time: string;
  readonly tempC: number;
  readonly humidityPercent: number;
  readonly rainMm: number;
  readonly windMps: number;
  readonly gustMps: number;
  readonly weatherCode: number;
}

export interface FarmForecast {
  readonly latitude: number;
  readonly longitude: number;
  readonly elevationM: number;
  readonly timezone: string;
  /** Local "YYYY-MM-DDTHH:mm" at the time of the request. */
  readonly now: string;
  readonly today: string;
  readonly fetchedAt: string;
  readonly days: readonly FarmDay[];
  /** From the current hour, FARM_HOURS_AHEAD hours ahead. */
  readonly hours: readonly FarmHour[];
  readonly source: {
    readonly name: string;
    readonly url: string;
    readonly licence: string;
    readonly resolutionNoteMn: string;
  };
  /** Set by the route when a refresh failed and an older copy is served. */
  readonly stale?: boolean;
}

type Series = readonly (number | string | null)[];

interface OpenMeteoFarmBody {
  readonly latitude?: number;
  readonly longitude?: number;
  readonly elevation?: number;
  readonly timezone?: string;
  readonly current?: { readonly time?: string };
  readonly daily?: Record<string, Series>;
  readonly hourly?: Record<string, Series>;
}

function series(block: Record<string, Series> | undefined, name: string, length: number): Series {
  const values = block?.[name];
  if (!Array.isArray(values) || values.length !== length) {
    throw new TypeError(`Open-Meteo farm payload: ${name} missing or wrong length`);
  }
  return values;
}

function required(values: Series, index: number, name: string): number {
  const value = values[index];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`Open-Meteo farm payload: ${name}[${index}] missing`);
  }
  return value;
}

function optional(values: Series, index: number): number | null {
  const value = values[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;

function dailyMean(times: Series, values: Series, date: string): number | null {
  let sum = 0;
  let count = 0;
  for (let index = 0; index < times.length; index += 1) {
    const time = times[index];
    const value = values[index];
    if (typeof time === "string" && time.startsWith(date) && typeof value === "number" && Number.isFinite(value)) {
      sum += value;
      count += 1;
    }
  }
  return count ? sum / count : null;
}

/** Validates and reshapes an Open-Meteo response. Throws on missing core data. */
export function normalizeOpenMeteoFarm(body: unknown, fetchedAt: string): FarmForecast {
  const source = body as OpenMeteoFarmBody;
  const now = source.current?.time;
  const dailyTimes = source.daily?.time;
  const hourlyTimes = source.hourly?.time;
  if (typeof now !== "string" || !Array.isArray(dailyTimes) || !Array.isArray(hourlyTimes)) {
    throw new TypeError("Open-Meteo farm payload: time axes missing");
  }
  const today = now.slice(0, 10);
  const daily = Object.fromEntries(FARM_DAILY_VARIABLES.map((name) => [name, series(source.daily, name, dailyTimes.length)]));
  const hourly = Object.fromEntries(FARM_HOURLY_VARIABLES.map((name) => [name, series(source.hourly, name, hourlyTimes.length)]));

  const days: FarmDay[] = dailyTimes.map((time, index) => {
    const date = String(time);
    const soilTemp = dailyMean(hourlyTimes, hourly.soil_temperature_6cm!, date);
    const soilMoisture = dailyMean(hourlyTimes, hourly.soil_moisture_9_to_27cm!, date);
    return {
      date,
      past: date < today,
      minC: required(daily.temperature_2m_min!, index, "temperature_2m_min"),
      maxC: required(daily.temperature_2m_max!, index, "temperature_2m_max"),
      rainMm: required(daily.precipitation_sum!, index, "precipitation_sum"),
      rainChancePercent: optional(daily.precipitation_probability_max!, index),
      windMaxMps: required(daily.wind_speed_10m_max!, index, "wind_speed_10m_max"),
      gustMaxMps: required(daily.wind_gusts_10m_max!, index, "wind_gusts_10m_max"),
      et0Mm: required(daily.et0_fao_evapotranspiration!, index, "et0_fao_evapotranspiration"),
      humidityMinPercent: required(daily.relative_humidity_2m_min!, index, "relative_humidity_2m_min"),
      weatherCode: required(daily.weather_code!, index, "weather_code"),
      sunrise: String(daily.sunrise![index] ?? ""),
      sunset: String(daily.sunset![index] ?? ""),
      soilTemp6cmC: soilTemp === null ? null : round(soilTemp),
      soilMoisture9to27: soilMoisture === null ? null : round(soilMoisture, 3),
    };
  });

  // Hours from the start of the current hour onward.
  const currentHour = `${now.slice(0, 13)}:00`;
  const start = hourlyTimes.findIndex((time) => String(time) >= currentHour);
  const hours: FarmHour[] = [];
  for (let index = Math.max(0, start); index < hourlyTimes.length && hours.length < FARM_HOURS_AHEAD; index += 1) {
    hours.push({
      time: String(hourlyTimes[index]),
      tempC: required(hourly.temperature_2m!, index, "temperature_2m"),
      humidityPercent: required(hourly.relative_humidity_2m!, index, "relative_humidity_2m"),
      rainMm: required(hourly.precipitation!, index, "precipitation"),
      windMps: required(hourly.wind_speed_10m!, index, "wind_speed_10m"),
      gustMps: required(hourly.wind_gusts_10m!, index, "wind_gusts_10m"),
      weatherCode: required(hourly.weather_code!, index, "weather_code"),
    });
  }

  return {
    latitude: Number(source.latitude),
    longitude: Number(source.longitude),
    elevationM: Number(source.elevation),
    timezone: String(source.timezone ?? "Asia/Ulaanbaatar"),
    now,
    today,
    fetchedAt,
    days,
    hours,
    source: {
      name: "Open-Meteo (Best Match загварууд)",
      url: "https://open-meteo.com/en/docs",
      licence: "CC BY 4.0",
      resolutionNoteMn: "Загварын торын нүд хэдэн км хэмжээтэй; таны талбайн бичил уур амьсгал (хотгор, ус, салхины хаалт) тусахгүй.",
    },
  };
}
