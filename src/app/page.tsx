import { WeatherExplorer } from "@/features/weather-explorer/weather-explorer";

// All home-only styles are imported here, in one place, so the build emits
// them as one stylesheet instead of one render-blocking request per
// component (each extra request costs a round trip on slow mobile links).
import "../components/bottom-sheet.css";
import "../features/weather-point/point-forecast.css";
import "../features/weather-explorer/explorer.css";

/**
 * A static page. On Cloudflare the Worker streams it through HTMLRewriter
 * and fills the hero with Ulaanbaatar's current forecast (worker/routes/
 * home.ts), so a first visit still shows real weather at first paint.
 */
export default function Home() {
  return <WeatherExplorer />;
}
