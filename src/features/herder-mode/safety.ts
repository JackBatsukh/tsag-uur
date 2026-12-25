import type {
  EmergencyDraft,
  MissingLivestockDraft,
  MissingPersonDraft,
} from "./types";

const CATEGORY_LABELS: Record<EmergencyDraft["category"], string> = {
  stranded: "Хүн төөрсөн / саатсан",
  medical: "Эмнэлгийн яаралтай тусламж",
  vehicle: "Тээврийн хэрэгсэл эвдэрсэн",
  livestock: "Малтай холбоотой тусламж",
  snowstorm: "Цасан шуурга / зуд",
  other: "Бусад яаралтай тусламж",
};

function parseCoordinate(value: string, minimum: number, maximum: number): number | null {
  if (!value.trim()) return null;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) && coordinate >= minimum && coordinate <= maximum
    ? coordinate
    : null;
}

export function buildEmergencyMessage(draft: EmergencyDraft): string {
  const lines = [
    "ЯАРАЛТАЙ ТУСЛАМЖ ХЭРЭГТЭЙ",
    `Төрөл: ${CATEGORY_LABELS[draft.category]}`,
  ];
  if (draft.description.trim()) lines.push(`Тайлбар: ${draft.description.trim()}`);
  if (draft.contactName.trim()) lines.push(`Холбогдох хүн: ${draft.contactName.trim()}`);
  const latitude = parseCoordinate(draft.latitude, -90, 90);
  const longitude = parseCoordinate(draft.longitude, -180, 180);
  if (latitude !== null && longitude !== null) {
    lines.push(`Байршил: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);
    if (draft.placeLabel?.trim()) lines.push(`Ойролцоо: ${draft.placeLabel.trim()}`);
    lines.push(`Газрын зураг: https://www.openstreetmap.org/?mlat=${latitude.toFixed(5)}&mlon=${longitude.toFixed(5)}#map=12/${latitude.toFixed(5)}/${longitude.toFixed(5)}`);
  } else {
    lines.push("Байршил: оруулаагүй");
  }
  lines.push("Энэ мессежийг Tsag-uur автоматаар илгээгээгүй. Илгээгч өөрөө хуваалцсан.");
  return lines.join("\n");
}

/** `phone` may list several numbers separated by commas (the SMS app shows each). */
export function manualSmsHref(message: string, phone = ""): string {
  const to = phone.split(",").filter(Boolean).map(encodeURIComponent).join(",");
  return `sms:${to}?body=${encodeURIComponent(message)}`;
}

export function validateMissingPersonDraft(draft: MissingPersonDraft): readonly string[] {
  const errors: string[] = [];
  if (!draft.authorizationConfirmed) errors.push("Мэдээллийг ашиглах зөвшөөрөл, эрхээ баталгаажуулна уу.");
  if (draft.identifyingDescription.trim().length < 3) errors.push("Нэр эсвэл таних тайлбарыг оруулна уу.");
  if (!draft.lastKnownPlace.trim()) errors.push("Сүүлд байсан газрыг оруулна уу.");
  if (!Number.isFinite(Date.parse(draft.lastSeenTime))) errors.push("Сүүлд харсан огноо, цагийг оруулна уу.");
  if (!draft.coordinatorContact.trim()) errors.push("Хайлтыг зохицуулах хүний холбоо барих мэдээллийг оруулна уу.");
  return errors;
}

/** The livestock weather archive reaches this far back (Open-Meteo past_hours=168). */
export const MAX_SIGHTING_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** A little clock drift between phone and server is allowed. */
const SIGHTING_FUTURE_SLACK_MS = 60 * 60 * 1000;

function formatLocalMn(ms: number): string {
  const date = new Date(ms);
  return `${date.getMonth() + 1}-р сарын ${date.getDate()}, ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * Why the last-seen time cannot be used for the estimate, or null when it
 * can. Mirrors the check in /api/livestock-search so the herder gets a clear
 * answer before any request is sent.
 */
export function sightingTimeProblem(lastSeenTime: string, now: number): string | null {
  const time = Date.parse(lastSeenTime);
  if (!Number.isFinite(time)) return "Сүүлд харсан огноо, цагаа оруулна уу.";
  if (time > now + SIGHTING_FUTURE_SLACK_MS) return "Сүүлд харсан цаг ирээдүйд байна. Одоогоос өмнөх цагийг сонгоно уу.";
  if (time < now - MAX_SIGHTING_AGE_MS) {
    return `Сүүлд харсан цаг (${formatLocalMn(time)}) 7 хоногоос өмнө байна. Тооцоо сүүлийн 7 хоногийн цаг агаарын мэдээгээр хийгддэг тул ${formatLocalMn(now - MAX_SIGHTING_AGE_MS)}-аас хойших цагийг сонгоно уу. Үүнээс өмнө алга болсон бол сүүлийн 7 хоногт хэн нэгэн харсан газар, цагийг оруулна уу.`;
  }
  return null;
}

export function validateLivestockShare(draft: MissingLivestockDraft): readonly string[] {
  const errors: string[] = [];
  const count = Number(draft.count);
  if (!Number.isInteger(count) || count < 1) errors.push("Алга болсон малын тоог оруулна уу.");
  if (!lastSeenPlaceText(draft)) errors.push("Сүүлд харсан газраа сонгох эсвэл нутгийн нэрийг бичнэ үү.");
  if (!Number.isFinite(Date.parse(draft.lastSeenTime))) errors.push("Сүүлд харсан огноо, цагийг оруулна уу.");
  return errors;
}

/** Local name and/or nearest-place description, e.g. "Хар-Ус — Тариат сумын төвөөс 6 км зүүн". */
function lastSeenPlaceText(draft: MissingLivestockDraft): string {
  return [draft.lastSeenPlace.trim(), draft.lastSeenPlaceLabel?.trim() ?? ""].filter(Boolean).join(" — ");
}

/** "2026-12-25T13:40" -> "12-25 13:40": what a herder reads on an old phone. */
function shortTime(value: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2})/.exec(value);
  return match ? `${match[1]}-${match[2]} ${match[3]}` : value;
}

/** An SMS a herder sends to neighbours; `likelyArea` is the estimate's headline. */
export function buildLivestockMessage(draft: MissingLivestockDraft, likelyArea = ""): string {
  const count = Number(draft.count);
  const lines = [
    "МАЛ АЛГА БОЛЛОО — ХАРСАН БОЛ ХЭЛЭЭРЭЙ",
    `${draft.species}: ${Number.isFinite(count) ? count : draft.count} толгой`,
    `Сүүлд харсан: ${lastSeenPlaceText(draft) || "оруулаагүй"}, ${draft.lastSeenTime ? shortTime(draft.lastSeenTime) : "цаг оруулаагүй"}`,
  ];
  if (likelyArea) lines.push(`Байж магадгүй: ${likelyArea} (тооцоо)`);
  if (draft.directionNote.trim()) lines.push(`Зүс, им: ${draft.directionNote.trim()}`);
  lines.push("Харсан бол энэ дугаар руу залгаарай.");
  return lines.join("\n");
}

