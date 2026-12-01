/// <reference lib="webworker" />

import { rasterizeWeatherField } from "./weather-field-raster";
import type {
  WeatherOverlayRequest,
  WeatherOverlayResponse,
} from "./weather-overlay-protocol";

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.addEventListener("message", (event: MessageEvent<WeatherOverlayRequest>) => {
  const request = event.data;
  const pixels = rasterizeWeatherField(request);
  const response: WeatherOverlayResponse = {
    requestId: request.requestId,
    width: request.width,
    height: request.height,
    pixels,
  };
  workerScope.postMessage(response, [pixels.buffer]);
});

export {};
