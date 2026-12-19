import { alertPointKey } from "@/features/alerts/alert-forecast";
import { alertDedupeKey } from "@/features/alerts/alert-rules";
import type { WeatherAlert } from "@/features/alerts/alert-rules";
import { buildPushMessage, MAX_PUSHES_PER_DAY } from "@/features/alerts/push-subscription";
import type { PushRecord, StoredPoint } from "@/features/alerts/push-subscription";

import { claimAlerts, countSend, deleteSubscription, releaseAlerts } from "../push/store";
import { sendWebPush } from "../push/webpush";
import type { VapidKeys } from "../push/webpush";

/** Each alert reaches a subscription at most once in this window. */
export const DEDUPE_MS = 36 * 60 * 60 * 1_000;
/** Points per Open-Meteo request (one alert-points step). */
export const ALERT_POINTS_PER_STEP = 50;
/**
 * Subscriptions per send step. Each push is one external subrequest plus
 * ~1 ms of CPU (ECDH + HKDF + AES-GCM, measured); five keeps a step at about
 * half of the Free plan's 10 ms CPU and far below its 50 subrequests.
 */
export const SUBSCRIPTIONS_PER_STEP = 5;

export interface SendTotals {
  sent: number;
  removed: number;
  rateLimited: number;
  failed: number;
}

/**
 * Sends at most one notification per subscription for the alerts not yet
 * sent to it, within MAX_PUSHES_PER_DAY. A subscription the push service no
 * longer knows (404/410) is deleted; a temporary failure releases the claims
 * so the next cycle tries again.
 */
export async function sendAlerts(
  db: D1Database,
  keys: VapidKeys,
  records: readonly PushRecord[],
  alertsByPoint: ReadonlyMap<string, readonly WeatherAlert[]>,
  now: number,
): Promise<SendTotals> {
  const totals: SendTotals = { sent: 0, removed: 0, rateLimited: 0, failed: 0 };
  for (const record of records) {
    const candidates: { alert: WeatherAlert; point: StoredPoint; dedupe: string }[] = [];
    for (const point of record.points) {
      for (const alert of alertsByPoint.get(alertPointKey(point)) ?? []) {
        if (record.types.includes(alert.type)) {
          candidates.push({ alert, point, dedupe: `${alertPointKey(point)}:${alertDedupeKey(alert)}` });
        }
      }
    }
    if (candidates.length === 0) continue;
    const claimed = await claimAlerts(db, record.id, candidates.map(({ dedupe }) => dedupe), now, DEDUPE_MS);
    const fresh = candidates.filter(({ dedupe }) => claimed.has(dedupe));
    if (fresh.length === 0) continue;
    if (await countSend(db, record.id, now) > MAX_PUSHES_PER_DAY) {
      totals.rateLimited += 1;
      continue;
    }
    const message = buildPushMessage(fresh);
    if (!message) continue;
    let result;
    try {
      result = await sendWebPush(record.subscription, JSON.stringify(message), keys, { ttl: 6 * 60 * 60, urgency: "high" });
    } catch {
      result = { ok: false as const, status: 0, gone: false };
    }
    if (result.ok) {
      totals.sent += 1;
    } else if (result.gone) {
      await deleteSubscription(db, record.id);
      totals.removed += 1;
    } else {
      await releaseAlerts(db, record.id, fresh.map(({ dedupe }) => dedupe));
      totals.failed += 1;
    }
  }
  return totals;
}
