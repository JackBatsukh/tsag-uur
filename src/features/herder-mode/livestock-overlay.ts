import type { MapAreaOverlay } from "@/features/map/map-engine.types";

import type { LivestockEstimate } from "./livestock-estimate";
import type { LivestockSighting } from "./types";

/** The estimate as a map overlay: rings, search limit, path and sightings. */
export function livestockOverlay(
  estimate: LivestockEstimate,
  previous: readonly LivestockSighting[],
  key: string,
): MapAreaOverlay {
  return {
    key: `${key}|${estimate.limit.radiusKm}`,
    rings: estimate.rings,
    limit: estimate.limit.polygon,
    path: estimate.path,
    origin: [estimate.origin.longitude, estimate.origin.latitude],
    previous: previous.map((sighting) => [sighting.longitude, sighting.latitude] as const),
  };
}
