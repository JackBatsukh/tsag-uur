import type { FieldRasterInput } from "./weather-field-raster";

export interface WeatherOverlayRequest extends FieldRasterInput {
  readonly requestId: number;
}

export interface WeatherOverlayResponse {
  readonly requestId: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8ClampedArray;
}
