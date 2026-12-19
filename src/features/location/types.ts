import type { Coordinates } from "./places";

/** A location the user picked, found, or saved. Plain type: safe for server code. */
export interface PickedLocation extends Coordinates {
  /** Human-readable name; empty means "resolve from the place list". */
  readonly label: string;
  readonly source: "device" | "search" | "map" | "saved";
  readonly accuracyM?: number;
}
