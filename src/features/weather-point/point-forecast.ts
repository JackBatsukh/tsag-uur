/**
 * Point forecast for the Citizen home: now, the next 48 hours and 10 days
 * from the Open-Meteo forecast API (Best Match, i.e. the provider's blend of
 * the best models for the place). Pure: shared by the API route and tests.
 *
 * Times stay as local wall-clock strings ("YYYY-MM-DDTHH:mm") in the place's
 * own time zone, so the client never converts time zones.
 */

export const POINT_CURRENT_VARIABLES = [
  "temperature_2m",
  "apparent_temperature",
  "relative_humidity_2m",
  "precipitation",
  "weather_code",
  "is_day",
  "cloud_cover",
  "pressure_msl",
  "wind_speed_10m",
  "wind_direction_10m",
  "wind_gusts_10m",
] as const;

export const POINT_HOURLY_VARIABLES = [
  "temperature_2m",
  "apparent_temperature",
  "precipitation_probability",
  "precipitation",
  "snowfall",
  "weather_code",
  "is_day",
  "wind_speed_10m",
  "wind_direction_10m",
  "wind_gusts_10m",
] as const;

export const POINT_DAILY_VARIABLES = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_sum",
  "snowfall_sum",
  "precipitation_probability_max",
  "wind_speed_10m_max",
  "wind_gusts_10m_max",
  "sunrise",
  "sunset",
  "uv_index_max",
] as const;

export const POINT_FORECAST_HOURS = 48;
export const POINT_FORECAST_DAYS = 10;
/** Requests are rounded to this many degrees (~5 km): shared cache, no precise location sent on. */
export const POINT_ROUNDING_DEGREES = 0.05;
/** Mongolia with a margin, the same area the weather grid covers. */
export const POINT_BOUNDS = { south: 41, north: 52.5, west: 87, east: 120.5 } as const;

export interface PointNow {
  readonly time: string;
  readonly temperatureC: number;
  readonly apparentTemperatureC: number;
  readonly humidityPercent: number;
  readonly precipitationMm: number;
  readonly weatherCode: number;
  readonly isDay: boolean;
  readonly cloudCoverPercent: number;
  /** Mean sea-level pressure, hPa. */
  readonly pressureHpa: number;
  readonly windSpeedMps: number;
  readonly windDirectionDegrees: number;
  readonly windGustMps: number;
}

export interface PointHour {
  readonly time: string;
  readonly temperatureC: number;
  readonly apparentTemperatureC: number;
  /** null when the model gives no probability for this hour. */
  readonly precipitationChancePercent: number | null;
  readonly precipitationMm: number;
  readonly snowfallCm: number;
  readonly weatherCode: number;
  readonly isDay: boolean;
  readonly windSpeedMps: number;
  readonly windDirectionDegrees: number;
  readonly windGustMps: number;
}

export interface PointDay {
  /** Local calendar date, "YYYY-MM-DD". */
  readonly date: string;
  readonly weatherCode: number;
  readonly maxC: number;
  readonly minC: number;
  readonly precipitationMm: number;
  readonly snowfallCm: number;
  readonly precipitationChancePercent: number | null;
  readonly windMaxMps: number;
  readonly gustMaxMps: number;
  readonly sunrise: string;
  readonly sunset: string;
  readonly uvIndexMax: number | null;
}

export interface PointForecast {
  /** When this server fetched it (ISO, UTC). */
  readonly fetchedAt: string;
  readonly timezone: string;
  readonly utcOffsetSeconds: number;
  /** The rounded point the forecast is for. */
  readonly latitude: number;
  readonly longitude: number;
  readonly elevationM: number;
  readonly current: PointNow;
  readonly hourly: readonly PointHour[];
  readonly daily: readonly PointDay[];
  readonly source: {
    readonly name: "Open-Meteo";
    readonly model: "Best Match";
    readonly url: string;
  };
  /** Set when a refresh failed and an older copy is served. */
  readonly stale?: true;
}

type Series = readonly (number | string | null)[] | undefined;

interface OpenMeteoPointResponse {
  readonly latitude?: number;
  readonly longitude?: number;
  readonly elevation?: number;
  readonly timezone?: string;
  readonly utc_offset_seconds?: number;
  readonly current?: Record<string, number | string | null>;
  readonly hourly?: Record<string, Series>;
  readonly daily?: Record<string, Series>;
}

export function roundToGrid(value: number): number {
  return Math.round(Math.round(value / POINT_ROUNDING_DEGREES) * POINT_ROUNDING_DEGREES * 100) / 100;
}

export function insidePointBounds(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= POINT_BOUNDS.south && latitude <= POINT_BOUNDS.north
    && longitude >= POINT_BOUNDS.west && longitude <= POINT_BOUNDS.east;
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function required(value: unknown, name: string): number {
  const number = finite(value);
  if (number === null) throw new Error(`Open-Meteo: missing ${name}`);
  return number;
}

function text(value: unknown, name: string): string {
  if (typeof value !== "string" || !value) throw new Error(`Open-Meteo: missing ${name}`);
  return value;
}

function at(series: Series, index: number): number | null {
  return finite(series?.[index]);
}

/**
 * Normalises an Open-Meteo response requested with the variables above,
 * `timeformat=iso8601`, `wind_speed_unit=ms` and `forecast_hours`. Throws on a
 * malformed response so the route can fall back to its cache. Hourly gaps
 * become 0 for amounts and the previous value for temperatures.
 */
export function normalizeOpenMeteoPoint(raw: unknown, fetchedAt: string): PointForecast {
  const source = raw as OpenMeteoPointResponse;
  const current = source.current;
  const hourly = source.hourly;
  const daily = source.daily;
  if (!current || !hourly || !daily) throw new Error("Open-Meteo: incomplete response");
  const hourTimes = hourly.time ?? [];
  const dayTimes = daily.time ?? [];
  if (hourTimes.length === 0 || dayTimes.length === 0) throw new Error("Open-Meteo: empty series");

  const now: PointNow = {
    time: text(current.time, "current.time"),
    temperatureC: required(current.temperature_2m, "temperature_2m"),
    apparentTemperatureC: finite(current.apparent_temperature) ?? required(current.temperature_2m, "temperature_2m"),
    humidityPercent: finite(current.relative_humidity_2m) ?? 0,
    precipitationMm: finite(current.precipitation) ?? 0,
    weatherCode: finite(current.weather_code) ?? -1,
    isDay: current.is_day !== 0,
    cloudCoverPercent: finite(current.cloud_cover) ?? 0,
    pressureHpa: finite(current.pressure_msl) ?? 0,
    windSpeedMps: finite(current.wind_speed_10m) ?? 0,
    windDirectionDegrees: finite(current.wind_direction_10m) ?? 0,
    windGustMps: finite(current.wind_gusts_10m) ?? finite(current.wind_speed_10m) ?? 0,
  };

  let lastTemperature = now.temperatureC;
  let lastApparent = now.apparentTemperatureC;
  const hours: PointHour[] = hourTimes.slice(0, POINT_FORECAST_HOURS).map((time, index) => {
    lastTemperature = at(hourly.temperature_2m, index) ?? lastTemperature;
    lastApparent = at(hourly.apparent_temperature, index) ?? lastApparent;
    return {
      time: text(time, "hourly.time"),
      temperatureC: lastTemperature,
      apparentTemperatureC: lastApparent,
      precipitationChancePercent: at(hourly.precipitation_probability, index),
      precipitationMm: at(hourly.precipitation, index) ?? 0,
      snowfallCm: at(hourly.snowfall, index) ?? 0,
      weatherCode: at(hourly.weather_code, index) ?? -1,
      isDay: at(hourly.is_day, index) !== 0,
      windSpeedMps: at(hourly.wind_speed_10m, index) ?? 0,
      windDirectionDegrees: at(hourly.wind_direction_10m, index) ?? 0,
      windGustMps: at(hourly.wind_gusts_10m, index) ?? 0,
    };
  });

  const days: PointDay[] = [];
  dayTimes.slice(0, POINT_FORECAST_DAYS).forEach((date, index) => {
    const maxC = at(daily.temperature_2m_max, index);
    const minC = at(daily.temperature_2m_min, index);
    // A day without temperatures is not worth a row; the rest still show.
    if (maxC === null || minC === null) return;
    days.push({
      date: text(date, "daily.time"),
      weatherCode: at(daily.weather_code, index) ?? -1,
      maxC,
      minC,
      precipitationMm: at(daily.precipitation_sum, index) ?? 0,
      snowfallCm: at(daily.snowfall_sum, index) ?? 0,
      precipitationChancePercent: at(daily.precipitation_probability_max, index),
      windMaxMps: at(daily.wind_speed_10m_max, index) ?? 0,
      gustMaxMps: at(daily.wind_gusts_10m_max, index) ?? 0,
      sunrise: typeof daily.sunrise?.[index] === "string" ? daily.sunrise[index] as string : "",
      sunset: typeof daily.sunset?.[index] === "string" ? daily.sunset[index] as string : "",
      uvIndexMax: at(daily.uv_index_max, index),
    });
  });
  if (days.length === 0) throw new Error("Open-Meteo: no usable days");

  return {
    fetchedAt,
    timezone: source.timezone ?? "Asia/Ulaanbaatar",
    utcOffsetSeconds: finite(source.utc_offset_seconds) ?? 8 * 3_600,
    latitude: finite(source.latitude) ?? 0,
    longitude: finite(source.longitude) ?? 0,
    elevationM: finite(source.elevation) ?? 0,
    current: now,
    hourly: hours,
    daily: days,
    source: { name: "Open-Meteo", model: "Best Match", url: "https://open-meteo.com/en/docs" },
  };
}

/** What the forecast views render: loading, outside Mongolia, failed, or a forecast. */
export type PointForecastState =
  | { readonly status: "loading" }
  | { readonly status: "outside" }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void }
  /** stale: a saved or server-side older copy; `fetchedAt` says how old. */
  | { readonly status: "ready" | "stale"; readonly forecast: PointForecast };
