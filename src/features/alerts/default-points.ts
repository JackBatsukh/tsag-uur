import { parseFarmerState } from "../farmer-mode/storage.ts";

import type { AlertGroup } from "./alert-rules.ts";

/** A place to warn about (same shape as alert-client's AlertPlace). */
export interface DefaultPoint {
  readonly latitude: number;
  readonly longitude: number;
  readonly label: string;
}

const MAX_POINTS = 3;

/**
 * Where to warn about before the user has picked anything: a farmer's saved
 * fields (they may never have saved a "my location"), otherwise the shared
 * saved location. Fields at the same rounded place count once.
 */
export function defaultAlertPoints(
  group: AlertGroup,
  saved: DefaultPoint | null,
  farmerRaw: string | null,
): DefaultPoint[] {
  const points: DefaultPoint[] = [];
  if (group === "farmer") {
    for (const field of parseFarmerState(farmerRaw).state.fields) {
      if (!field.location) continue;
      const { latitude, longitude } = field.location;
      if (points.some((point) => Math.abs(point.latitude - latitude) < 0.01 && Math.abs(point.longitude - longitude) < 0.01)) continue;
      points.push({ latitude, longitude, label: (field.name || field.location.label).slice(0, 60) });
      if (points.length === MAX_POINTS) break;
    }
  }
  if (points.length === 0 && saved) points.push({ latitude: saved.latitude, longitude: saved.longitude, label: saved.label });
  return points;
}
