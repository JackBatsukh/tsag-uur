"use client";

import { useSyncExternalStore } from "react";

import { requestWeather } from "@/lib/weather-request";

import { isAlertType } from "./alert-rules";
import type { AlertType, WeatherAlert } from "./alert-rules";

/**
 * Alert settings on this device, and the browser side of Web Push. Points
 * are rounded to 0.05° (~5 km) before they are sent anywhere.
 */
const SETTINGS_KEY = "tsag-uur-alerts-v1";
const RENEWED_KEY = "tsag-uur-alerts-renewed";
const CHANGE_EVENT = "tsag-uur-alerts-change";
const RENEW_EVERY_MS = 7 * 24 * 60 * 60 * 1_000;

export interface AlertPlace {
  readonly latitude: number;
  readonly longitude: number;
  readonly label: string;
}

export interface AlertSettings {
  readonly points: readonly AlertPlace[];
  readonly types: readonly AlertType[];
  /** The user turned on push on this device. */
  readonly push: boolean;
}

export const roundForAlerts = (value: number) => Math.round(value * 20) / 20;

let cachedRaw: string | null | undefined;
let cachedValue: AlertSettings | null = null;

function readSettings(): AlertSettings | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(SETTINGS_KEY);
  } catch {
    raw = null;
  }
  if (raw === cachedRaw) return cachedValue;
  cachedRaw = raw;
  cachedValue = null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<AlertSettings>;
      const points = (Array.isArray(parsed.points) ? parsed.points : []).filter((point): point is AlertPlace =>
        typeof point?.latitude === "number" && typeof point.longitude === "number").slice(0, 3)
        .map((point) => ({ latitude: point.latitude, longitude: point.longitude, label: typeof point.label === "string" ? point.label : "" }));
      const types = (Array.isArray(parsed.types) ? parsed.types : []).filter(isAlertType);
      cachedValue = { points, types, push: parsed.push === true };
    } catch {
      cachedValue = null;
    }
  }
  return cachedValue;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

/** null = never set up on this device. */
export function useAlertSettings(): AlertSettings | null {
  return useSyncExternalStore(subscribe, readSettings, () => null);
}

export function saveAlertSettings(settings: AlertSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked: settings last for this visit only.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export type PushSupport = "supported" | "insecure" | "unsupported" | "ios-install" | "denied";

export function pushSupport(): PushSupport {
  if (!window.isSecureContext) return "insecure";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !standalone ? "ios-install" : "unsupported";
  }
  if (ios && !standalone) return "ios-install";
  return Notification.permission === "denied" ? "denied" : "supported";
}

export async function fetchPushConfig(): Promise<{ configured: boolean; publicKey: string | null }> {
  const response = await fetch("/api/push/subscribe", { cache: "no-store" });
  if (!response.ok) return { configured: false, publicKey: null };
  return await response.json() as { configured: boolean; publicKey: string | null };
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function serviceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

async function postSubscription(subscription: PushSubscription, settings: AlertSettings): Promise<void> {
  const response = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      points: settings.points.map((point) => ({
        latitude: roundForAlerts(point.latitude),
        longitude: roundForAlerts(point.longitude),
        label: point.label.slice(0, 60),
      })),
      types: settings.types,
    }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? "Бүртгэж чадсангүй.");
  }
}

/** Asks permission, subscribes this browser and stores the settings on the server. */
export async function enablePush(settings: AlertSettings): Promise<void> {
  const config = await fetchPushConfig();
  if (!config.configured || !config.publicKey) {
    throw new Error("Мэдэгдэл илгээх сервер одоогоор тохируулагдаагүй байна. Апп нээх үед анхааруулга харагдана.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Мэдэгдэл илгээхийг зөвшөөрөөгүй байна. Хөтчийн тохиргооноос зөвшөөрнө үү.");
  const registration = await serviceWorker();
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription()
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.publicKey) });
  await postSubscription(subscription, settings);
  saveAlertSettings({ ...settings, push: true });
  try {
    window.localStorage.setItem(RENEWED_KEY, String(Date.now()));
  } catch {
    // Renewal will simply run again next visit.
  }
}

/**
 * Shows a notification from this phone itself, so the user sees at once that
 * notifications reach the screen (no server involved).
 */
export async function showTestNotification(): Promise<void> {
  await serviceWorker();
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification("Tsag-uur", {
    body: "Мэдэгдэл ажиллаж байна ✓ Аюул ойртвол ингэж ирнэ.",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: "tsag-uur-test",
  });
}

/** Unsubscribes this browser and deletes its record on the server. */
export async function disablePush(settings: AlertSettings): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => undefined);
    await subscription.unsubscribe().catch(() => false);
  }
  saveAlertSettings({ ...settings, push: false });
}

/**
 * Records expire on the server after 90 days; a weekly visit renews them
 * (and picks up a browser that rotated its subscription).
 */
export async function renewPushIfDue(settings: AlertSettings): Promise<void> {
  if (!settings.push || pushSupport() !== "supported" || Notification.permission !== "granted") return;
  let last = 0;
  try {
    last = Number(window.localStorage.getItem(RENEWED_KEY)) || 0;
  } catch {
    return;
  }
  if (Date.now() - last < RENEW_EVERY_MS) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await postSubscription(subscription, settings);
  window.localStorage.setItem(RENEWED_KEY, String(Date.now()));
}

export async function fetchAlerts(point: { latitude: number; longitude: number }, signal?: AbortSignal): Promise<readonly WeatherAlert[]> {
  const query = new URLSearchParams({ lat: String(roundForAlerts(point.latitude)), lon: String(roundForAlerts(point.longitude)) });
  const body = await requestWeather<{ alerts: readonly WeatherAlert[] }>(`/api/alerts?${query}`, async () => {
    const { fetchPointAlerts } = await import("./fetch-point-alerts");
    return fetchPointAlerts(point);
  }, "Анхааруулга шалгах мэдээ татагдсангүй.", { signal });
  return body.alerts;
}
