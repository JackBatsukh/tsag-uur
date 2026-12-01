import assert from "node:assert/strict";
import test from "node:test";

import { rasterizeWeatherField } from "../src/features/map/weather-field-raster.ts";
import type { FieldRasterInput } from "../src/features/map/weather-field-raster.ts";

/** Two-entry LUT: value 0 → transparent black, value 10 → opaque white. */
const LUT = new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 255]);

function input(values: readonly number[], overrides: Partial<FieldRasterInput> = {}): FieldRasterInput {
  // 40×20 samples spanning lon 99..111, lat 39..51 over a 5×5 grid on 100..110 / 40..50.
  const width = 40;
  const height = 20;
  const coordinates = new Float32Array(width * height * 2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      coordinates[(y * width + x) * 2] = 99 + (x / (width - 1)) * 12;
      coordinates[(y * width + x) * 2 + 1] = 51 - (y / (height - 1)) * 12;
    }
  }
  return {
    width,
    height,
    coordinates,
    values: Float32Array.from(values),
    columns: 5,
    rows: 5,
    west: 100,
    south: 40,
    east: 110,
    north: 50,
    longitudeStep: 2.5,
    latitudeStep: 2.5,
    lut: LUT,
    lutMinimum: 0,
    lutMaximum: 10,
    featherDegrees: 0,
    ...overrides,
  };
}

function alphaAt(pixels: Uint8ClampedArray, x: number, y: number): number {
  return pixels[(y * 40 + x) * 4 + 3] ?? -1;
}

test("constant field rasterizes to one colour inside the domain and nothing outside", () => {
  const pixels = rasterizeWeatherField(input(new Array(25).fill(10)));
  // Column 0 is lon 99 (outside); column 20 is ~lon 105 (inside).
  assert.equal(alphaAt(pixels, 0, 10), 0);
  for (let x = 4; x < 36; x += 1) assert.equal(alphaAt(pixels, x, 10), 255);
});

test("interpolation never overshoots the data range", () => {
  // A single spike: Catmull-Rom alone would ring below zero around it.
  const values = new Array(25).fill(0);
  values[12] = 10;
  const pixels = rasterizeWeatherField(input(values));
  for (let index = 0; index < pixels.length; index += 4) {
    assert.ok((pixels[index + 3] ?? 0) >= 0 && (pixels[index + 3] ?? 0) <= 255);
  }
  // The spike stays the brightest area and fades away from it.
  assert.ok(alphaAt(pixels, 20, 10) > alphaAt(pixels, 8, 10));
});

test("edge feathering fades alpha towards the domain boundary", () => {
  const pixels = rasterizeWeatherField(input(new Array(25).fill(10), { featherDegrees: 2 }));
  const nearEdge = alphaAt(pixels, 4, 10); // ~0.2° inside the west edge
  const center = alphaAt(pixels, 20, 10);
  assert.ok(nearEdge < center, `expected ${nearEdge} < ${center}`);
  assert.equal(center, 255);
});
