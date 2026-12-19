/**
 * Movement parameters for the missing-livestock estimate, one entry per
 * species. Change the numbers here, not in the model, and keep
 * `tests/livestock-estimate.test.ts` passing.
 *
 * Where the numbers come from (none is field-validated for lost animals):
 * - Grazing range. GPS-collared small-stock herds in Great Gobi B stayed
 *   mostly within ~5 km of camp (Regional Environmental Change 2023); larger
 *   stock often graze more than 10 km from camp (Gobi Gurvansaikhan studies).
 * - Storm drift. Livestock drift downwind in storms until a barrier (fence,
 *   gully, river) stops them (Tasmania DNRE; NDSU extension). A Mongolian
 *   expert describes animals running with the wind to seek shelter.
 * - Horses run far when frightened, then settle; they head for water and
 *   familiar pasture (horse-search guides; Przewalski's horse GPS studies).
 * - Herder knowledge confirmed by the project owner: cattle return toward
 *   their camp; camels lie down and wait out a storm; yaks stay in their
 *   valley and barely drift; sheep drift hardest and keep together.
 */

export interface LivestockSpecies {
  readonly id: "sheep" | "goat" | "cattle" | "yak" | "horse" | "camel";
  /** The form value and message text. */
  readonly labelMn: string;
  /** Default of the search-distance slider, km. */
  readonly defaultRadiusKm: number;
  /**
   * How fast the herd spreads out while grazing, as Gaussian variance per
   * hour (km²/h). After t hours the 1-sigma spread from grazing alone is
   * sqrt(grazeSpreadKm2PerHour · t): sheep 0.3 → ~2.7 km after 24 h.
   */
  readonly grazeSpreadKm2PerHour: number;
  /** Sustained wind (m/s) below which there is no downwind drift. */
  readonly driftStartWindMps: number;
  /** Downwind walking speed gained per m/s of wind above the start (km/h). */
  readonly driftKmhPerMps: number;
  /** Fastest sustained downwind drift (km/h). */
  readonly maxDriftKmh: number;
  /**
   * How far the herd's heading strays from straight downwind, 1 sigma in
   * degrees. A tight flock (sheep) keeps a narrow fan; animals that split up
   * or pick their own way (horses, camels, yaks) make a wider one.
   */
  readonly headingSpreadDegrees: number;
  /** Relative uncertainty of how far they walked (1 sigma, fraction). */
  readonly distanceSpread: number;
  /** Walking speed in the direction the herder saw them going (km/h). */
  readonly observedWalkKmh: number;
  /**
   * Speed (km/h) at which the animals walk back toward their camp in hours
   * calm enough not to drift. 0 = no homing.
   */
  readonly homingKmh: number;
  /**
   * Wind (m/s) at or above which the animals stop and wait the storm out
   * instead of drifting; null = they keep drifting.
   */
  readonly stormHaltWindMps: number | null;
  /**
   * Walking speed along the slope in calm hours (km/h): positive = downhill
   * (horses head down to water and valleys), negative = uphill (goats climb
   * to rocky high ground), 0 = no preference.
   */
  readonly slopeBiasKmh: number;
  /** One line for the herder: what the model assumes about this species. */
  readonly behaviourMn: string;
}

export const LIVESTOCK_SPECIES: readonly LivestockSpecies[] = [
  {
    id: "sheep", labelMn: "Хонь", defaultRadiusKm: 10,
    grazeSpreadKm2PerHour: 0.3, driftStartWindMps: 6, driftKmhPerMps: 0.22, maxDriftKmh: 2.5,
    headingSpreadDegrees: 12, distanceSpread: 0.35, observedWalkKmh: 0.6, homingKmh: 0, stormHaltWindMps: null,
    slopeBiasKmh: 0,
    behaviourMn: "Хонь шуурганд салхи даган хамгийн хүчтэй туугдаж, сүргээрээ бөөн явна. Жалга, гол, нуурт тулж зогсдог.",
  },
  {
    id: "goat", labelMn: "Ямаа", defaultRadiusKm: 10,
    grazeSpreadKm2PerHour: 0.35, driftStartWindMps: 6, driftKmhPerMps: 0.18, maxDriftKmh: 2.2,
    headingSpreadDegrees: 18, distanceSpread: 0.4, observedWalkKmh: 0.7, homingKmh: 0, stormHaltWindMps: null,
    slopeBiasKmh: -0.1,
    behaviourMn: "Ямаа хоньтой адил салхи даган туугдах ч арай бага. Хад асга, өндөрлөг рүү авирах нь бий.",
  },
  {
    id: "cattle", labelMn: "Үхэр", defaultRadiusKm: 12,
    grazeSpreadKm2PerHour: 0.6, driftStartWindMps: 8, driftKmhPerMps: 0.12, maxDriftKmh: 1.6,
    headingSpreadDegrees: 22, distanceSpread: 0.4, observedWalkKmh: 0.6, homingKmh: 0.35, stormHaltWindMps: null,
    slopeBiasKmh: 0,
    behaviourMn: "Үхэр салхинд бага туугдаж, тайван үед хотон руугаа буцах хандлагатай.",
  },
  {
    id: "yak", labelMn: "Сарлаг", defaultRadiusKm: 10,
    grazeSpreadKm2PerHour: 0.3, driftStartWindMps: 11, driftKmhPerMps: 0.08, maxDriftKmh: 1,
    headingSpreadDegrees: 25, distanceSpread: 0.4, observedWalkKmh: 0.5, homingKmh: 0.15, stormHaltWindMps: null,
    slopeBiasKmh: 0,
    behaviourMn: "Сарлаг хүйтэн, салхинд тэсвэртэй тул бараг туугдахгүй, хөндийдөө үлддэг.",
  },
  {
    id: "horse", labelMn: "Адуу", defaultRadiusKm: 30,
    grazeSpreadKm2PerHour: 1.5, driftStartWindMps: 7, driftKmhPerMps: 0.35, maxDriftKmh: 5,
    headingSpreadDegrees: 22, distanceSpread: 0.6, observedWalkKmh: 1.5, homingKmh: 0.1, stormHaltWindMps: null,
    slopeBiasKmh: 0.15,
    behaviourMn: "Адуу шуурганд хамгийн хол явж, айвал давхина. Дараа нь ус, таньдаг бэлчээр рүүгээ очдог.",
  },
  {
    id: "camel", labelMn: "Тэмээ", defaultRadiusKm: 25,
    grazeSpreadKm2PerHour: 1.0, driftStartWindMps: 9, driftKmhPerMps: 0.2, maxDriftKmh: 2.5,
    headingSpreadDegrees: 28, distanceSpread: 0.5, observedWalkKmh: 1.2, homingKmh: 0, stormHaltWindMps: 15,
    slopeBiasKmh: 0,
    behaviourMn: "Тэмээ хүчтэй шуурганд сөхрөн хэвтэж хүлээдэг тул бага туугдана. Тайван үед өргөн бэлчдэг.",
  },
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
 * Error of the model wind direction at a point (1 sigma, degrees): a ~10 km
 * model cell misses valleys and ridges. Added to each species' own spread.
 */
export const WIND_DIRECTION_SIGMA_DEGREES = 15;
/**
 * Terrain (only where the elevation grid has data). Slopes are in metres of
 * climb per km along the way the herd is going.
 * - From TERRAIN_TURN_SLOPE up, a drifting herd no longer climbs: it turns
 *   along the slope, so it follows valleys instead of crossing ridges.
 * - Climbing slows it: speed ÷ (1 + slope / TERRAIN_SLOW_SLOPE).
 * - Lee shelter: when the ground LEE_DISTANCE_KM upwind is LEE_RISE_M higher,
 *   the herd is behind a ridge and drifts at LEE_DRIFT_FACTOR of its speed.
 * - Calm-hour slope preference only where the ground slopes more than
 *   SLOPE_BIAS_MIN (flat steppe gives no direction).
 */
export const TERRAIN_TURN_SLOPE = 80;
export const TERRAIN_SLOW_SLOPE = 120;
export const LEE_DISTANCE_KM = 1.5;
export const LEE_RISE_M = 60;
export const LEE_DRIFT_FACTOR = 0.3;
export const SLOPE_BIAS_MIN = 10;
/** Finite-difference half step for the slope, km. */
export const SLOPE_STEP_KM = 0.5;
/** A herd stopped by water stays this share of the step short of the bank. */
export const WATER_STOP_SHARE = 0.9;
/**
 * Winter–spring grazing reach relative to summer–autumn. GPS-collared sheep
 * in forest steppe, steppe and desert steppe walked ~4 km a day in
 * winter–spring and ~6 km in summer–autumn, with no real difference between
 * the zones (Lkhamaachin et al. 2026, Pastoralism 16:15693,
 * doi:10.3389/past.2026.15693). Applied to the grazing spread's distance, so
 * its variance scales by the square. The species values are summer–autumn.
 */
export const WINTER_GRAZE_DISTANCE_RATIO = 4 / 6;
/**
 * Assumption, not a measured herd figure: inside taiga and mountain forest
 * the trees slow the wind near the ground, so a herd there drifts at this
 * share of its open-ground speed.
 */
export const FOREST_DRIFT_FACTOR = 0.5;
/**
 * Grazing direction (owner's request and herders' knowledge, not measured):
 * in calm hours the herd still grazes away from the sighting in one
 * direction, downwind of the speed-weighted wind since the sighting and over
 * the past 7 days, so the zone is a fan, not a circle. The fan's spread is
 * the circular standard deviation of those winds, at most this many degrees.
 */
export const CALM_DIRECTION_MAX_SIGMA_DEGREES = 60;
/** A camp farther than this from the last sighting does not pull (km). */
export const HOME_MAX_KM = 40;
/** Rank of each search zone, innermost first: search here first. */
export const ZONE_PROBABILITIES = [0.5, 0.8, 0.95] as const;
export const ZONE_LABELS_MN = ["Эхлээд хайх", "Дараа нь хайх", "Өргөн хайлт"] as const;
/** Slider bounds, km. */
export const MIN_RADIUS_KM = 2;
export const MAX_RADIUS_KM = 100;

export function speciesByLabel(labelMn: string): LivestockSpecies {
  return LIVESTOCK_SPECIES.find((species) => species.labelMn === labelMn) ?? LIVESTOCK_SPECIES[0]!;
}
