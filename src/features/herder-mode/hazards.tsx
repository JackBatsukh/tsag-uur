"use client";

import { useEffect, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { fetchAlerts } from "@/features/alerts/alert-client";
import { ALERT_DEFINITIONS } from "@/features/alerts/alert-rules";
import type { WeatherAlert } from "@/features/alerts/alert-rules";
import { relativeDayTimeMn } from "@/lib/format-mn";

const TIME_ZONE = "Asia/Ulaanbaatar";

export type HazardState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly alerts: readonly WeatherAlert[]; readonly checkedAt: number }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void };

type Settled = { readonly key: string } & (
  | { readonly alerts: readonly WeatherAlert[]; readonly checkedAt: number }
  | { readonly error: string }
);

/** Dangerous weather in the next 24 h for a place, farmer-only types left out. */
export function useHazards(point: { readonly latitude: number; readonly longitude: number } | null): HazardState {
  const key = point ? `${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}` : "";
  const [settled, setSettled] = useState<Settled | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!point) return;
    const controller = new AbortController();
    fetchAlerts(point, controller.signal)
      .then((alerts) => setSettled({
        key,
        alerts: alerts.filter((alert) => ALERT_DEFINITIONS[alert.type].group !== "farmer"),
        checkedAt: Date.now(),
      }))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setSettled({ key, error: reason instanceof Error ? reason.message : "Мэдээлэл татаж чадсангүй." });
      });
    return () => controller.abort();
    // `key` is the location's value; the object may be rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  if (!point) return { status: "idle" };
  if (settled?.key !== key) return { status: "loading" };
  if ("error" in settled) {
    return { status: "error", message: settled.error, retry: () => { setSettled(null); setAttempt((value) => value + 1); } };
  }
  return { status: "ready", alerts: settled.alerts, checkedAt: settled.checkedAt };
}

/** The hazards, or a clear "none found", with the honest source note. */
export function HazardResult({ state }: { readonly state: HazardState }) {
  if (state.status === "idle") return null;
  if (state.status === "loading") return <p className="loading-row" role="status">Шалгаж байна…</p>;
  if (state.status === "error") {
    return <p className="post__error" role="alert">{state.message} <button type="button" className="link-button" onClick={state.retry}>Дахин оролдох</button></p>;
  }
  return <>
    {state.alerts.length
      ? <ul className="hazard-list">
        {state.alerts.map((alert) => <li key={`${alert.type}-${alert.startTime}`} className="hazard-item">
          <strong><SpriteIcon name="alert" />{alert.titleMn}</strong>
          <span>{alert.detailMn}</span>
          <small>{relativeDayTimeMn(alert.startTime, state.checkedAt, TIME_ZONE)} – {relativeDayTimeMn(alert.endTime, state.checkedAt, TIME_ZONE)}</small>
        </li>)}
      </ul>
      : <p className="hazard-clear" role="status"><SpriteIcon name="check" /><strong>Ойрын 24 цагт аюултай үзэгдэл илрээгүй</strong></p>}
    <details className="more-info">
      <summary>Юуг шалгасан бэ?</summary>
      <p>Цасан шуурга, хахир хүйтэн, огцом хүйтрэлт, хүчтэй салхи, шороон шуурга, манан, зам мөстөлт. Урьдчилсан мэдээний загварын тооцоо бөгөөд албан ёсны сэрэмжлүүлэг биш. Цаг уурын албаны мэдээг давхар сонсоно уу.</p>
    </details>
  </>;
}
