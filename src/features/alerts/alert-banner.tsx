"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import "./alerts.css";
import { fetchAlerts, renewPushIfDue, useAlertSettings } from "./alert-client";
import { alertDedupeKey, alertTypesFor } from "./alert-rules";
import type { AlertGroup, WeatherAlert } from "./alert-rules";

const DISMISSED_KEY = "tsag-uur-alerts-dismissed";

function dismissedKeys(): string[] {
  try {
    return JSON.parse(window.sessionStorage.getItem(DISMISSED_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

interface AlertBannerProps {
  readonly group: AlertGroup;
  readonly point: { readonly latitude: number; readonly longitude: number };
  readonly placeLabel?: string;
}

/**
 * In-app fallback for push: after the page is idle, checks the same alert
 * rules for this point and shows the first one in a fixed strip (fixed, so
 * it never pushes content down). Dismissed alerts stay hidden this session.
 */
export function AlertBanner({ group, point, placeLabel = "" }: AlertBannerProps) {
  const settings = useAlertSettings();
  const [result, setResult] = useState<{ key: string; alerts: readonly WeatherAlert[] } | null>(null);
  const [dismissed, setDismissed] = useState<readonly string[]>([]);
  const key = `${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}`;
  const types = settings?.types.length ? settings.types : alertTypesFor(group);

  useEffect(() => {
    const controller = new AbortController();
    const run = () => {
      setDismissed(dismissedKeys());
      fetchAlerts(point, controller.signal)
        .then((alerts) => setResult({ key, alerts }))
        .catch(() => undefined);
    };
    const idle = "requestIdleCallback" in window
      ? window.requestIdleCallback(run, { timeout: 4_000 })
      : globalThis.setTimeout(run, 2_000);
    return () => {
      controller.abort();
      if ("cancelIdleCallback" in window) window.cancelIdleCallback(idle as number);
      else globalThis.clearTimeout(idle as ReturnType<typeof setTimeout>);
    };
    // `key` captures the point's value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (settings) void renewPushIfDue(settings).catch(() => undefined);
  }, [settings]);

  const visible = result?.key === key
    ? result.alerts.filter((alert) => types.includes(alert.type) && !dismissed.includes(`${key}:${alertDedupeKey(alert)}`))
    : [];
  const [first] = visible;
  if (!first) return null;

  const dismiss = () => {
    const next = [...dismissed, ...visible.map((alert) => `${key}:${alertDedupeKey(alert)}`)];
    setDismissed(next);
    try {
      window.sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(next.slice(-50)));
    } catch {
      // Hidden for this page view only.
    }
  };

  return (
    <aside className="alert-banner" role="alert" aria-label="Цаг агаарын анхааруулга">
      <span className="alert-banner__icon" aria-hidden="true">!</span>
      <div className="alert-banner__text">
        <strong>{first.titleMn}{visible.length > 1 ? ` (+${visible.length - 1})` : ""}</strong>
        <span>{placeLabel ? `${placeLabel}: ` : ""}{first.detailMn}</span>
        <small>Загварын тооцоо, албан ёсны сэрэмжлүүлэг биш · <Link href={`/alerts#${group}`} prefetch={false}>Тохиргоо</Link></small>
      </div>
      <button type="button" onClick={dismiss} aria-label="Анхааруулгыг хаах">✕</button>
    </aside>
  );
}
