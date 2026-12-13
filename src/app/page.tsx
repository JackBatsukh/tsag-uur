import { cacheLife } from "next/cache";

import { DEFAULT_LOCATION } from "@/features/weather-explorer/explorer-config";
import { WeatherExplorer } from "@/features/weather-explorer/weather-explorer";
import { fetchPointForecast } from "@/features/weather-point/fetch-point-forecast";
import { roundToGrid } from "@/features/weather-point/point-forecast";
import type { PointForecast } from "@/features/weather-point/point-forecast";

// All home-only styles are imported here, in one place, so the build emits
// them as one stylesheet instead of one render-blocking request per
// component (each extra request costs a round trip on slow mobile links).
import "../components/bottom-sheet.css";
import "../features/weather-point/point-forecast.css";
import "../features/weather-explorer/explorer.css";

/**
 * The default place's forecast, baked into the page so a first visit shows
 * real weather at first paint, before any JavaScript runs. Refreshed in the
 * background every 10 minutes; the client always fetches a fresh copy and
 * labels anything older than 90 minutes as stale.
 */
async function defaultForecast(): Promise<PointForecast | null> {
  "use cache";
  try {
    const forecast = await fetchPointForecast(roundToGrid(DEFAULT_LOCATION.latitude), roundToGrid(DEFAULT_LOCATION.longitude));
    cacheLife({ stale: 300, revalidate: 600, expire: 3_600 });
    return forecast;
  } catch (error) {
    console.error("Default forecast fetch failed", error);
    // Retry soon; the page still works, the client fetches on its own.
    cacheLife({ stale: 30, revalidate: 60, expire: 300 });
    return null;
  }
}

export default async function Home() {
  return <WeatherExplorer initialForecast={await defaultForecast()} />;
}
