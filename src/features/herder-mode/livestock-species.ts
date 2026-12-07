/**
 * Movement parameters for the missing-livestock estimate, one entry per
 * species. Every number here is an approximate starting point drawn from
 * general herding descriptions (animals graze slowly and spread out in calm
 * weather; in strong wind and snow they turn tail to the wind and keep
 * walking downwind, horses and camels much farther than sheep or yaks).
 * None of it is field-validated for Mongolian pasture: change the numbers
 * here, not in the model, and keep `livestock-estimate.test.ts` passing.
 */

export interface LivestockSpecies {
  readonly id: "sheep" | "goat" | "cattle" | "yak" | "horse" | "camel";
  /** The form value and message text. */
  readonly labelMn: string;
  /** Default of the search-radius slider, km. */
  readonly defaultRadiusKm: number;
  /**
   * How fast the herd spreads out while grazing, as Gaussian variance per
   * hour (km²/h). After t hours the 1-sigma spread from grazing alone is
   * sqrt(grazeSpreadKm2PerHour · t): sheep 0.3 → ~1.9 km after 12 h.
   */
  readonly grazeSpreadKm2PerHour: number;
  /** Sustained wind (m/s) below which there is no downwind drift. */
  readonly driftStartWindMps: number;
  /** Downwind walking speed gained per m/s of wind above the start (km/h). */
  readonly driftKmhPerMps: number;
  /** Fastest sustained downwind drift (km/h). */
  readonly maxDriftKmh: number;
  /** Walking speed in the direction the herder saw them going (km/h). */
  readonly observedWalkKmh: number;
}

export const LIVESTOCK_SPECIES: readonly LivestockSpecies[] = [
  { id: "sheep", labelMn: "Хонь", defaultRadiusKm: 10, grazeSpreadKm2PerHour: 0.3, driftStartWindMps: 6, driftKmhPerMps: 0.2, maxDriftKmh: 2.5, observedWalkKmh: 0.6 },
  { id: "goat", labelMn: "Ямаа", defaultRadiusKm: 10, grazeSpreadKm2PerHour: 0.35, driftStartWindMps: 6, driftKmhPerMps: 0.2, maxDriftKmh: 2.5, observedWalkKmh: 0.7 },
  // Cattle and yaks hold their ground longer in wind than small stock.
  { id: "cattle", labelMn: "Үхэр", defaultRadiusKm: 12, grazeSpreadKm2PerHour: 0.3, driftStartWindMps: 7, driftKmhPerMps: 0.15, maxDriftKmh: 2, observedWalkKmh: 0.6 },
  { id: "yak", labelMn: "Сарлаг", defaultRadiusKm: 12, grazeSpreadKm2PerHour: 0.3, driftStartWindMps: 9, driftKmhPerMps: 0.12, maxDriftKmh: 1.6, observedWalkKmh: 0.6 },
  // Horses and camels range widely even in calm weather.
  { id: "horse", labelMn: "Адуу", defaultRadiusKm: 30, grazeSpreadKm2PerHour: 1.5, driftStartWindMps: 7, driftKmhPerMps: 0.35, maxDriftKmh: 4, observedWalkKmh: 1.5 },
  { id: "camel", labelMn: "Тэмээ", defaultRadiusKm: 25, grazeSpreadKm2PerHour: 1.0, driftStartWindMps: 8, driftKmhPerMps: 0.25, maxDriftKmh: 3, observedWalkKmh: 1.2 },
];

/** Falling snow makes drifting animals keep walking: drift × (1 + this). */
export const SNOW_DRIFT_BOOST = 0.3;
/** Snowfall per hour (cm) that counts as falling snow. */
export const SNOW_HOUR_CM = 0.1;
/** The observed heading fades with this e-folding time (hours). */
export const OBSERVED_HEADING_HOURS = 3;
/** Uncertainty of the last-seen point itself (1 sigma, km). */
export const SIGHTING_SIGMA_KM = 0.3;
/**
 * Drift distance is uncertain: the spread along the drift axis grows by this
 * fraction of the drifted distance, and across it by the cross fraction
 * (gusts, turning, terrain the model does not know).
 */
export const DRIFT_ALONG_UNCERTAINTY = 0.35;
export const DRIFT_CROSS_UNCERTAINTY = 0.2;
/** Probability held by each ring drawn on the map. */
export const RING_PROBABILITIES = [0.5, 0.8, 0.95] as const;
/** Slider bounds, km. */
export const MIN_RADIUS_KM = 2;
export const MAX_RADIUS_KM = 100;

export function speciesByLabel(labelMn: string): LivestockSpecies {
  return LIVESTOCK_SPECIES.find((species) => species.labelMn === labelMn) ?? LIVESTOCK_SPECIES[0]!;
}
