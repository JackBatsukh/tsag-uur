import { createHash } from "node:crypto";

import { ALERT_DEFINITIONS, isAlertType } from "./alert-rules.ts";
import type { AlertType, WeatherAlert } from "./alert-rules.ts";

/**
 * What the server stores per browser that asked for notifications: the push
 * endpoint and keys, up to MAX_POINTS locations rounded to ~5 km with a short
 * place name, and the chosen alert types. Nothing else. Records expire
 * after RECORD_TTL_SECONDS unless the browser renews them on a visit.
 */
export const MAX_POINTS = 3;
export const RECORD_TTL_SECONDS = 90 * 24 * 60 * 60;
/** At most this many notifications per subscription per 24 h. */
export const MAX_PUSHES_PER_DAY = 4;

export interface StoredPoint {
  readonly latitude: number;
  readonly longitude: number;
  readonly label: string;
}

export interface PushRecord {
  readonly id: string;
  readonly subscription: {
    readonly endpoint: string;
    readonly keys: { readonly p256dh: string; readonly auth: string };
  };
  readonly points: readonly StoredPoint[];
  readonly types: readonly AlertType[];
  readonly updatedAt: string;
}

export function subscriptionId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 32);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const BASE64URL = /^[A-Za-z0-9_-]+=*$/;

function roundTo20th(value: number): number {
  return Math.round(value * 20) / 20;
}

/** Validates a subscribe request; rounds every point. */
export function parseSubscribeRequest(body: unknown, now = new Date()): PushRecord | { readonly error: string } {
  if (!isRecord(body) || !isRecord(body.subscription)) return { error: "Бүртгэлийн мэдээлэл буруу байна." };
  const { endpoint, keys } = body.subscription;
  if (typeof endpoint !== "string" || endpoint.length > 1_000 || !endpoint.startsWith("https://")) {
    return { error: "Мэдэгдлийн хаяг буруу байна." };
  }
  if (!isRecord(keys) || typeof keys.p256dh !== "string" || typeof keys.auth !== "string"
    || !BASE64URL.test(keys.p256dh) || !BASE64URL.test(keys.auth) || keys.p256dh.length > 200 || keys.auth.length > 100) {
    return { error: "Мэдэгдлийн түлхүүр буруу байна." };
  }
  const points = (Array.isArray(body.points) ? body.points : []).slice(0, MAX_POINTS).flatMap((point): StoredPoint[] => {
    if (!isRecord(point) || typeof point.latitude !== "number" || typeof point.longitude !== "number") return [];
    const latitude = roundTo20th(point.latitude);
    const longitude = roundTo20th(point.longitude);
    if (latitude < 41 || latitude > 52.5 || longitude < 87 || longitude > 120.5) return [];
    const label = typeof point.label === "string" ? point.label.trim().slice(0, 60) : "";
    return [{ latitude, longitude, label }];
  });
  if (points.length === 0) return { error: "Монгол доторх дор хаяж нэг байршил сонгоно уу." };
  const types = [...new Set((Array.isArray(body.types) ? body.types : []).filter(isAlertType))];
  if (types.length === 0) return { error: "Дор хаяж нэг төрлийн анхааруулга сонгоно уу." };
  return {
    id: subscriptionId(endpoint),
    subscription: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
    points,
    types,
    updatedAt: now.toISOString(),
  };
}

export function parseStoredRecord(raw: unknown): PushRecord | null {
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const record = parseSubscribeRequest(parsed);
    return "error" in record || !isRecord(parsed) || typeof parsed.updatedAt !== "string"
      ? null
      : { ...record, updatedAt: parsed.updatedAt };
  } catch {
    return null;
  }
}

export interface PushMessage {
  readonly title: string;
  readonly body: string;
  readonly tag: string;
  readonly url: string;
}

const GROUP_PATHS = { road: "/", herder: "/herder", farmer: "/farmer" } as const;

/** One notification for all new alerts of one subscription. */
export function buildPushMessage(alerts: readonly { readonly alert: WeatherAlert; readonly point: StoredPoint }[]): PushMessage | null {
  const [first] = alerts;
  if (!first) return null;
  const lines = alerts.slice(0, 3).map(({ alert, point }) => `${point.label ? `${point.label}: ` : ""}${alert.titleMn}. ${alert.detailMn}`);
  if (alerts.length > 3) lines.push(`Бас ${alerts.length - 3} анхааруулга.`);
  lines.push("Загварын тооцоо, албан ёсны сэрэмжлүүлэг биш.");
  return {
    title: alerts.length > 1 ? `${first.alert.titleMn} (+${alerts.length - 1})` : first.alert.titleMn,
    body: lines.join("\n"),
    tag: "tsag-uur-alert",
    url: GROUP_PATHS[ALERT_DEFINITIONS[first.alert.type].group],
  };
}
