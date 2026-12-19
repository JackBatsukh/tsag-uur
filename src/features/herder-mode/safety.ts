import type {
  CommunityReportDraft,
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

export function manualSmsHref(message: string, phone = ""): string {
  return `sms:${encodeURIComponent(phone)}?body=${encodeURIComponent(message)}`;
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

export function validateLivestockShare(
  draft: MissingLivestockDraft,
  trustedContactCount: number,
): readonly string[] {
  const errors: string[] = [];
  const count = Number(draft.count);
  if (!Number.isInteger(count) || count < 1) errors.push("Алга болсон малын тоог оруулна уу.");
  if (!lastSeenPlaceText(draft)) errors.push("Сүүлд харсан газраа сонгох эсвэл нутгийн нэрийг бичнэ үү.");
  if (!Number.isFinite(Date.parse(draft.lastSeenTime))) errors.push("Сүүлд харсан огноо, цагийг оруулна уу.");
  if (trustedContactCount < 1) errors.push("Дор хаяж нэг итгэлтэй хүнээ сонгоно уу.");
  return errors;
}

/** Local name and/or nearest-place description, e.g. "Хар-Ус — Тариат сумын төвөөс 6 км зүүн". */
function lastSeenPlaceText(draft: MissingLivestockDraft): string {
  return [draft.lastSeenPlace.trim(), draft.lastSeenPlaceLabel?.trim() ?? ""].filter(Boolean).join(" — ");
}

export function buildLivestockMessage(draft: MissingLivestockDraft): string {
  const count = Number(draft.count);
  const lines = [
    "АЛГА БОЛСОН МАЛ — ХАЙХАД ТУСЛААРАЙ",
    `${draft.species}: ${Number.isFinite(count) ? count : draft.count} толгой`,
    `Сүүлд харсан газар: ${lastSeenPlaceText(draft) || "оруулаагүй"}`,
    `Сүүлд харсан цаг: ${draft.lastSeenTime || "оруулаагүй"}`,
  ];
  if (draft.directionNote.trim()) lines.push(`Чиглэл / таних тэмдэг: ${draft.directionNote.trim()}`);
  lines.push("Байршлыг нийтэд бус, зөвхөн сонгосон итгэлтэй хүмүүст хуваалцана уу.");
  return lines.join("\n");
}

export function validateCommunityReport(draft: CommunityReportDraft): readonly string[] {
  const errors: string[] = [];
  if (!draft.category) errors.push("Мэдээллийн төрлийг сонгоно уу.");
  if (draft.description.trim().length < 10) errors.push("Нөхцөл байдлыг 10-аас дээш тэмдэгтээр тайлбарлана уу.");
  if (!Number.isFinite(Date.parse(draft.eventTime))) errors.push("Үйл явдал болсон цагийг оруулна уу.");
  return errors;
}
