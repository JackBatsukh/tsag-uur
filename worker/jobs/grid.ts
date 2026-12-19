import {
  MONGOLIA_WEATHER_BOUNDS,
  conditionToCode,
  windComponentsFromDirection,
} from "@/features/weather-data";
import type { WeatherCondition, WeatherGridPayload, WeatherTimeStep } from "@/features/weather-data";

/**
 * The map's weather grid: NOAA GFS via Open-Meteo on a 21×11 grid over
 * Mongolia, 24 hourly steps. Built in GRID_BATCHES separate steps (one
 * Open-Meteo request each) so no invocation goes near the Free plan's 10 ms
 * CPU limit; `assembleGrid` joins them into the unchanged
 * /api/weather-grid payload and the result is stored in R2.
 */
export const GRID_COLUMNS = 21;
export const GRID_ROWS = 11;
export const FORECAST_HOURS = 24;
const BATCH_SIZE = 60;
/** Open-Meteo starts `forecast_hours` at the current UTC hour. */
const MAX_FIRST_STEP_OFFSET_MS = 2 * 60 * 60 * 1_000;
const OPEN_METEO_GFS_URL = "https://api.open-meteo.com/v1/gfs";
const OPEN_METEO_SOURCE_URL = "https://open-meteo.com/en/docs/gfs-api";
const HOURLY_VARIABLES = [
  "temperature_2m",
  "relative_humidity_2m",
  "precipitation",
  "snowfall",
  "weather_code",
  "pressure_msl",
  "wind_speed_10m",
  "wind_direction_10m",
].join(",");

export const GRID_OBJECT_KEY = "weather-grid/latest.json";

interface GridPoint {
  readonly latitude: number;
  readonly longitude: number;
}

interface OpenMeteoLocation {
  readonly hourly: {
    readonly time: readonly number[];
    readonly temperature_2m: readonly number[];
    readonly relative_humidity_2m: readonly number[];
    readonly precipitation: readonly number[];
    readonly snowfall: readonly number[];
    readonly weather_code: readonly number[];
    readonly pressure_msl: readonly number[];
    readonly wind_speed_10m: readonly number[];
    readonly wind_direction_10m: readonly number[];
  };
}

const FIELD_NAMES = [
  "temperatureC",
  "windUMps",
  "windVMps",
  "windSpeedMps",
  "windDirectionDegrees",
  "relativeHumidityPercent",
  "pressureHpa",
  "hourlyPrecipitationMm",
  "snowfallCm",
  "conditionCodes",
] as const;

type FieldName = typeof FIELD_NAMES[number];
type StepFields = Record<FieldName, number[]>;

/** One batch's share of every time step, in grid-point order. */
export interface GridPart {
  readonly batch: number;
  readonly time: readonly number[];
  readonly steps: readonly StepFields[];
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function gridPoints(): readonly GridPoint[] {
  const longitudeStep = (MONGOLIA_WEATHER_BOUNDS.east - MONGOLIA_WEATHER_BOUNDS.west) / (GRID_COLUMNS - 1);
  const latitudeStep = (MONGOLIA_WEATHER_BOUNDS.north - MONGOLIA_WEATHER_BOUNDS.south) / (GRID_ROWS - 1);
  return Array.from({ length: GRID_COLUMNS * GRID_ROWS }, (_, index) => ({
    latitude: MONGOLIA_WEATHER_BOUNDS.south + Math.floor(index / GRID_COLUMNS) * latitudeStep,
    longitude: MONGOLIA_WEATHER_BOUNDS.west + (index % GRID_COLUMNS) * longitudeStep,
  }));
}

export const GRID_BATCHES = Math.ceil((GRID_COLUMNS * GRID_ROWS) / BATCH_SIZE);

function finiteAt(values: readonly number[], index: number, field: string): number {
  const value = values[index];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Open-Meteo GFS missing ${field}[${index}]`);
  return value;
}

function conditionFor(code: number, precipitationMm: number, snowfallCm: number): WeatherCondition {
  if (snowfallCm >= 0.01 || [71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if (precipitationMm >= 0.01 || [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code)) return "rain";
  if (code <= 1) return "clear";
  return "cloudy";
}

/** Thrown for HTTP 429 so the job runner retries later instead of sleeping. */
export class UpstreamBusy extends Error {}

/** Fetches and converts one batch of grid points (one Open-Meteo request). */
export async function fetchGridPart(batch: number, now = Date.now()): Promise<GridPart> {
  const points = gridPoints().slice(batch * BATCH_SIZE, (batch + 1) * BATCH_SIZE);
  if (points.length === 0) throw new Error(`No grid batch ${batch}`);
  const url = new URL(OPEN_METEO_GFS_URL);
  url.searchParams.set("latitude", points.map((point) => point.latitude.toFixed(4)).join(","));
  url.searchParams.set("longitude", points.map((point) => point.longitude.toFixed(4)).join(","));
  url.searchParams.set("hourly", HOURLY_VARIABLES);
  url.searchParams.set("forecast_hours", String(FORECAST_HOURS));
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("timeformat", "unixtime");
  url.searchParams.set("wind_speed_unit", "ms");
  url.searchParams.set("models", "gfs_global");

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 429) throw new UpstreamBusy("Open-Meteo GFS 429");
  if (!response.ok) throw new Error(`Open-Meteo GFS ${response.status}`);
  const body = await response.json() as OpenMeteoLocation | readonly OpenMeteoLocation[];
  const locations = Array.isArray(body) ? body : [body as OpenMeteoLocation];
  if (locations.length !== points.length) throw new Error("Open-Meteo GFS location count mismatch");

  const time = locations[0]!.hourly.time;
  if (time.length !== FORECAST_HOURS) throw new Error("Open-Meteo GFS payload is incomplete");
  // The first step must be the current hour. An older series is a stale
  // upstream copy and must never be labelled as fresh.
  if (Math.abs(now - time[0]! * 1_000) > MAX_FIRST_STEP_OFFSET_MS) {
    throw new Error(`Open-Meteo GFS series starts at ${new Date(time[0]! * 1_000).toISOString()}, not near now`);
  }

  const steps: StepFields[] = time.map(() => Object.fromEntries(FIELD_NAMES.map((name) => [name, []])) as unknown as StepFields);
  for (const location of locations) {
    const { hourly } = location;
    if (hourly.time.length !== FORECAST_HOURS || hourly.time[0] !== time[0]) throw new Error("Open-Meteo GFS time axes differ");
    for (let step = 0; step < FORECAST_HOURS; step += 1) {
      const fields = steps[step]!;
      const precipitation = finiteAt(hourly.precipitation, step, "precipitation");
      const snowfall = finiteAt(hourly.snowfall, step, "snowfall");
      const windSpeed = finiteAt(hourly.wind_speed_10m, step, "wind_speed_10m");
      const windDirection = finiteAt(hourly.wind_direction_10m, step, "wind_direction_10m");
      const components = windComponentsFromDirection(windDirection, windSpeed);
      fields.temperatureC.push(round(finiteAt(hourly.temperature_2m, step, "temperature_2m")));
      fields.windUMps.push(round(components.u));
      fields.windVMps.push(round(components.v));
      fields.windSpeedMps.push(round(windSpeed));
      fields.windDirectionDegrees.push(round(windDirection, 1));
      fields.relativeHumidityPercent.push(round(finiteAt(hourly.relative_humidity_2m, step, "relative_humidity_2m"), 1));
      fields.pressureHpa.push(round(finiteAt(hourly.pressure_msl, step, "pressure_msl"), 1));
      fields.hourlyPrecipitationMm.push(round(precipitation));
      fields.snowfallCm.push(round(snowfall));
      fields.conditionCodes.push(conditionToCode(conditionFor(finiteAt(hourly.weather_code, step, "weather_code"), precipitation, snowfall)));
    }
  }
  return { batch, time: [...time], steps };
}

function formatMongoliaTime(epochSeconds: number): string {
  const local = new Date(epochSeconds * 1_000 + 8 * 60 * 60 * 1_000);
  const hour = local.getUTCHours().toString().padStart(2, "0");
  const minute = local.getUTCMinutes().toString().padStart(2, "0");
  return `${local.getUTCMonth() + 1}-р сарын ${local.getUTCDate()} · ${hour}:${minute}`;
}

function nominalResolutionKm(): number {
  const latitude = (MONGOLIA_WEATHER_BOUNDS.south + MONGOLIA_WEATHER_BOUNDS.north) / 2;
  const longitudeKm = ((MONGOLIA_WEATHER_BOUNDS.east - MONGOLIA_WEATHER_BOUNDS.west) / (GRID_COLUMNS - 1)) * 111.32 * Math.cos(latitude * Math.PI / 180);
  const latitudeKm = ((MONGOLIA_WEATHER_BOUNDS.north - MONGOLIA_WEATHER_BOUNDS.south) / (GRID_ROWS - 1)) * 111.32;
  return Math.round((longitudeKm + latitudeKm) / 2);
}

/** Joins all batches (same time axis required) into the public payload. */
export function assembleGrid(parts: readonly GridPart[], fetchedAt: string): WeatherGridPayload {
  const ordered = [...parts].sort((left, right) => left.batch - right.batch);
  if (ordered.length !== GRID_BATCHES || ordered.some((part, index) => part.batch !== index)) {
    throw new Error("Weather grid batches are missing");
  }
  const time = ordered[0]!.time;
  if (ordered.some((part) => part.time.length !== time.length || part.time.some((value, index) => value !== time[index]))) {
    throw new Error("Weather grid batches come from different model runs");
  }

  const timeSteps: readonly WeatherTimeStep[] = time.map((epochSeconds, index) => ({
    id: `gfs-${epochSeconds}`,
    index,
    validTime: new Date(epochSeconds * 1_000).toISOString(),
    offsetHours: index,
    intervalHours: 1,
    labelMn: formatMongoliaTime(epochSeconds),
  }));
  const metadata = {
    datasetId: `open-meteo-gfs-${time[0]}`,
    title: "Монгол орны NOAA GFS урьдчилсан төлөв (цэгэн дээж)",
    dataKind: "forecast" as const,
    isSynthetic: false,
    isScientificallyValidated: false,
    source: "Open-Meteo GFS API · NOAA GFS Global",
    sourceUrl: OPEN_METEO_SOURCE_URL,
    licence: "Open-Meteo API data · CC BY 4.0",
    model: "NOAA GFS Global (Open-Meteo adapter)",
    runTime: "",
    generatedAt: fetchedAt,
    validFrom: timeSteps[0]!.validTime,
    validUntil: timeSteps.at(-1)!.validTime,
    timeStepHours: 1,
    timeStepCount: timeSteps.length,
    bounds: MONGOLIA_WEATHER_BOUNDS,
    gridColumns: GRID_COLUMNS,
    gridRows: GRID_ROWS,
    nominalResolutionKm: nominalResolutionKm(),
    processingVersion: "open-meteo-gfs-grid-v1",
    units: {
      temperature: "°C" as const,
      wind: "m/s" as const,
      windDirection: "degrees from true north" as const,
      humidity: "%" as const,
      pressure: "hPa" as const,
      precipitation: "mm/h" as const,
      snowfall: "cm/h" as const,
    },
    disclaimer: "Open-Meteo-оор дамжуулсан NOAA GFS урьдчилсан төлөв. Албан ёсны ЦУОШГ-ын сэрэмжлүүлэг биш; цэгүүд хоорондоо ойролцоогоор 120 км зайтай.",
  };
  const grids = timeSteps.map((timeStep, step) => ({
    timeStep,
    fields: Object.fromEntries(FIELD_NAMES.map((name) => [name, ordered.flatMap((part) => part.steps[step]![name])])) as StepFields,
  }));
  return { metadata, timeSteps, grids } as WeatherGridPayload;
}
