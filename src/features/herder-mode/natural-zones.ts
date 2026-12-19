/**
 * Natural zones and grazing seasons for the missing-livestock estimate.
 *
 * The zone grid (public/data/mn-zones.json, 0.1° cells) groups the RESOLVE
 * Ecoregions 2017 polygons (CC-BY 4.0) into six zones; it is built offline
 * by scripts/data/build-natural-zones.py. Ecoregions are coarse: a "forest"
 * cell can hold open slopes and a "steppe" cell a grove, which the UI says.
 *
 * Pure functions, no I/O.
 */

export const NATURAL_ZONES = ["alpine", "forest", "forest-steppe", "steppe", "desert-steppe", "desert"] as const;
export type NaturalZone = (typeof NATURAL_ZONES)[number];

export const NATURAL_ZONE_LABELS_MN: Readonly<Record<NaturalZone, string>> = {
  alpine: "Өндөр уулын бүс",
  forest: "Тайга, уулын ойн бүс",
  "forest-steppe": "Ойт хээрийн бүс",
  steppe: "Хээрийн бүс",
  "desert-steppe": "Цөлөрхөг хээрийн бүс",
  desert: "Цөлийн бүс",
};

/** The file as served: run-length pairs [code, count], code 0 = no zone, k = zones[k − 1]. */
export interface NaturalZoneFile {
  readonly source: string;
  readonly south: number;
  readonly west: number;
  readonly cellDeg: number;
  readonly rows: number;
  readonly columns: number;
  readonly zones: readonly string[];
  readonly rle: readonly number[];
}

export interface NaturalZoneMap {
  readonly south: number;
  readonly west: number;
  readonly cellDeg: number;
  readonly rows: number;
  readonly columns: number;
  /** One code per cell, row-major from the south-west; 0 = none. */
  readonly codes: Uint8Array;
  /** Zone for each code (index 0 unused). */
  readonly zones: readonly (NaturalZone | null)[];
}

/** Decodes the run-length file; null when it is malformed. */
export function decodeNaturalZones(file: NaturalZoneFile): NaturalZoneMap | null {
  const total = file.rows * file.columns;
  if (!(file.cellDeg > 0) || !Number.isInteger(total) || total <= 0 || !Array.isArray(file.rle) || file.rle.length % 2) return null;
  const codes = new Uint8Array(total);
  let position = 0;
  for (let index = 0; index < file.rle.length; index += 2) {
    const code = file.rle[index]!;
    const count = file.rle[index + 1]!;
    if (!Number.isInteger(count) || count < 0 || position + count > total) return null;
    codes.fill(code, position, position + count);
    position += count;
  }
  if (position !== total) return null;
  const zones = [null, ...file.zones.map((zone) => ((NATURAL_ZONES as readonly string[]).includes(zone) ? zone as NaturalZone : null))];
  return { south: file.south, west: file.west, cellDeg: file.cellDeg, rows: file.rows, columns: file.columns, codes, zones };
}

export function naturalZoneAt(map: NaturalZoneMap, latitude: number, longitude: number): NaturalZone | null {
  const row = Math.floor((latitude - map.south) / map.cellDeg);
  const column = Math.floor((longitude - map.west) / map.cellDeg);
  if (!(row >= 0 && row < map.rows && column >= 0 && column < map.columns)) return null;
  return map.zones[map.codes[row * map.columns + column]!] ?? null;
}

export type GrazingSeason = "summer-autumn" | "winter-spring";

/**
 * Mongolian grazing seasons as in Lkhamaachin et al. (2026): summer–autumn
 * May–October, winter–spring November–April (Ulaanbaatar time).
 */
export function grazingSeason(iso: string): GrazingSeason {
  const month = new Date(Date.parse(iso) + 8 * 60 * 60 * 1_000).getUTCMonth() + 1;
  return month >= 5 && month <= 10 ? "summer-autumn" : "winter-spring";
}
