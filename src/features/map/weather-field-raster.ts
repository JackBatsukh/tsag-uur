/**
 * Pure field rasterizer shared by the overlay Web Worker and the main-thread
 * fallback. Kept free of DOM and MapLibre imports so it runs in a worker.
 */

export interface FieldRasterInput {
  /** Output raster size in samples. */
  readonly width: number;
  readonly height: number;
  /** Interleaved [longitude, latitude] for each output sample. */
  readonly coordinates: Float32Array;
  /** Row-major grid values, south row first. */
  readonly values: Float32Array;
  readonly columns: number;
  readonly rows: number;
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
  readonly longitudeStep: number;
  readonly latitudeStep: number;
  /** RGBA colour lookup table spanning [lutMinimum, lutMaximum]. */
  readonly lut: Uint8ClampedArray;
  readonly lutMinimum: number;
  readonly lutMaximum: number;
  /** Width of the soft fade at the grid edge, in degrees. */
  readonly featherDegrees: number;
}

function clampIndex(value: number, maximum: number): number {
  return value < 0 ? 0 : value > maximum ? maximum : value;
}

/** Catmull-Rom weights for the four taps around fractional position t. */
function catmullRomWeights(t: number, out: Float64Array): void {
  const t2 = t * t;
  const t3 = t2 * t;
  out[0] = -0.5 * t3 + t2 - 0.5 * t;
  out[1] = 1.5 * t3 - 2.5 * t2 + 1;
  out[2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
  out[3] = 0.5 * t3 - 0.5 * t2;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * One separable box-blur pass over a scalar field, ignoring NaN (outside the
 * model domain) so the domain edge does not pull values towards zero. Uses
 * running sums: cost is independent of the radius.
 */
function boxBlurPass(
  source: Float32Array,
  target: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean,
): void {
  const lineCount = horizontal ? height : width;
  const lineLength = horizontal ? width : height;
  const step = horizontal ? 1 : width;
  for (let line = 0; line < lineCount; line += 1) {
    const base = horizontal ? line * width : line;
    let sum = 0;
    let count = 0;
    // Prime the window with [0, radius].
    for (let position = 0; position <= Math.min(radius, lineLength - 1); position += 1) {
      const value = source[base + position * step] ?? Number.NaN;
      if (!Number.isNaN(value)) {
        sum += value;
        count += 1;
      }
    }
    for (let position = 0; position < lineLength; position += 1) {
      const index = base + position * step;
      const own = source[index] ?? Number.NaN;
      target[index] = Number.isNaN(own) || count === 0 ? own : sum / count;
      const leaving = position - radius;
      if (leaving >= 0) {
        const value = source[base + leaving * step] ?? Number.NaN;
        if (!Number.isNaN(value)) {
          sum -= value;
          count -= 1;
        }
      }
      const entering = position + radius + 1;
      if (entering < lineLength) {
        const value = source[base + entering * step] ?? Number.NaN;
        if (!Number.isNaN(value)) {
          sum += value;
          count += 1;
        }
      }
    }
  }
}

/** Approximate Gaussian smoothing: two box passes in each direction. */
function smoothField(field: Float32Array, width: number, height: number, radius: number): void {
  if (radius < 1) return;
  const scratch = new Float32Array(field.length);
  for (let pass = 0; pass < 2; pass += 1) {
    boxBlurPass(field, scratch, width, height, radius, true);
    boxBlurPass(scratch, field, width, height, radius, false);
  }
}

/** Smoothing radius as a fraction of one model grid cell. */
const SMOOTHING_CELL_FRACTION = 0.28;

/**
 * Bicubic (Catmull-Rom) interpolation of a coarse grid. Unlike bilinear
 * interpolation it has a continuous first derivative, so the coarse model
 * grid does not show diamond-shaped seams along cell edges. The result is
 * clamped to the surrounding 4×4 values to prevent overshoot rings (for
 * example faint rain halos around a shower). A light smoothing pass scaled
 * to the grid spacing then rounds off the separable kernel's blocky lobes,
 * so isolated showers read as soft cells instead of rectangles.
 */
export function rasterizeWeatherField(input: FieldRasterInput): Uint8ClampedArray {
  const {
    width, height, coordinates, values, columns, rows,
    west, south, east, north, longitudeStep, latitudeStep,
    lut, lutMinimum, lutMaximum, featherDegrees,
  } = input;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const field = new Float32Array(width * height).fill(Number.NaN);
  const lutEntries = lut.length / 4;
  const lutScale = (lutEntries - 1) / ((lutMaximum - lutMinimum) || 1);
  const maxColumn = columns - 1;
  const maxRow = rows - 1;
  const wx = new Float64Array(4);
  const wy = new Float64Array(4);
  const columnIndex = new Int32Array(4);
  const rowOffset = new Int32Array(4);

  for (let index = 0; index < width * height; index += 1) {
    const longitude = coordinates[index * 2] ?? Number.NaN;
    const latitude = coordinates[index * 2 + 1] ?? Number.NaN;
    if (!(latitude >= south && latitude <= north && longitude >= west && longitude <= east)) {
      continue; // transparent outside the model domain
    }

    const fractionalColumn = (longitude - west) / longitudeStep;
    const fractionalRow = (latitude - south) / latitudeStep;
    const column1 = clampIndex(Math.floor(fractionalColumn), maxColumn);
    const row1 = clampIndex(Math.floor(fractionalRow), maxRow);
    catmullRomWeights(Math.min(1, Math.max(0, fractionalColumn - column1)), wx);
    catmullRomWeights(Math.min(1, Math.max(0, fractionalRow - row1)), wy);
    for (let tap = 0; tap < 4; tap += 1) {
      columnIndex[tap] = clampIndex(column1 - 1 + tap, maxColumn);
      rowOffset[tap] = clampIndex(row1 - 1 + tap, maxRow) * columns;
    }

    let value = 0;
    let localMinimum = Infinity;
    let localMaximum = -Infinity;
    for (let ry = 0; ry < 4; ry += 1) {
      let rowValue = 0;
      const offset = rowOffset[ry] ?? 0;
      for (let rx = 0; rx < 4; rx += 1) {
        const sample = values[offset + (columnIndex[rx] ?? 0)] ?? 0;
        if (sample < localMinimum) localMinimum = sample;
        if (sample > localMaximum) localMaximum = sample;
        rowValue += sample * (wx[rx] ?? 0);
      }
      value += rowValue * (wy[ry] ?? 0);
    }
    if (value < localMinimum) value = localMinimum;
    else if (value > localMaximum) value = localMaximum;
    if (Number.isFinite(value)) field[index] = value;
  }

  // Grid cell width in output samples, from the longitude spacing of the row.
  const degreesPerSample = Math.abs((coordinates[2] ?? 0) - (coordinates[0] ?? 0)) || longitudeStep;
  const cellSamples = longitudeStep / degreesPerSample;
  smoothField(field, width, height, Math.round(cellSamples * SMOOTHING_CELL_FRACTION));

  for (let index = 0; index < width * height; index += 1) {
    const value = field[index] ?? Number.NaN;
    if (Number.isNaN(value)) continue;
    const longitude = coordinates[index * 2] ?? 0;
    const latitude = coordinates[index * 2 + 1] ?? 0;
    const lutIndex = Math.round((value - lutMinimum) * lutScale);
    const lutOffset = clampIndex(lutIndex, lutEntries - 1) * 4;
    const edgeDistance = Math.min(
      longitude - west,
      east - longitude,
      latitude - south,
      north - latitude,
    );
    const fade = featherDegrees > 0 ? smoothstep(0, featherDegrees, edgeDistance) : 1;
    const pixel = index * 4;
    pixels[pixel] = lut[lutOffset] ?? 0;
    pixels[pixel + 1] = lut[lutOffset + 1] ?? 0;
    pixels[pixel + 2] = lut[lutOffset + 2] ?? 0;
    pixels[pixel + 3] = (lut[lutOffset + 3] ?? 0) * fade;
  }
  return pixels;
}
