// Relative imports (not "@/") so Node's test runner can load this file.
import { isAlertType } from "../../src/features/alerts/alert-rules.ts";
import type { AlertType } from "../../src/features/alerts/alert-rules.ts";
import { RECORD_TTL_SECONDS } from "../../src/features/alerts/push-subscription.ts";
import type { PushRecord, StoredPoint } from "../../src/features/alerts/push-subscription.ts";

import type { VapidKeys } from "./webpush.ts";

/** Push needs VAPID keys and D1; without them the API says "not configured". */
export function vapidKeys(env: Env): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  return publicKey && privateKey && subject && env.DB ? { publicKey, privateKey, subject } : null;
}

/** Inserts or renews a subscription and replaces its points, atomically. */
export async function saveSubscription(db: D1Database, record: PushRecord, now = Date.now()): Promise<void> {
  const expiresAt = now + RECORD_TTL_SECONDS * 1_000;
  await db.batch([
    db.prepare(
      `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, types, created_at, updated_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)
       ON CONFLICT (id) DO UPDATE SET
         endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
         types = excluded.types, updated_at = excluded.updated_at, expires_at = excluded.expires_at`,
    ).bind(record.id, record.subscription.endpoint, record.subscription.keys.p256dh, record.subscription.keys.auth,
      JSON.stringify(record.types), now, expiresAt),
    db.prepare("DELETE FROM push_points WHERE subscription_id = ?1").bind(record.id),
    ...record.points.map((point, position) => db.prepare(
      "INSERT INTO push_points (subscription_id, position, latitude, longitude, label) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).bind(record.id, position, point.latitude, point.longitude, point.label)),
  ]);
}

/** Deletes a subscription; its points, sent log and counters cascade. */
export async function deleteSubscription(db: D1Database, id: string): Promise<void> {
  await db.prepare("DELETE FROM push_subscriptions WHERE id = ?1").bind(id).run();
}

/** Drops expired subscriptions and sent-log rows past the dedupe window. */
export async function pruneExpired(db: D1Database, now: number, dedupeMs: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM push_subscriptions WHERE expires_at <= ?1").bind(now),
    db.prepare("DELETE FROM push_sent WHERE sent_at < ?1").bind(now - dedupeMs),
  ]);
}

/** Every distinct point of a live subscription (already rounded to 0.05°). */
export async function activePoints(db: D1Database, now: number): Promise<{ latitude: number; longitude: number }[]> {
  const { results } = await db.prepare(
    `SELECT DISTINCT p.latitude AS latitude, p.longitude AS longitude
       FROM push_points p JOIN push_subscriptions s ON s.id = p.subscription_id
      WHERE s.expires_at > ?1`,
  ).bind(now).all<{ latitude: number; longitude: number }>();
  return results;
}

interface SubscriptionRow {
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly types: string;
  readonly updated_at: number;
  readonly points: string;
}

/** The next `limit` live subscriptions after `afterId`, in id order, with their points. */
export async function subscriptionPage(db: D1Database, afterId: string, limit: number, now: number): Promise<PushRecord[]> {
  const { results } = await db.prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth, s.types, s.updated_at,
            (SELECT json_group_array(json_object('latitude', p.latitude, 'longitude', p.longitude, 'label', p.label))
               FROM (SELECT * FROM push_points WHERE subscription_id = s.id ORDER BY position) p) AS points
       FROM push_subscriptions s
      WHERE s.id > ?1 AND s.expires_at > ?2
      ORDER BY s.id
      LIMIT ?3`,
  ).bind(afterId, now, limit).all<SubscriptionRow>();
  return results.map((row) => {
    const types = (JSON.parse(row.types) as unknown[]).filter(isAlertType) as AlertType[];
    return {
      id: row.id,
      subscription: { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      points: JSON.parse(row.points) as StoredPoint[],
      types,
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  });
}

/**
 * Claims each dedupe key not sent within `dedupeMs` (like Redis SET NX EX):
 * a row comes back only when it was inserted or its old claim had expired.
 */
export async function claimAlerts(db: D1Database, id: string, keys: readonly string[], now: number, dedupeMs: number): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const results = await db.batch(keys.map((key) => db.prepare(
    `INSERT INTO push_sent (subscription_id, dedupe_key, sent_at) VALUES (?1, ?2, ?3)
     ON CONFLICT (subscription_id, dedupe_key) DO UPDATE SET sent_at = excluded.sent_at
       WHERE push_sent.sent_at < ?4
     RETURNING dedupe_key`,
  ).bind(id, key, now, now - dedupeMs)));
  return new Set(results.flatMap((result) => (result.results as { dedupe_key: string }[]).map((row) => row.dedupe_key)));
}

/** Releases claims after a temporary send failure, so the next run retries. */
export async function releaseAlerts(db: D1Database, id: string, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  await db.batch(keys.map((key) => db.prepare(
    "DELETE FROM push_sent WHERE subscription_id = ?1 AND dedupe_key = ?2",
  ).bind(id, key)));
}

/** Counts one notification in the rolling 24 h window; returns the new count. */
export async function countSend(db: D1Database, id: string, now: number): Promise<number> {
  const row = await db.prepare(
    `INSERT INTO push_rate (subscription_id, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT (subscription_id) DO UPDATE SET
       count = CASE WHEN ?2 - push_rate.window_start >= 86400000 THEN 1 ELSE push_rate.count + 1 END,
       window_start = CASE WHEN ?2 - push_rate.window_start >= 86400000 THEN ?2 ELSE push_rate.window_start END
     RETURNING count`,
  ).bind(id, now).first<{ count: number }>();
  return row?.count ?? 1;
}
