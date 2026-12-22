import { CROP_TYPES, MATURITY_VALUES, NOTE_KINDS } from "./config.ts";
import { isWheatStage } from "./farm-season.ts";
import type { FarmerLocalState, FarmField, FieldLocation, FieldNote } from "./types.ts";

/**
 * Farmer fields and notes live only in this browser's localStorage. v2 holds
 * several fields; a v1 single field is migrated unless it was the untouched
 * demo field.
 */
export const FARMER_STORAGE_KEY = "tsag-uur-farmer-v2";
export const FARMER_LEGACY_STORAGE_KEY = "tsag-uur-farmer-local-state-v1";

const LEGACY_DEMO_NAME = "Демо талбай";
const MAX_FIELDS = 20;
const MAX_NOTES = 500;

export function createEmptyFarmerState(): FarmerLocalState {
  return { version: 2, fields: [], selectedFieldId: null, notes: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function includesValue<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && values.includes(value as T);
}

function validDate(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    ? value
    : null;
}

function validText(value: unknown, maxLength: number): string | null {
  return typeof value === "string" && value.trim() && value.length <= maxLength ? value.trim() : null;
}

function validLocation(value: unknown): FieldLocation | null {
  if (!isRecord(value)) return null;
  const { latitude, longitude } = value;
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  if (latitude < 41 || latitude > 52.5 || longitude < 87 || longitude > 120.5) return null;
  return { latitude, longitude, label: typeof value.label === "string" ? value.label.slice(0, 200) : "" };
}

function validField(value: unknown): FarmField | null {
  if (!isRecord(value)) return null;
  const id = validText(value.id, 100);
  const name = validText(value.name, 120);
  if (!id || !name || !includesValue(CROP_TYPES, value.cropType)) return null;
  return {
    id,
    name,
    location: validLocation(value.location),
    cropType: value.cropType,
    plantingDate: validDate(value.plantingDate),
    maturity: includesValue(MATURITY_VALUES, value.maturity) ? value.maturity : "unknown",
    ...(value.cropType === "wheat" && isWheatStage(value.stage) ? { stage: value.stage } : {}),
  };
}

function validNote(value: unknown): FieldNote | null {
  if (!isRecord(value)) return null;
  const id = validText(value.id, 100);
  const date = validDate(value.date);
  const text = validText(value.text, 2_000);
  if (!id || !date || !text || !includesValue(NOTE_KINDS, value.kind)) return null;
  return { id, fieldId: typeof value.fieldId === "string" ? value.fieldId : null, kind: value.kind, date, text };
}

export interface FarmerStorageParseResult {
  readonly state: FarmerLocalState;
  /** Something stored could not be read and was dropped. */
  readonly recovered: boolean;
}

export function parseFarmerState(raw: string | null): FarmerStorageParseResult {
  if (raw === null) return { state: createEmptyFarmerState(), recovered: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: createEmptyFarmerState(), recovered: true };
  }
  if (!isRecord(parsed) || parsed.version !== 2 || !Array.isArray(parsed.fields) || !Array.isArray(parsed.notes)) {
    return { state: createEmptyFarmerState(), recovered: true };
  }
  const fields = parsed.fields.slice(0, MAX_FIELDS).map(validField);
  const notes = parsed.notes.slice(0, MAX_NOTES).map(validNote);
  const keptFields = fields.filter((field): field is FarmField => field !== null);
  const keptNotes = notes.filter((note): note is FieldNote => note !== null);
  const selected = typeof parsed.selectedFieldId === "string" && keptFields.some((field) => field.id === parsed.selectedFieldId)
    ? parsed.selectedFieldId
    : keptFields[0]?.id ?? null;
  return {
    state: { version: 2, fields: keptFields, selectedFieldId: selected, notes: keptNotes },
    recovered: keptFields.length !== parsed.fields.length || keptNotes.length !== parsed.notes.length,
  };
}

/**
 * Converts the v1 single-field state. The untouched demo field (its default
 * name) is not carried over; notes are kept either way.
 */
export function migrateLegacyFarmerState(raw: string | null, newId: () => string): FarmerLocalState | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.field)) return null;
  const legacy = parsed.field;
  const notes = (Array.isArray(parsed.notes) ? parsed.notes : [])
    .map((note) => validNote(isRecord(note) ? { ...note, fieldId: null } : note))
    .filter((note): note is FieldNote => note !== null);
  const name = validText(legacy.name, 120);
  const fields: FarmField[] = [];
  if (name && name !== LEGACY_DEMO_NAME && includesValue(CROP_TYPES, legacy.cropType)) {
    fields.push({
      id: newId(),
      name,
      location: validLocation(isRecord(legacy.location) ? { ...legacy.location, label: "" } : null),
      cropType: legacy.cropType,
      plantingDate: validDate(legacy.plantingDate),
      maturity: legacy.maturityObservation === "ready" ? "ready"
        : legacy.maturityObservation === "approaching" ? "approaching"
          : legacy.maturityObservation === "not-ready" ? "not-ready" : "unknown",
    });
  }
  return { version: 2, fields, selectedFieldId: fields[0]?.id ?? null, notes };
}

export function serializeFarmerState(state: FarmerLocalState): string {
  return JSON.stringify(state);
}
