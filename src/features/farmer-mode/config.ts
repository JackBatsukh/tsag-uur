import type { CropMaturityObservation, CropType, FieldNoteKind } from "./types.ts";

export const CROP_LABELS_MN: Readonly<Record<CropType, string>> = {
  wheat: "Улаанбуудай",
  potato: "Төмс",
  carrot: "Лууван",
  cabbage: "Байцаа",
  onion: "Сонгино",
  "greenhouse-vegetables": "Хүлэмжийн ногоо",
};

export const MATURITY_LABELS_MN: Readonly<Record<CropMaturityObservation, string>> = {
  unknown: "Шалгаагүй",
  "not-ready": "Болоогүй",
  approaching: "Удахгүй болно",
  ready: "Хураахад бэлэн",
};

export const NOTE_KIND_LABELS_MN: Readonly<Record<FieldNoteKind, string>> = {
  irrigation: "Усалгаа",
  rainfall: "Бороо",
  planting: "Тариалалт",
  "crop-condition": "Ургамлын төлөв",
  harvest: "Ургац хураалт",
};

export const CROP_TYPES = Object.keys(CROP_LABELS_MN) as readonly CropType[];
export const MATURITY_VALUES = Object.keys(MATURITY_LABELS_MN) as readonly CropMaturityObservation[];
export const NOTE_KINDS = Object.keys(NOTE_KIND_LABELS_MN) as readonly FieldNoteKind[];
