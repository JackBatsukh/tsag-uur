/**
 * Terrain for the missing-livestock estimate: elevation from static 1°x1°
 * tiles under /data/dem (SRTM and GMTED2010 via the AWS Terrain Tiles,
 * averaged to 0.02°, about 2 km) and major rivers and lakes (Natural Earth,
 * public domain). Both are built offline by scripts/data and served as
 * static files, so a search needs no API call and no rate limit applies.
 *
 * Pure functions, no I/O; the browser store fetches the tiles.
 */

/** Grid cell, degrees (~2.2 km north-south, ~1.5 km east-west at 48° N). */
export const DEM_CELL_DEG = 0.02;
/** Cells per side of one 1°x1° tile file (int16 little-endian, rows south to north). */
export const DEM_TILE_CELLS = 50;
/** Area the tiles cover, whole degrees. */
export const DEM_BOUNDS = { south: 40, north: 54, west: 86, east: 122 } as const;
/** Search radii are rounded up to one of these so a stored grid can be reused. */
export const TERRAIN_RADII_KM = [15, 30, 60, 100] as const;

const KM_PER_DEGREE = 111.32;
const DEG = Math.PI / 180;

export interface TerrainGrid {
  /** South-west corner of the grid's first cell, degrees. */
  readonly south: number;
  readonly west: number;
  readonly cellDeg: number;
  readonly rows: number;
  readonly columns: number;
  /** Row-major from the south-west, metres at cell centres. */
  readonly elevationsM: readonly number[];
  readonly source: string;
}

export interface WaterFeatures {
  readonly source: string;
  /** River centre lines: name and [lon, lat] points. */
  readonly rivers: readonly { readonly n: string; readonly c: readonly (readonly [number, number])[] }[];
  /** Lake outlines (closed rings): name and [lon, lat] points. */
  readonly lakes: readonly { readonly n: string; readonly c: readonly (readonly [number, number])[] }[];
}

export function terrainRadiusFor(searchRadiusKm: number): number {
  return TERRAIN_RADII_KM.find((radius) => radius >= searchRadiusKm) ?? TERRAIN_RADII_KM[TERRAIN_RADII_KM.length - 1]!;
}

function kmPerLongitude(latitude: number): number {
  return KM_PER_DEGREE * Math.max(0.2, Math.cos(latitude * DEG));
}

/** Cell index range [first, last] covering lo..hi degrees from base, clipped to the tiles. */
function cellRange(lo: number, hi: number, base: number, min: number, max: number): [number, number] | null {
  const first = Math.max(Math.floor((lo - base) / DEM_CELL_DEG), Math.round((min - base) / DEM_CELL_DEG));
  const last = Math.min(Math.floor((hi - base) / DEM_CELL_DEG), Math.round((max - base) / DEM_CELL_DEG) - 1);
  return first <= last ? [first, last] : null;
}

function terrainBox(latitude: number, longitude: number, radiusKm: number) {
  const dLat = radiusKm / KM_PER_DEGREE;
  const dLon = radiusKm / kmPerLongitude(latitude);
  const rows = cellRange(latitude - dLat, latitude + dLat, 0, DEM_BOUNDS.south, DEM_BOUNDS.north);
  const columns = cellRange(longitude - dLon, longitude + dLon, 0, DEM_BOUNDS.west, DEM_BOUNDS.east);
  return rows && columns ? { rows, columns } : null;
}

/** The tile names ("lat_lon" of the south-west corner) a search needs; empty outside the area. */
export function demTilesFor(latitude: number, longitude: number, radiusKm: number): string[] {
  const box = terrainBox(latitude, longitude, radiusKm);
  if (!box) return [];
  const names: string[] = [];
  for (let lat = Math.floor(box.rows[0] / DEM_TILE_CELLS); lat <= Math.floor(box.rows[1] / DEM_TILE_CELLS); lat += 1) {
    for (let lon = Math.floor(box.columns[0] / DEM_TILE_CELLS); lon <= Math.floor(box.columns[1] / DEM_TILE_CELLS); lon += 1) {
      names.push(`${lat}_${lon}`);
    }
  }
  return names;
}

/**
 * Crops the cells around a point out of the loaded tiles. Null when a tile is
 * missing or holds the wrong number of cells.
 */
export function assembleTerrain(
  latitude: number,
  longitude: number,
  radiusKm: number,
  tiles: ReadonlyMap<string, Int16Array>,
): TerrainGrid | null {
  const box = terrainBox(latitude, longitude, radiusKm);
  if (!box) return null;
  const [row0, row1] = box.rows;
  const [column0, column1] = box.columns;
  const elevationsM: number[] = [];
  for (let row = row0; row <= row1; row += 1) {
    const tileLat = Math.floor(row / DEM_TILE_CELLS);
    for (let column = column0; column <= column1; column += 1) {
      const tileLon = Math.floor(column / DEM_TILE_CELLS);
      const tile = tiles.get(`${tileLat}_${tileLon}`);
      if (!tile || tile.length !== DEM_TILE_CELLS * DEM_TILE_CELLS) return null;
      elevationsM.push(tile[(row - tileLat * DEM_TILE_CELLS) * DEM_TILE_CELLS + (column - tileLon * DEM_TILE_CELLS)]!);
    }
  }
  return {
    south: Number((row0 * DEM_CELL_DEG).toFixed(4)),
    west: Number((column0 * DEM_CELL_DEG).toFixed(4)),
    cellDeg: DEM_CELL_DEG,
    rows: row1 - row0 + 1,
    columns: column1 - column0 + 1,
    elevationsM,
    source: "SRTM, GMTED2010 (AWS Terrain Tiles), 0.02°",
  };
}

/**
 * Elevation sampler in the estimate's local frame (km east/north of the
 * sighting). Bilinear between cell centres; null outside the grid.
 */
export function terrainSampler(
  grid: TerrainGrid,
  origin: { readonly latitude: number; readonly longitude: number },
): ((x: number, y: number) => number | null) | null {
  const { rows, columns, cellDeg, elevationsM } = grid;
  if (rows < 2 || columns < 2 || elevationsM.length !== rows * columns || !(cellDeg > 0)) return null;
  const perLon = kmPerLongitude(origin.latitude);
  return (x, y) => {
    const gx = (origin.longitude + x / perLon - grid.west) / cellDeg - 0.5;
    const gy = (origin.latitude + y / KM_PER_DEGREE - grid.south) / cellDeg - 0.5;
    if (!(gx >= 0 && gy >= 0 && gx <= columns - 1 && gy <= rows - 1)) return null;
    const column = Math.min(columns - 2, Math.floor(gx));
    const row = Math.min(rows - 2, Math.floor(gy));
    const fx = gx - column;
    const fy = gy - row;
    const a = elevationsM[row * columns + column]!;
    const b = elevationsM[row * columns + column + 1]!;
    const c = elevationsM[(row + 1) * columns + column]!;
    const d = elevationsM[(row + 1) * columns + column + 1]!;
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
}

/** Lines and polygons of the water features in local km, near the sighting. */
export interface LocalWater {
  /** River segments as [x1, y1, x2, y2] km. */
  readonly segments: readonly (readonly [number, number, number, number])[];
  /** Lake rings in km (closed). */
  readonly lakes: readonly (readonly (readonly [number, number])[])[];
  /** Names of the rivers and lakes within reach, for the explanation. */
  readonly names: readonly string[];
}

export function localWater(
  water: WaterFeatures,
  origin: { readonly latitude: number; readonly longitude: number },
  reachKm: number,
): LocalWater {
  const perLon = kmPerLongitude(origin.latitude);
  const toKm = ([lon, lat]: readonly [number, number]): [number, number] => [
    (lon - origin.longitude) * perLon,
    (lat - origin.latitude) * KM_PER_DEGREE,
  ];
  const segments: [number, number, number, number][] = [];
  const lakes: [number, number][][] = [];
  const names = new Set<string>();
  for (const river of water.rivers) {
    let used = false;
    for (let index = 0; index < river.c.length - 1; index += 1) {
      const a = toKm(river.c[index]!);
      const b = toKm(river.c[index + 1]!);
      // Keep any segment whose bounding box touches the area: a long straight
      // river segment can cross it with both ends outside.
      if (Math.max(a[0], b[0]) < -reachKm || Math.min(a[0], b[0]) > reachKm
        || Math.max(a[1], b[1]) < -reachKm || Math.min(a[1], b[1]) > reachKm) continue;
      segments.push([a[0], a[1], b[0], b[1]]);
      used = true;
    }
    if (used && river.n) names.add(river.n);
  }
  for (const lake of water.lakes) {
    const ring = lake.c.map(toKm);
    const xs = ring.map(([x]) => x);
    const ys = ring.map(([, y]) => y);
    if (Math.max(...xs) < -reachKm || Math.min(...xs) > reachKm || Math.max(...ys) < -reachKm || Math.min(...ys) > reachKm) continue;
    lakes.push(ring);
    if (lake.n) names.add(lake.n);
  }
  return { segments, lakes, names: [...names] };
}

/** Where segment p→q first crosses a river or a lake shore, as a fraction of the step; null if it does not. */
export function firstWaterCrossing(water: LocalWater, px: number, py: number, qx: number, qy: number): number | null {
  let best: number | null = null;
  const consider = (x1: number, y1: number, x2: number, y2: number) => {
    const rx = qx - px;
    const ry = qy - py;
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denominator = rx * sy - ry * sx;
    if (Math.abs(denominator) < 1e-12) return;
    const t = ((x1 - px) * sy - (y1 - py) * sx) / denominator;
    const u = ((x1 - px) * ry - (y1 - py) * rx) / denominator;
    if (t > 1e-9 && t <= 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  };
  for (const [x1, y1, x2, y2] of water.segments) {
    // Cheap reject on bounding boxes before the exact test.
    if (Math.max(x1, x2) < Math.min(px, qx) || Math.min(x1, x2) > Math.max(px, qx)
      || Math.max(y1, y2) < Math.min(py, qy) || Math.min(y1, y2) > Math.max(py, qy)) continue;
    consider(x1, y1, x2, y2);
  }
  for (const ring of water.lakes) {
    for (let index = 0; index < ring.length - 1; index += 1) {
      const [x1, y1] = ring[index]!;
      const [x2, y2] = ring[index + 1]!;
      if (Math.max(x1, x2) < Math.min(px, qx) || Math.min(x1, x2) > Math.max(px, qx)
        || Math.max(y1, y2) < Math.min(py, qy) || Math.min(y1, y2) > Math.max(py, qy)) continue;
      consider(x1, y1, x2, y2);
    }
  }
  return best;
}

/**
 * Rivers and lakes are open water from about late April to October; in the
 * other months they freeze and animals cross them (Ulaanbaatar time).
 */
export function isIceFreeSeason(iso: string): boolean {
  const local = new Date(Date.parse(iso) + 8 * 60 * 60 * 1_000);
  const month = local.getUTCMonth() + 1;
  return month >= 5 && month <= 10;
}
