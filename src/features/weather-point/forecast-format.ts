/**
 * Display helpers for the point forecast. Pure and runtime-independent (no
 * Intl locale data), so server and client render the same text.
 */

const WEEKDAYS_MN = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"] as const;
const WEEKDAYS_SHORT_MN = ["Ня", "Да", "Мя", "Лх", "Пү", "Ба", "Бя"] as const;
const CARDINALS_MN = ["Х", "ХЗХ", "ЗХ", "ЗЗХ", "З", "ЗЗӨ", "ЗӨ", "ӨЗӨ", "Ө", "ӨБӨ", "БӨ", "ББӨ", "Б", "ББХ", "БХ", "ХБХ"] as const;

export type SkyName = "day" | "dawn" | "dusk" | "night" | "overcast" | "rain" | "snow" | "dust";

/** "2026-12-13T21:00" → "21". */
export function hourOf(localTime: string): string {
  return localTime.slice(11, 13);
}

/** "2026-12-13T08:33" → "08:33". */
export function clockOf(localTime: string): string {
  return localTime.slice(11, 16);
}

function weekdayIndex(localDate: string): number {
  const time = Date.parse(`${localDate.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(time) ? new Date(time).getUTCDay() : 0;
}

/** Day label relative to `today` ("YYYY-MM-DD"): Өнөөдөр, Маргааш, then the weekday. */
export function dayLabel(localDate: string, today: string): string {
  const date = localDate.slice(0, 10);
  if (date === today) return "Өнөөдөр";
  const next = Date.parse(`${today}T00:00:00Z`) + 86_400_000;
  if (Number.isFinite(next) && new Date(next).toISOString().slice(0, 10) === date) return "Маргааш";
  return WEEKDAYS_MN[weekdayIndex(date)]!;
}

export function weekdayShort(localDate: string): string {
  return WEEKDAYS_SHORT_MN[weekdayIndex(localDate)]!;
}

/** "2026-12-13" → "12/13". */
export function monthDay(localDate: string): string {
  return `${Number(localDate.slice(5, 7))}/${Number(localDate.slice(8, 10))}`;
}

/** Rounded temperature with a real minus sign: -24.4 → "−24". */
export function formatTemperature(celsius: number): string {
  const rounded = Math.round(celsius);
  return rounded < 0 ? `−${Math.abs(rounded)}` : String(rounded === 0 ? 0 : rounded);
}

/** Meteorological direction (where the wind comes from) → Mongolian 16-point label. */
export function windCardinalMn(degrees: number): string {
  const index = Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16;
  return CARDINALS_MN[index]!;
}

function minutesOf(localTime: string): number {
  return Number(localTime.slice(11, 13)) * 60 + Number(localTime.slice(14, 16));
}

/**
 * The hero sky for a WMO code at a local time. Weather wins over time of day
 * (rain looks like rain at noon); clear and partly cloudy skies follow the
 * sun, with dawn and dusk within 45 minutes of sunrise and sunset.
 */
export function skyFor(code: number, isDay: boolean, localTime = "", sunrise = "", sunset = ""): SkyName {
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 97, 99].includes(code)) return "rain";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return isDay ? "snow" : "night";
  if (code === 45 || code === 48 || code === 3) return isDay ? "overcast" : "night";
  if (localTime && sunrise && sunset) {
    const now = minutesOf(localTime);
    if (Math.abs(now - minutesOf(sunrise)) <= 45) return "dawn";
    if (Math.abs(now - minutesOf(sunset)) <= 45) return "dusk";
  }
  return isDay ? "day" : "night";
}
