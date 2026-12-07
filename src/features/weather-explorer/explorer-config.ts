import type { WeatherCoordinates } from "@/features/weather-data";

/**
 * live: fresh grid from /api/weather-grid. stale: the server or the browser
 * cache served an older real grid (shown with its fetch time). There is no
 * synthetic fallback: with no real grid the explorer says so.
 */
export type WeatherDataStatus = "loading" | "live" | "stale" | "error";

/**
 * Aimag centres and major cities used by the location search until the
 * shared place gazetteer (Phase 2) replaces this list. Coordinates are the
 * real town centres.
 */
export interface KnownPlace {
  readonly id: string;
  readonly name: string;
  readonly administrativeArea: string;
  readonly coordinates: WeatherCoordinates;
}

export const KNOWN_PLACES: readonly KnownPlace[] = [
  {
    id: "ulaanbaatar",
    name: "Улаанбаатар",
    administrativeArea: "Нийслэл",
    coordinates: { latitude: 47.9188, longitude: 106.9176 },
  },
  {
    id: "darkhan",
    name: "Дархан",
    administrativeArea: "Дархан-Уул аймаг",
    coordinates: { latitude: 49.4867, longitude: 105.9228 },
  },
  {
    id: "erdenet",
    name: "Эрдэнэт",
    administrativeArea: "Орхон аймаг",
    coordinates: { latitude: 49.0278, longitude: 104.0444 },
  },
  {
    id: "khovd",
    name: "Ховд",
    administrativeArea: "Ховд аймаг",
    coordinates: { latitude: 48.0042, longitude: 91.6409 },
  },
  {
    id: "choibalsan",
    name: "Чойбалсан",
    administrativeArea: "Дорнод аймаг",
    coordinates: { latitude: 48.0726, longitude: 114.5326 },
  },
  {
    id: "dalanzadgad",
    name: "Даланзадгад",
    administrativeArea: "Өмнөговь аймаг",
    coordinates: { latitude: 43.5708, longitude: 104.425 },
  },
  {
    id: "murun",
    name: "Мөрөн",
    administrativeArea: "Хөвсгөл аймаг",
    coordinates: { latitude: 49.6342, longitude: 100.1625 },
  },
] as const;

export const DEFAULT_PLACE = KNOWN_PLACES[0];

export function findKnownPlace(query: string): KnownPlace | undefined {
  const normalized = query.trim().toLocaleLowerCase("mn-MN");
  return KNOWN_PLACES.find(
    (location) =>
      location.name.toLocaleLowerCase("mn-MN") === normalized ||
      location.administrativeArea.toLocaleLowerCase("mn-MN") === normalized,
  );
}

export function locationNameForCoordinates(
  coordinates: WeatherCoordinates,
): string {
  const match = KNOWN_PLACES.find((location) => {
    const latitudeDistance = Math.abs(
      location.coordinates.latitude - coordinates.latitude,
    );
    const longitudeDistance = Math.abs(
      location.coordinates.longitude - coordinates.longitude,
    );
    return latitudeDistance < 0.03 && longitudeDistance < 0.03;
  });
  return match?.name ?? "Сонгосон цэг";
}
