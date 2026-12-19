import { renderToStaticMarkup } from "react-dom/server";

import { DEFAULT_LOCATION } from "@/features/weather-explorer/explorer-config";
import { fetchPointForecast } from "@/features/weather-point/fetch-point-forecast";
import { roundToGrid } from "@/features/weather-point/point-forecast";
import type { PointForecast } from "@/features/weather-point/point-forecast";
import { ForecastHero } from "@/features/weather-point/point-forecast-views";

/**
 * The home page's first paint: Ulaanbaatar's forecast rendered to HTML by
 * the same <ForecastHero> the browser uses, stored in KV by the job runner
 * and streamed into "/" by the Worker. React never re-renders this markup
 * during hydration (see the hero slot in weather-explorer.tsx), so it only
 * has to match visually, and it does because it is the same component.
 */
export const HERO_KV_KEY = "hero:default:v1";

export interface HeroSnapshot {
  readonly forecast: PointForecast;
  readonly html: string;
  readonly storedAt: number;
}

export function renderHero(forecast: PointForecast | null): string {
  return renderToStaticMarkup(
    <ForecastHero
      place={DEFAULT_LOCATION.label}
      state={forecast ? { status: forecast.stale ? "stale" : "ready", forecast } : { status: "loading" }}
    />,
  );
}

export async function buildHeroSnapshot(): Promise<HeroSnapshot> {
  const forecast = await fetchPointForecast(roundToGrid(DEFAULT_LOCATION.latitude), roundToGrid(DEFAULT_LOCATION.longitude));
  return { forecast, html: renderHero(forecast), storedAt: Date.now() };
}
