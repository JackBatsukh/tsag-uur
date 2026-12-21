/**
 * Mongolian date/time formatting that renders identically in every runtime.
 *
 * `Intl.DateTimeFormat("mn-MN")` is not portable: Node ships Mongolian locale
 * data, but Chrome and Edge do not and silently fall back to English
 * ("Mon, Jun 15"). On server-rendered pages that mismatch triggers a React
 * hydration error and a full client re-render. These helpers only use Intl
 * for time-zone arithmetic (supported everywhere) and build the Mongolian
 * text themselves. Output matches Node's mn-MN formatting.
 */

const WEEKDAYS_SHORT_MN = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"] as const;
const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
};

interface ZonedParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly weekday: number;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedParts(date: Date, timeZone: string | undefined): ZonedParts {
  const key = timeZone ?? "";
  let formatter = partsFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
      hourCycle: "h23",
    });
    partsFormatters.set(key, formatter);
  }
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: WEEKDAY_INDEX[parts.weekday ?? ""] ?? 0,
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

/** "YYYY-MM-DD" calendar date → "6-р сарын 15. Да". Returns the input if invalid. */
export function formatMnCalendarDay(isoDate: string): string {
  const milliseconds = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(milliseconds)) return isoDate;
  const date = new Date(milliseconds);
  return `${date.getUTCMonth() + 1}-р сарын ${date.getUTCDate()}. ${WEEKDAYS_SHORT_MN[date.getUTCDay()]}`;
}

/** → "2026 оны 6-р сарын 15 15:05". `timeZone` undefined = viewer's local zone. */
export function formatMnDateTimeMedium(value: Date | string | number, timeZone?: string): string {
  const parts = zonedParts(new Date(value), timeZone);
  return `${parts.year} оны ${parts.month}-р сарын ${parts.day} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** → "2026.06.15 15:05". */
export function formatMnDateTimeShort(value: Date | string | number, timeZone?: string): string {
  const parts = zonedParts(new Date(value), timeZone);
  return `${parts.year}.${pad(parts.month)}.${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** → "15:05". */
export function formatMnTime(value: Date | string | number, timeZone?: string): string {
  const parts = zonedParts(new Date(value), timeZone);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

const RELATIVE_DAYS_MN: Readonly<Record<number, string>> = {
  [-2]: "уржигдар", [-1]: "өчигдөр", 0: "өнөөдөр", 1: "маргааш", 2: "нөгөөдөр",
};

/** → "өнөөдөр 14:00", "маргааш 03:00"; further away "12-р сарын 24 03:00". */
export function relativeDayTimeMn(value: Date | string | number, now: Date | number, timeZone?: string): string {
  const parts = zonedParts(new Date(value), timeZone);
  const today = zonedParts(new Date(now), timeZone);
  const offset = Math.round(
    (Date.UTC(parts.year, parts.month - 1, parts.day) - Date.UTC(today.year, today.month - 1, today.day)) / 86_400_000,
  );
  const day = RELATIVE_DAYS_MN[offset] ?? `${parts.month}-р сарын ${parts.day}`;
  return `${day} ${pad(parts.hour)}:${pad(parts.minute)}`;
}
