import type { CropType } from "./types.ts";

/**
 * Every threshold the farmer advice uses, in one place. These are common
 * extension-service rules of thumb, not Mongolian official thresholds, and
 * they have not been validated against Mongolian field trials. The UI says so.
 */
export const FARM_RULES = Object.freeze({
  frost: {
    /** 2 m air minimum at or below this: frost damage is likely. */
    avoidAtOrBelowC: 0,
    /**
     * Plant and soil surfaces can be 2–4 °C colder than 2 m air on clear,
     * calm nights (radiative frost), so 0–2 °C at 2 m is already a warning.
     */
    watchAtOrBelowC: 2,
  },
  spray: {
    /**
     * Wind 3–15 km/h (≈0.8–4.2 m/s): below that, inversions let fine
     * droplets hang and drift; above it, drift off target. Delta T 2–8 °C:
     * below 2 droplets stay too long, above 8 they evaporate before landing.
     * Source: GRDC (Australia) spray application guidance.
     */
    windMinMps: 0.8,
    windMaxMps: 4.2,
    gustMaxMps: 7,
    deltaTMinC: 2,
    deltaTMaxC: 8,
    tempMinC: 5,
    tempMaxC: 28,
    /** No rain in the hour itself and this many hours after (rainfastness). */
    dryHoursAfter: 2,
    /** Shorter runs of good hours are not worth showing. */
    minWindowHours: 2,
  },
  planting: {
    /** Daily mean soil temperature at 6 cm must stay at or above the crop minimum this many days in a row. */
    warmDaysInARow: 3,
    /** More rain than this on a day makes the field too wet to work. */
    maxRainMm: 10,
  },
  harvest: {
    maxRainMm: 1,
    /** Heavy rain the day before leaves the crop and soil wet. */
    maxRainDayBeforeMm: 5,
    maxGustMps: 12,
  },
  irrigation: {
    /** Rain expected in the next 3 days that makes waiting the better choice. */
    rainSoonMm: 5,
    /** Past-7-day ET₀ minus rain above this suggests checking for water stress. */
    deficitWatchMm: 15,
  },
  wind: {
    /**
     * Gusts at or above this can damage crops, covers and greenhouses. This is
     * Tsag-uur's own screen, not an official NAMEM warning level.
     */
    damagingGustMps: 15,
  },
  /** WMO weather codes for thunderstorms with hail (96 slight, 99 heavy). */
  hailWeatherCodes: [96, 99] as readonly number[],
  /** Mean 6 cm soil temperature below this for the whole week: no field season. */
  frozenSoilC: 0,
});

export interface CropRule {
  /** Minimum soil temperature for reliable germination or sprouting, °C at 6 cm. */
  readonly minSoilTempC: number | null;
  /** Young plants are killed by light frost; a frost in the planting window rules it out. */
  readonly frostSensitive: boolean;
}

/**
 * Commonly cited minimum soil temperatures for germination/sprouting.
 * Greenhouse crops depend on the greenhouse, not the outside soil.
 */
export const CROP_RULES: Readonly<Record<CropType, CropRule>> = Object.freeze({
  wheat: { minSoilTempC: 5, frostSensitive: false },
  potato: { minSoilTempC: 8, frostSensitive: true },
  carrot: { minSoilTempC: 7, frostSensitive: false },
  cabbage: { minSoilTempC: 7, frostSensitive: false },
  onion: { minSoilTempC: 5, frostSensitive: false },
  "greenhouse-vegetables": { minSoilTempC: null, frostSensitive: true },
});

/**
 * Wet-bulb temperature from air temperature and relative humidity at
 * sea-level pressure (Stull 2011, valid for RH 5–99 %, T −20–50 °C).
 */
export function wetBulbC(tempC: number, humidityPercent: number): number {
  const rh = Math.min(99, Math.max(5, humidityPercent));
  return tempC * Math.atan(0.151977 * Math.sqrt(rh + 8.313659))
    + Math.atan(tempC + rh)
    - Math.atan(rh - 1.676331)
    + 0.00391838 * rh ** 1.5 * Math.atan(0.023101 * rh)
    - 4.686035;
}

/** Delta T = dry-bulb minus wet-bulb, the evaporation index used for spraying. */
export function deltaTC(tempC: number, humidityPercent: number): number {
  return tempC - wetBulbC(tempC, humidityPercent);
}
