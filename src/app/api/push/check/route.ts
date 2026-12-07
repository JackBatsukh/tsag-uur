import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import { connection } from "next/server";

import { alertPointKey, fetchAlertHours } from "@/features/alerts/alert-forecast";
import { alertDedupeKey, evaluateAlerts } from "@/features/alerts/alert-rules";
import type { WeatherAlert } from "@/features/alerts/alert-rules";
import { pushConfig, rateKey, sentKey, SUBS_SET, subKey } from "@/features/alerts/push-config";
import { buildPushMessage, MAX_PUSHES_PER_DAY, parseStoredRecord } from "@/features/alerts/push-subscription";
import type { PushRecord, StoredPoint } from "@/features/alerts/push-subscription";
import { redisPipeline } from "@/lib/upstash";

/**
 * Scheduled check (GitHub Actions every 15 min, see
 * .github/workflows/weather-alerts.yml). Evaluates the alert rules for every
 * stored location and sends at most one notification per subscription per
 * run, each alert once per day, MAX_PUSHES_PER_DAY a day.
 */
export const maxDuration = 60;

const DEDUPE_SECONDS = 36 * 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;
const MGET_CHUNK = 100;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const header = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 16) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  await connection();
  if (!authorized(request)) return json({ error: "unauthorized" }, 401);
  const config = pushConfig();
  if (!config) return json({ error: "push not configured" }, 503);
  const { redis } = config;

  const [ids] = await redisPipeline(redis, [["SMEMBERS", SUBS_SET]]) as [string[]];
  const records: PushRecord[] = [];
  const missing: string[] = [];
  for (let start = 0; start < ids.length; start += MGET_CHUNK) {
    const chunk = ids.slice(start, start + MGET_CHUNK);
    const [values] = await redisPipeline(redis, [["MGET", ...chunk.map(subKey)]]) as [unknown[]];
    chunk.forEach((id, index) => {
      const record = parseStoredRecord(values[index]);
      if (record) records.push(record);
      else missing.push(id);
    });
  }
  if (missing.length) await redisPipeline(redis, [["SREM", SUBS_SET, ...missing]]);

  const hoursByPoint = await fetchAlertHours(records.flatMap((record) => record.points));
  const alertsByPoint = new Map<string, readonly WeatherAlert[]>();
  const now = Date.now();
  for (const [key, hours] of hoursByPoint) alertsByPoint.set(key, evaluateAlerts(hours, now));

  let sent = 0;
  let removed = 0;
  let rateLimited = 0;
  for (const record of records) {
    const candidates: { alert: WeatherAlert; point: StoredPoint; dedupe: string }[] = [];
    for (const point of record.points) {
      for (const alert of alertsByPoint.get(alertPointKey(point)) ?? []) {
        if (record.types.includes(alert.type)) candidates.push({ alert, point, dedupe: `${alertPointKey(point)}:${alertDedupeKey(alert)}` });
      }
    }
    if (candidates.length === 0) continue;
    // SET NX: only alerts not sent before for this subscription today.
    const claimed = await redisPipeline(redis, candidates.map(({ dedupe }) => ["SET", sentKey(record.id, dedupe), "1", "NX", "EX", DEDUPE_SECONDS]));
    const fresh = candidates.filter((_, index) => claimed[index] === "OK");
    if (fresh.length === 0) continue;
    const [count] = await redisPipeline(redis, [["INCR", rateKey(record.id)], ["EXPIRE", rateKey(record.id), DAY_SECONDS, "NX"]]) as [number];
    if (count > MAX_PUSHES_PER_DAY) {
      rateLimited += 1;
      continue;
    }
    const message = buildPushMessage(fresh);
    if (!message) continue;
    try {
      await webpush.sendNotification(record.subscription, JSON.stringify(message), { TTL: 6 * 60 * 60, urgency: "high" });
      sent += 1;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // 404/410: the browser dropped the subscription.
      if (status === 404 || status === 410) {
        await redisPipeline(redis, [["DEL", subKey(record.id)], ["SREM", SUBS_SET, record.id]]);
        removed += 1;
      } else {
        // Temporary failure: let the next run try these alerts again.
        await redisPipeline(redis, fresh.map(({ dedupe }) => ["DEL", sentKey(record.id, dedupe)]));
      }
    }
  }

  return json({ subscriptions: records.length, points: hoursByPoint.size, sent, removed, rateLimited });
}
