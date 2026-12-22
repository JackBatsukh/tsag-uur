/**
 * Where a wheat field is in its year, and what matters at that point. The
 * dates and temperatures here come from published sources named next to
 * each value; none is a Mongolian official threshold, and the UI says so.
 */

export type WheatStage =
  | "not-sown"
  | "emergence"
  | "tillering"
  | "heading"
  | "flowering"
  | "grain-fill"
  | "ripe"
  | "harvested";

export const WHEAT_STAGES: readonly WheatStage[] = [
  "not-sown", "emergence", "tillering", "heading", "flowering", "grain-fill", "ripe", "harvested",
];

export const WHEAT_STAGE_LABELS_MN: Readonly<Record<WheatStage, string>> = {
  "not-sown": "Тариагүй",
  emergence: "Соёолсон",
  tillering: "Бутлалт",
  heading: "Түрүүлэлт",
  flowering: "Цэцэглэлт",
  "grain-fill": "Үр бүрдэлт",
  ripe: "Боловсорсон",
  harvested: "Хураасан",
};

/**
 * Spring wheat in Mongolia is sown in May and harvested in September
 * (World Bank 1995, report 13882-MOG; FAO GIEWS country briefs), a crop of
 * about 90–110 frost-free days. The months in between are spread over that
 * season, so this is a guess to start from; the farmer's own pick wins.
 */
const USUAL_STAGE_BY_MONTH: Readonly<Record<number, WheatStage>> = {
  1: "not-sown", 2: "not-sown", 3: "not-sown", 4: "not-sown", 5: "not-sown",
  6: "tillering", 7: "heading", 8: "grain-fill", 9: "ripe",
  10: "harvested", 11: "harvested", 12: "harvested",
};

export function usualWheatStage(today: string): WheatStage {
  return USUAL_STAGE_BY_MONTH[Number(today.slice(5, 7))] ?? "not-sown";
}

/** Months 11–3: the field rests; nothing is growing whatever the soil does. */
export function isWinterMonth(today: string): boolean {
  const month = Number(today.slice(5, 7));
  return month >= 11 || month <= 3;
}

/**
 * 72 % of hail days in Mongolia fall in June–August (Lkhamjav et al. 2017,
 * 61 stations, 1984–2013). Outside May–September hail is not mentioned.
 */
export function isHailSeason(today: string): boolean {
  const month = Number(today.slice(5, 7));
  return month >= 5 && month <= 9;
}

/** Whole months from today until May, the usual sowing month. */
export function monthsUntilSowing(today: string): number {
  const month = Number(today.slice(5, 7));
  return month <= 5 ? 5 - month : 17 - month;
}

/**
 * Air temperature that injures wheat when held about 2 hours, by stage
 * (US extension guidance: Missouri IPM for tillering, 12 °F; Penn State for
 * boot, 28 °F, and flowering, 30 °F; Kentucky for dough, 28 °F). These are
 * canopy temperatures; the forecast gives 2 m air, which on clear calm
 * nights is warmer, so the advice warns from 2 °C above them.
 */
export const WHEAT_FROST_INJURY_C: Readonly<Partial<Record<WheatStage, number>>> = {
  emergence: -11,
  tillering: -11,
  heading: -2,
  flowering: -1,
  "grain-fill": -2,
};

/** The one thing to keep in mind at each stage, in one short line. */
export const WHEAT_STAGE_FOCUS_MN: Readonly<Record<WheatStage, string>> = {
  // Mongolian trials: soil moisture at germination and tillering matters most for yield (World Bank 1995).
  "not-sown": "Хөрс гэсэж, дулаарч, чийгтэй үед тарина.",
  emergence: "Соёолох, бутлах үед хөрсний чийг ургацад хамгийн их нөлөөтэй.",
  tillering: "Хөрсний чийг, хогийн ургамлыг хянах үе.",
  // Alberta Agriculture: spring wheat is most sensitive to water shortage at flowering.
  heading: "Ус, хяруунд мэдрэмтгий болж байна: −2° хортой.",
  flowering: "Ус, хяруунд хамгийн мэдрэмтгий үе: −1° хортой.",
  "grain-fill": "Үр дүүрч байна: хүчтэй бороо, мөндөр, −2° хяруу хортой.",
  ripe: "Хуурай, салхи багатай өдөр хураана.",
  harvested: "Ургац хураасан. Талбай ирэх хавар хүртэл амарна.",
};

/** Stages with a standing green crop. */
export function hasGrowingCrop(stage: WheatStage): boolean {
  return stage !== "not-sown" && stage !== "ripe" && stage !== "harvested";
}

export function isWheatStage(value: unknown): value is WheatStage {
  return typeof value === "string" && (WHEAT_STAGES as readonly string[]).includes(value);
}
