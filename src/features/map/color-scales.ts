import type { WeatherLayerId } from "@/features/weather-data";

export type Rgba = readonly [red: number, green: number, blue: number, alpha: number];

export interface NumericColorStop {
  readonly value: number;
  readonly color: Rgba;
}

export interface MapLayerPresentation {
  readonly labelMn: string;
  readonly unit: string;
  readonly minimum: number;
  readonly maximum: number;
  readonly gradient: string;
}

/**
 * Field colour scales. The overlay canvas is composited with
 * `mix-blend-mode: multiply` over a greyscale basemap, so colours tint the
 * map while roads, borders and labels stay legible. Alpha controls how
 * strongly a value tints: "nothing happening" values (no rain, no snow) are
 * fully transparent.
 */
const COLOR_SCALES: Readonly<Record<WeatherLayerId, readonly NumericColorStop[]>> = {
  temperature: [
    { value: -40, color: [118, 52, 168, 0.92] },
    { value: -30, color: [74, 62, 196, 0.92] },
    { value: -20, color: [52, 112, 222, 0.9] },
    { value: -10, color: [62, 170, 232, 0.88] },
    { value: -2, color: [126, 214, 232, 0.86] },
    { value: 2, color: [156, 226, 206, 0.86] },
    { value: 8, color: [178, 226, 138, 0.86] },
    { value: 14, color: [228, 230, 104, 0.88] },
    { value: 20, color: [250, 198, 72, 0.9] },
    { value: 26, color: [244, 136, 56, 0.9] },
    { value: 32, color: [222, 72, 56, 0.92] },
    { value: 40, color: [164, 28, 72, 0.94] },
  ],
  "wind-speed": [
    { value: 0, color: [156, 202, 232, 0.8] },
    { value: 3, color: [110, 200, 204, 0.82] },
    { value: 6, color: [124, 210, 140, 0.84] },
    { value: 9, color: [228, 226, 102, 0.86] },
    { value: 12, color: [246, 168, 72, 0.88] },
    { value: 16, color: [230, 92, 72, 0.9] },
    { value: 21, color: [190, 52, 122, 0.92] },
    { value: 28, color: [128, 40, 164, 0.94] },
  ],
  precipitation: [
    { value: 0, color: [160, 215, 245, 0] },
    { value: 0.05, color: [160, 215, 245, 0.38] },
    { value: 0.3, color: [92, 170, 236, 0.7] },
    { value: 1, color: [52, 120, 222, 0.82] },
    { value: 2.5, color: [62, 190, 112, 0.86] },
    { value: 5, color: [240, 208, 62, 0.88] },
    { value: 10, color: [230, 92, 52, 0.9] },
    { value: 20, color: [168, 40, 132, 0.92] },
  ],
  snowfall: [
    { value: 0, color: [200, 215, 250, 0] },
    { value: 0.02, color: [200, 215, 250, 0.42] },
    { value: 0.15, color: [152, 172, 246, 0.66] },
    { value: 0.5, color: [118, 120, 232, 0.8] },
    { value: 1.2, color: [150, 80, 212, 0.86] },
    { value: 3, color: [204, 62, 170, 0.9] },
  ],
  humidity: [
    { value: 10, color: [236, 198, 138, 0.82] },
    { value: 30, color: [226, 224, 160, 0.8] },
    { value: 50, color: [160, 214, 172, 0.8] },
    { value: 70, color: [100, 186, 212, 0.82] },
    { value: 90, color: [70, 122, 202, 0.86] },
    { value: 100, color: [62, 82, 172, 0.88] },
  ],
  pressure: [
    { value: 970, color: [122, 62, 172, 0.84] },
    { value: 990, color: [82, 120, 210, 0.82] },
    { value: 1005, color: [112, 194, 216, 0.8] },
    { value: 1015, color: [172, 220, 152, 0.8] },
    { value: 1025, color: [240, 214, 110, 0.82] },
    { value: 1040, color: [230, 122, 82, 0.86] },
    { value: 1050, color: [190, 60, 72, 0.88] },
  ],
};

const LAYER_LABELS: Readonly<Record<WeatherLayerId, Readonly<{ labelMn: string; unit: string }>>> = {
  temperature: { labelMn: "Температур", unit: "°C" },
  "wind-speed": { labelMn: "Салхины хурд", unit: "м/с" },
  precipitation: { labelMn: "Цагийн хур тунадас", unit: "мм/ц" },
  snowfall: { labelMn: "Цагийн цас", unit: "см/ц" },
  humidity: { labelMn: "Харьцангуй чийгшил", unit: "%" },
  pressure: { labelMn: "Далайн түвшний даралт", unit: "гПа" },
};

/** CSS gradient generated from the same stops the map uses, so the legend always matches. */
function legendGradient(stops: readonly NumericColorStop[]): string {
  const first = stops[0]?.value ?? 0;
  const span = (stops.at(-1)?.value ?? 1) - first || 1;
  const parts = stops.map(({ value, color }) => {
    // Show near-transparent "none" stops faintly so the legend start stays visible.
    const alpha = Math.max(0.12, color[3]);
    const position = ((value - first) / span) * 100;
    return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha}) ${position.toFixed(1)}%`;
  });
  return `linear-gradient(90deg, ${parts.join(", ")})`;
}

export const MAP_LAYER_PRESENTATION: Readonly<
  Record<WeatherLayerId, MapLayerPresentation>
> = Object.fromEntries(
  (Object.keys(COLOR_SCALES) as WeatherLayerId[]).map((layer) => {
    const stops = COLOR_SCALES[layer];
    return [
      layer,
      {
        ...LAYER_LABELS[layer],
        minimum: stops[0]?.value ?? 0,
        maximum: stops.at(-1)?.value ?? 0,
        gradient: legendGradient(stops),
      },
    ];
  }),
) as Record<WeatherLayerId, MapLayerPresentation>;

export function colorScaleForWeatherLayer(
  layer: WeatherLayerId,
): readonly NumericColorStop[] {
  return COLOR_SCALES[layer];
}

/** Number of entries in a colour lookup table. */
export const COLOR_LUT_SIZE = 512;

/**
 * Precomputes a colour lookup table (RGBA bytes) spanning the scale's value
 * range, so per-pixel colouring is a single array read instead of a stop
 * search. Values outside the range clamp to the end colours.
 */
export function colorLookupTable(layer: WeatherLayerId): Uint8ClampedArray {
  const stops = COLOR_SCALES[layer];
  const minimum = stops[0]?.value ?? 0;
  const maximum = stops.at(-1)?.value ?? 1;
  const table = new Uint8ClampedArray(COLOR_LUT_SIZE * 4);
  let upperIndex = 1;
  for (let entry = 0; entry < COLOR_LUT_SIZE; entry += 1) {
    const value = minimum + ((maximum - minimum) * entry) / (COLOR_LUT_SIZE - 1);
    while (upperIndex < stops.length - 1 && value > (stops[upperIndex]?.value ?? value)) {
      upperIndex += 1;
    }
    const lower = stops[upperIndex - 1] ?? stops[0];
    const upper = stops[upperIndex] ?? lower;
    if (!lower || !upper) continue;
    const span = upper.value - lower.value;
    const amount = span === 0 ? 0 : Math.min(1, Math.max(0, (value - lower.value) / span));
    const offset = entry * 4;
    table[offset] = lower.color[0] + (upper.color[0] - lower.color[0]) * amount;
    table[offset + 1] = lower.color[1] + (upper.color[1] - lower.color[1]) * amount;
    table[offset + 2] = lower.color[2] + (upper.color[2] - lower.color[2]) * amount;
    table[offset + 3] = (lower.color[3] + (upper.color[3] - lower.color[3]) * amount) * 255;
  }
  return table;
}
