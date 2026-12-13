/**
 * WMO weather interpretation codes (as returned by Open-Meteo) mapped to a
 * Mongolian label and an icon from public/wx. One table for every mode.
 */

export type WeatherIconName =
  | "clear-day" | "clear-night" | "partly-day" | "partly-night"
  | "cloudy" | "overcast" | "fog" | "drizzle" | "rain" | "heavy-rain"
  | "freezing-rain" | "snow" | "heavy-snow" | "thunder" | "dust" | "wind";

export function weatherCodeLabelMn(code: number): string {
  if (code === 0) return "Цэлмэг";
  if (code === 1) return "Ихэнхдээ цэлмэг";
  if (code === 2) return "Үүлэрхэг";
  if (code === 3) return "Бүрхэг";
  if (code === 45 || code === 48) return "Манантай";
  if ([51, 53, 55].includes(code)) return "Шиврээ бороо";
  if ([56, 57].includes(code)) return "Хөлдсөн шиврээ";
  if ([61, 63].includes(code)) return "Бороо";
  if ([65, 80, 81, 82].includes(code)) return "Аадар бороо";
  if ([66, 67].includes(code)) return "Хөлдсөн бороо";
  if ([71, 73, 77, 85].includes(code)) return "Цас";
  if (code === 75 || code === 86) return "Их цас";
  if ([95, 96, 97, 99].includes(code)) return "Аянгатай";
  return "Төлөв тодорхойгүй";
}

/** Icon for a WMO code; `isDay` picks sun or moon for clear and partly cloudy skies. */
export function weatherIconFor(code: number, isDay = true): WeatherIconName {
  if (code === 0) return isDay ? "clear-day" : "clear-night";
  if (code === 1 || code === 2) return isDay ? "partly-day" : "partly-night";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if ([51, 53, 55].includes(code)) return "drizzle";
  if ([56, 57, 66, 67].includes(code)) return "freezing-rain";
  if ([61, 63, 80].includes(code)) return "rain";
  if ([65, 81, 82].includes(code)) return "heavy-rain";
  if ([71, 73, 77, 85].includes(code)) return "snow";
  if (code === 75 || code === 86) return "heavy-snow";
  if ([95, 96, 97, 99].includes(code)) return "thunder";
  return "cloudy";
}
