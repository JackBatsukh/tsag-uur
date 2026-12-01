import { WEATHER_CONDITION_CODE } from "./constants.ts";
import type {
  WeatherBounds,
  WeatherCondition,
  WeatherGrid,
  WeatherGridFieldKey,
  WeatherSample,
  WindDirectionCardinal,
} from "./types";

const CARDINAL_DIRECTIONS: readonly WindDirectionCardinal[] = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

export interface WeatherConditionInput {
  readonly latitude: number;
  readonly longitude: number;
  readonly temperatureC: number;
  readonly windSpeedMps: number;
  readonly relativeHumidityPercent: number;
  readonly hourlyPrecipitationMm: number;
  readonly snowfallCm?: number;
}

export function containsCoordinates(
  bounds: WeatherBounds,
  latitude: number,
  longitude: number,
): boolean {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= bounds.south &&
    latitude <= bounds.north &&
    longitude >= bounds.west &&
    longitude <= bounds.east
  );
}

export function windDirectionFromComponents(
  windUMps: number,
  windVMps: number,
): number {
  if (Math.abs(windUMps) < 1e-9 && Math.abs(windVMps) < 1e-9) {
    return 0;
  }

  // U is eastward and V is northward. Meteorological direction describes the
  // origin of the wind, clockwise from true north.
  return ((Math.atan2(-windUMps, -windVMps) * 180) / Math.PI + 360) % 360;
}

/** Convert meteorological "from" direction and speed to eastward/northward U/V. */
export function windComponentsFromDirection(
  directionDegrees: number,
  speedMps: number,
): Readonly<{ u: number; v: number }> {
  if (!Number.isFinite(directionDegrees) || !Number.isFinite(speedMps)) {
    throw new TypeError("Wind direction and speed must be finite numbers.");
  }
  if (speedMps < 0) {
    throw new RangeError("Wind speed cannot be negative.");
  }
  const radians = (((directionDegrees % 360) + 360) % 360) * (Math.PI / 180);
  return Object.freeze({
    u: -speedMps * Math.sin(radians),
    v: -speedMps * Math.cos(radians),
  });
}

export function cardinalFromDegrees(
  directionDegrees: number,
): WindDirectionCardinal {
  const normalized = ((directionDegrees % 360) + 360) % 360;
  const index = Math.round(normalized / 22.5) % CARDINAL_DIRECTIONS.length;
  return CARDINAL_DIRECTIONS[index] ?? "N";
}

export function resolveWeatherCondition({
  latitude,
  longitude,
  temperatureC,
  windSpeedMps,
  relativeHumidityPercent,
  hourlyPrecipitationMm,
  snowfallCm = 0,
}: WeatherConditionInput): WeatherCondition {
  if (snowfallCm >= 0.01) return "snow";
  if (hourlyPrecipitationMm >= 0.08) {
    return temperatureC <= 0.8 ? "snow" : "rain";
  }

  const isGobiDustRegion =
    latitude < 45.8 && longitude > 97 && longitude < 113.5;
  if (
    isGobiDustRegion &&
    relativeHumidityPercent < 34 &&
    windSpeedMps >= 7
  ) {
    return "dusty";
  }

  if (relativeHumidityPercent >= 64 || hourlyPrecipitationMm >= 0.025) {
    return "cloudy";
  }

  return "clear";
}

export function conditionToCode(condition: WeatherCondition): number {
  return WEATHER_CONDITION_CODE[condition];
}

export function getWeatherGridField(
  grid: WeatherGrid,
  field: WeatherGridFieldKey,
): Float32Array {
  return grid.fields[field];
}

function lerp(start: number, end: number, amount: number): number {
  return start + (end - start) * amount;
}

function bilinearValue(
  values: Float32Array,
  columns: number,
  row0: number,
  row1: number,
  column0: number,
  column1: number,
  xAmount: number,
  yAmount: number,
): number {
  const southwest = values[row0 * columns + column0] ?? 0;
  const southeast = values[row0 * columns + column1] ?? southwest;
  const northwest = values[row1 * columns + column0] ?? southwest;
  const northeast = values[row1 * columns + column1] ?? northwest;
  return lerp(
    lerp(southwest, southeast, xAmount),
    lerp(northwest, northeast, xAmount),
    yAmount,
  );
}

interface GridCell {
  row0: number;
  row1: number;
  column0: number;
  column1: number;
  xAmount: number;
  yAmount: number;
}

/** Locates the bilinear cell for a point already known to be inside the grid. */
function locateGridCell(
  grid: WeatherGrid,
  latitude: number,
  longitude: number,
  cell: GridCell,
): void {
  const fractionalColumn =
    (longitude - grid.bounds.west) / grid.longitudeStep;
  const fractionalRow = (latitude - grid.bounds.south) / grid.latitudeStep;
  const column0 = Math.min(
    grid.columns - 1,
    Math.max(0, Math.floor(fractionalColumn)),
  );
  const row0 = Math.min(
    grid.rows - 1,
    Math.max(0, Math.floor(fractionalRow)),
  );
  cell.column0 = column0;
  cell.row0 = row0;
  cell.column1 = Math.min(grid.columns - 1, column0 + 1);
  cell.row1 = Math.min(grid.rows - 1, row0 + 1);
  cell.xAmount = Math.min(1, Math.max(0, fractionalColumn - column0));
  cell.yAmount = Math.min(1, Math.max(0, fractionalRow - row0));
}

function interpolateCell(values: Float32Array, columns: number, cell: GridCell): number {
  return bilinearValue(
    values,
    columns,
    cell.row0,
    cell.row1,
    cell.column0,
    cell.column1,
    cell.xAmount,
    cell.yAmount,
  );
}

/** The subset of a sample that animated map particles need each frame. */
export interface ParticleWeatherSample {
  windUMps: number;
  windVMps: number;
  windSpeedMps: number;
  hourlyPrecipitationMm: number;
  condition: WeatherCondition;
}

export function createParticleWeatherSample(): ParticleWeatherSample {
  return {
    windUMps: 0,
    windVMps: 0,
    windSpeedMps: 0,
    hourlyPrecipitationMm: 0,
    condition: "clear",
  };
}

const particleCell: GridCell = {
  row0: 0, row1: 0, column0: 0, column1: 0, xAmount: 0, yAmount: 0,
};

/**
 * Allocation-free variant of {@link sampleWeatherGrid} for per-frame particle
 * animation. Writes into `out` and returns false outside the grid. The values
 * it fills are identical to the matching fields of sampleWeatherGrid.
 */
export function sampleParticleWeather(
  grid: WeatherGrid,
  latitude: number,
  longitude: number,
  out: ParticleWeatherSample,
): boolean {
  if (!containsCoordinates(grid.bounds, latitude, longitude)) return false;
  locateGridCell(grid, latitude, longitude, particleCell);
  const { columns, fields } = grid;
  const windUMps = interpolateCell(fields.windUMps, columns, particleCell);
  const windVMps = interpolateCell(fields.windVMps, columns, particleCell);
  const windSpeedMps = Math.hypot(windUMps, windVMps);
  const hourlyPrecipitationMm = interpolateCell(fields.hourlyPrecipitationMm, columns, particleCell);
  out.windUMps = windUMps;
  out.windVMps = windVMps;
  out.windSpeedMps = windSpeedMps;
  out.hourlyPrecipitationMm = hourlyPrecipitationMm;
  out.condition = resolveWeatherCondition({
    latitude,
    longitude,
    temperatureC: interpolateCell(fields.temperatureC, columns, particleCell),
    windSpeedMps,
    relativeHumidityPercent: interpolateCell(fields.relativeHumidityPercent, columns, particleCell),
    hourlyPrecipitationMm,
    snowfallCm: interpolateCell(fields.snowfallCm, columns, particleCell),
  });
  return true;
}

/**
 * Wind-only variant of {@link sampleParticleWeather} for the wind trails,
 * which only need U/V and speed. Same interpolation, a third of the work.
 */
export function sampleWindVector(
  grid: WeatherGrid,
  latitude: number,
  longitude: number,
  out: ParticleWeatherSample,
): boolean {
  if (!containsCoordinates(grid.bounds, latitude, longitude)) return false;
  locateGridCell(grid, latitude, longitude, particleCell);
  const windUMps = interpolateCell(grid.fields.windUMps, grid.columns, particleCell);
  const windVMps = interpolateCell(grid.fields.windVMps, grid.columns, particleCell);
  out.windUMps = windUMps;
  out.windVMps = windVMps;
  out.windSpeedMps = Math.hypot(windUMps, windVMps);
  return true;
}

/** Bilinearly interpolate the numeric fields at a geographic point. */
export function sampleWeatherGrid(
  grid: WeatherGrid,
  latitude: number,
  longitude: number,
): WeatherSample | null {
  if (!containsCoordinates(grid.bounds, latitude, longitude)) {
    return null;
  }

  const cell: GridCell = {
    row0: 0, row1: 0, column0: 0, column1: 0, xAmount: 0, yAmount: 0,
  };
  locateGridCell(grid, latitude, longitude, cell);
  const interpolate = (values: Float32Array): number =>
    interpolateCell(values, grid.columns, cell);

  const temperatureC = interpolate(grid.fields.temperatureC);
  const windUMps = interpolate(grid.fields.windUMps);
  const windVMps = interpolate(grid.fields.windVMps);
  const windSpeedMps = Math.hypot(windUMps, windVMps);
  const windDirectionDegrees = windDirectionFromComponents(windUMps, windVMps);
  const relativeHumidityPercent = interpolate(
    grid.fields.relativeHumidityPercent,
  );
  const pressureHpa = interpolate(grid.fields.pressureHpa);
  const hourlyPrecipitationMm = interpolate(
    grid.fields.hourlyPrecipitationMm,
  );
  const snowfallCm = interpolate(grid.fields.snowfallCm);
  const condition = resolveWeatherCondition({
    latitude,
    longitude,
    temperatureC,
    windSpeedMps,
    relativeHumidityPercent,
    hourlyPrecipitationMm,
    snowfallCm,
  });

  return {
    coordinates: { latitude, longitude },
    timeStepId: grid.timeStep.id,
    validTime: grid.timeStep.validTime,
    temperatureC,
    windUMps,
    windVMps,
    windSpeedMps,
    windDirectionDegrees,
    windDirectionCardinal: cardinalFromDegrees(windDirectionDegrees),
    relativeHumidityPercent,
    pressureHpa,
    hourlyPrecipitationMm,
    snowfallCm,
    condition,
  };
}

