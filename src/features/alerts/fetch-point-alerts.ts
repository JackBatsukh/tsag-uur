import { alertPointKey, fetchAlertHours, roundAlertPoint } from "./alert-forecast";
import type { AlertPoint } from "./alert-forecast";
import { evaluateAlerts } from "./alert-rules";
import type { WeatherAlert } from "./alert-rules";

/** Alerts at one place, ~5 km rounding. Worker, or the browser as a fallback. */
export async function fetchPointAlerts(point: AlertPoint): Promise<{ fetchedAt: string; alerts: readonly WeatherAlert[] }> {
  const rounded = roundAlertPoint(point);
  const hours = (await fetchAlertHours([rounded])).get(alertPointKey(rounded)) ?? [];
  return { fetchedAt: new Date().toISOString(), alerts: evaluateAlerts(hours, Date.now()) };
}
