import type { WheatStage } from "./farm-season.ts";

export type CropType =
  | "wheat"
  | "potato"
  | "carrot"
  | "cabbage"
  | "onion"
  | "greenhouse-vegetables";

export type CropMaturityObservation =
  | "unknown"
  | "not-ready"
  | "approaching"
  | "ready";

export interface FieldLocation {
  readonly latitude: number;
  readonly longitude: number;
  /** Nearest-place name at the time it was picked; empty = resolve on display. */
  readonly label: string;
}

export interface FarmField {
  readonly id: string;
  readonly name: string;
  readonly location: FieldLocation | null;
  readonly cropType: CropType;
  readonly plantingDate: string | null;
  readonly maturity: CropMaturityObservation;
  /** Wheat only, set by the farmer; absent = not picked. */
  readonly stage?: WheatStage;
}

export type FieldNoteKind =
  | "irrigation"
  | "rainfall"
  | "planting"
  | "crop-condition"
  | "harvest";

export interface FieldNote {
  readonly id: string;
  /** Null for notes migrated from the single-field version. */
  readonly fieldId: string | null;
  readonly kind: FieldNoteKind;
  readonly date: string;
  readonly text: string;
}

export interface FarmerLocalState {
  readonly version: 2;
  readonly fields: readonly FarmField[];
  readonly selectedFieldId: string | null;
  readonly notes: readonly FieldNote[];
}
