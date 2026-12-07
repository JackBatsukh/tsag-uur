/**
 * Mongolian place names (aimag centres, soums, Ulaanbaatar districts) for
 * offline search and "nearest place" labels. The data is a ~5 KB static file
 * built from GeoNames (CC BY 4.0) by scripts/build-places.mjs and fetched only
 * when a place name is first needed.
 */

export interface Coordinates {
  readonly latitude: number;
  readonly longitude: number;
}

// A plain object, not an enum: tests run under Node's type stripping.
export const PlaceKind = {
  Capital: 0,
  AimagCentre: 1,
  Soum: 2,
  UlaanbaatarDistrict: 3,
} as const;
export type PlaceKind = (typeof PlaceKind)[keyof typeof PlaceKind];

export interface Place extends Coordinates {
  readonly name: string;
  readonly aimag: string;
  readonly kind: PlaceKind;
  /** Lower-cased, letter-folded name used for matching. */
  readonly key: string;
}

export const PLACES_URL = "/data/places-mn.json";
export const PLACES_ATTRIBUTION = "GeoNames, CC BY 4.0";

type PlaceRow = readonly [string, string, number, number, number];

/**
 * Folds letters people often swap when typing Mongolian on a phone without
 * a Mongolian layout (ө→о, ү→у, ё→е, й→и), so "Мором" still finds "Мөрөн".
 */
export function foldMn(text: string): string {
  return text
    .toLocaleLowerCase("mn")
    .replace(/ө/g, "о")
    .replace(/ү/g, "у")
    .replace(/ё/g, "е")
    .replace(/й/g, "и")
    .replace(/[\s-]+/g, " ")
    .trim();
}

export function parsePlaces(body: unknown): readonly Place[] {
  const rows = (body as { readonly places?: unknown })?.places;
  if (!Array.isArray(rows)) throw new TypeError("Invalid places file");
  return (rows as PlaceRow[]).map(([name, aimag, kind, latitude, longitude]) => ({
    name, aimag, kind: kind as PlaceKind, latitude, longitude, key: foldMn(name),
  }));
}

let placesPromise: Promise<readonly Place[]> | null = null;

/** Loads the place list once per page; a failed load can be retried. */
export function loadPlaces(): Promise<readonly Place[]> {
  placesPromise ??= fetch(PLACES_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(parsePlaces)
    .catch((error: unknown) => {
      placesPromise = null;
      throw error;
    });
  return placesPromise;
}

const KIND_SUFFIX: Record<PlaceKind, string> = {
  [PlaceKind.Capital]: "хот",
  [PlaceKind.AimagCentre]: "хот",
  [PlaceKind.Soum]: "сум",
  [PlaceKind.UlaanbaatarDistrict]: "дүүрэг",
};

/** "Тариат сум, Архангай" · "Цэцэрлэг хот, Архангай" · "Улаанбаатар". */
export function placeTitle(place: Place): string {
  if (place.kind === PlaceKind.Capital) return place.name;
  return `${place.name} ${KIND_SUFFIX[place.kind]}, ${place.aimag}`;
}

/**
 * Prefix matches first (bigger places first), then matches inside the name or
 * the aimag name. Returns at most `limit` places.
 */
export function searchPlaces(places: readonly Place[], query: string, limit = 6): readonly Place[] {
  const folded = foldMn(query);
  if (!folded) return [];
  const scored: { place: Place; score: number }[] = [];
  for (const place of places) {
    let score: number;
    if (place.key === folded) score = 0;
    else if (place.key.startsWith(folded)) score = 1;
    else if (place.key.includes(folded)) score = 2;
    else if (foldMn(place.aimag).startsWith(folded)) score = 3;
    else continue;
    scored.push({ place, score: score * 10 + place.kind });
  }
  scored.sort((left, right) => left.score - right.score || left.place.name.localeCompare(right.place.name, "mn"));
  return scored.slice(0, limit).map((entry) => entry.place);
}

const EARTH_RADIUS_KM = 6_371;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance in km. */
export function distanceKm(from: Coordinates, to: Coordinates): number {
  const deltaLatitude = toRadians(to.latitude - from.latitude);
  const deltaLongitude = toRadians(to.longitude - from.longitude);
  const a = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(deltaLongitude / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Initial bearing from → to, degrees clockwise from north. */
export function bearingDegrees(from: Coordinates, to: Coordinates): number {
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const deltaLongitude = toRadians(to.longitude - from.longitude);
  const y = Math.sin(deltaLongitude) * Math.cos(toLatitude);
  const x = Math.cos(fromLatitude) * Math.sin(toLatitude) - Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(deltaLongitude);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const COMPASS_MN = ["хойд", "зүүн хойд", "зүүн", "зүүн өмнөд", "өмнөд", "баруун өмнөд", "баруун", "баруун хойд"] as const;

/** 0–360° → Mongolian 8-point compass label. */
export function compassLabelMn(bearing: number): string {
  const index = Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
  return COMPASS_MN[index] ?? "хойд";
}

export function nearestPlace(places: readonly Place[], point: Coordinates): { readonly place: Place; readonly km: number } | null {
  let best: Place | null = null;
  let bestKm = Number.POSITIVE_INFINITY;
  for (const place of places) {
    const km = distanceKm(place, point);
    if (km < bestKm) {
      best = place;
      bestKm = km;
    }
  }
  return best ? { place: best, km: bestKm } : null;
}

/** Points this close to a place are described as the place itself. */
const AT_PLACE_KM = 2;
/** Beyond this, "nearest place" stops being a useful description. */
const MAX_DESCRIBE_KM = 150;

const ABLATIVE_SUFFIX: Record<PlaceKind, string> = {
  [PlaceKind.Capital]: "хотоос",
  [PlaceKind.AimagCentre]: "хотоос",
  [PlaceKind.Soum]: "сумын төвөөс",
  [PlaceKind.UlaanbaatarDistrict]: "дүүргээс",
};

/**
 * "Тариат сумын төвөөс 12 км зүүн хойд · Архангай" — the declension is carried by a fixed
 * word (хот/сум/дүүрэг) so it is always grammatical. Returns null when no
 * place is close enough to be meaningful.
 */
export function describePosition(places: readonly Place[], point: Coordinates): string | null {
  const nearest = nearestPlace(places, point);
  if (!nearest || nearest.km > MAX_DESCRIBE_KM) return null;
  const { place, km } = nearest;
  if (km < AT_PLACE_KM) return placeTitle(place);
  const direction = compassLabelMn(bearingDegrees(place, point));
  const aimag = place.kind === PlaceKind.Capital || place.kind === PlaceKind.UlaanbaatarDistrict ? "" : ` · ${place.aimag}`;
  return `${place.name} ${ABLATIVE_SUFFIX[place.kind]} ${Math.round(km)} км ${direction}${aimag}`;
}

/** "47.918, 106.918" — three decimals ≈ 100 m. */
export function formatCoordinates(point: Coordinates): string {
  return `${point.latitude.toFixed(3)}, ${point.longitude.toFixed(3)}`;
}
