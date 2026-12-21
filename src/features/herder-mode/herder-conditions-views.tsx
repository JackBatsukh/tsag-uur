"use client";

import { useEffect, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { FireHotspotsPanel } from "@/features/fire/fire-hotspots-panel";
import { LocationPicker, useMyLocation } from "@/features/location/location-picker";
import { formatMnTime } from "@/lib/format-mn";

import { weatherCodeLabelMn } from "@/lib/weather-code";
import { HazardResult, useHazards } from "./hazards";
import { SectionRows } from "./herder-sections";
import { DataBadge, Notice, ScreenHeading } from "./herder-ui";
import type { HerderForecastPayload, HerderView } from "./types";

async function requestForecast(latitude: number, longitude: number): Promise<HerderForecastPayload> {
  const response = await fetch(`/api/herder-forecast?lat=${latitude}&lon=${longitude}`, { cache: "no-store" });
  const body = await response.json() as HerderForecastPayload | { readonly error?: string };
  if (!response.ok || !("current" in body)) throw new Error("error" in body ? body.error : "Мэдээлэл татаж чадсангүй.");
  return body;
}

function FireView({ onBack }: { readonly onBack: () => void }) {
  return <>
    <ScreenHeading title="Гал түймэр" description="Хаана, хэр хол, хэзээ илэрсэн" onBack={onBack} />
    <Notice tone="danger" icon="fire"><strong>Гал харвал 101.</strong> NASA FIRMS-ийн цэг нь хиймэл дагуулын дулааны илрүүлэлт (~375 м); батлагдсан түймэр эсвэл түүний хил биш.</Notice>
    <section className="data-card">
      <div className="data-card__header"><div><DataBadge kind="satellite">Хиймэл дагуулын өгөгдөл</DataBadge><h2>NASA FIRMS · VIIRS (3 хиймэл дагуул)</h2></div><a href="https://firms.modaps.eosdis.nasa.gov/" target="_blank" rel="noreferrer">Эх сурвалж</a></div>
      <FireHotspotsPanel />
    </section>
    <aside className="trust-strip"><SpriteIcon name="info" /><p>Хиймэл дагуул өдөрт хэд хэдэн удаа дайрч өнгөрдөг тул үүлтэй үед болон өнгөрөлтийн хооронд гал илрэхгүй байж болно. Монголын хил ба хилээс 25 км доторх цэгийг харуулна. Мэдээ нь өнгөрөлтөөс ~3 цагийн дотор шинэчлэгддэг. Монголын албан ёсны галын анхааруулгын эх сурвалж холбогдоогүй.</p></aside>
  </>;
}

function WeatherView({ onBack }: { readonly onBack: () => void }) {
  const [location, setLocation] = useMyLocation();
  const key = location ? `${location.latitude.toFixed(4)},${location.longitude.toFixed(4)}` : "";
  const [result, setResult] = useState<{ readonly key: string; readonly forecast?: HerderForecastPayload; readonly error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!location) return;
    let active = true;
    requestForecast(location.latitude, location.longitude)
      .then((forecast) => { if (active) setResult({ key, forecast }); })
      .catch((reason: unknown) => { if (active) setResult({ key, error: reason instanceof Error ? reason.message : "Мэдээлэл татаж чадсангүй." }); });
    return () => { active = false; };
    // `key` is the location's value; the object may be rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);
  const current = result?.key === key ? result : null;
  const forecast = current?.forecast ?? null;
  const loading = Boolean(location) && !current;
  return <>
    <ScreenHeading title="Цаг агаар" description="Одоо ба дараагийн 24 цаг" onBack={onBack} />
    <section className="form-card"><LocationPicker label="Байршил" value={location} onChange={setLocation} rememberAsMine /></section>
    {current?.error ? <div className="action-status" role="alert">{current.error} <button type="button" className="link-button" onClick={() => { setResult(null); setReload((value) => value + 1); }}>Дахин оролдох</button></div> : null}
    {loading ? <p className="loading-row" role="status">Урьдчилсан төлөв татаж байна…</p> : null}
    {!forecast ? (loading || current?.error ? null : <section className="empty-state"><SpriteIcon name="weather" /><h2>Байршлаа сонгоно уу</h2><p>«Миний байршил» дарах эсвэл сум, аймгийн нэрээр хайна уу.</p></section>) : <><section className="weather-now"><div><DataBadge kind="forecast">Урьдчилсан төлөв</DataBadge><p>Одоо</p><strong>{Math.round(forecast.current.temperatureC)}°</strong><span>{weatherCodeLabelMn(forecast.current.weatherCode)} · мэдрэгдэх {Math.round(forecast.current.apparentTemperatureC)}°</span></div><dl><div><dt>Салхи</dt><dd>{forecast.current.windSpeedMps.toFixed(1)} м/с</dd></div><div><dt>Ширүүсэлт</dt><dd>{forecast.current.windGustMps.toFixed(1)} м/с</dd></div><div><dt>Тунадас</dt><dd>{forecast.current.precipitationMm.toFixed(1)} мм</dd></div></dl></section><section className="hourly-card"><div className="data-card__header"><div><h2>Дараагийн 24 цаг</h2><p>{forecast.source.model}</p></div><span className="timestamp">{forecast.timezoneAbbreviation}</span></div><div className="hourly-list">{forecast.hourly.slice(0, 24).map((hour) => <article key={hour.time}><time>{formatMnTime(hour.time, forecast.timezone)}</time><strong>{Math.round(hour.temperatureC)}°</strong><span>{weatherCodeLabelMn(hour.weatherCode)}</span><small>Салхи {hour.windSpeedMps.toFixed(1)} м/с</small></article>)}</div></section><aside className="trust-strip"><SpriteIcon name="info" /><p>{forecast.limitationsMn.join(" ")}</p></aside></>}
  </>;
}

/**
 * Herder mode's second main system: the next 24 h of dangerous weather for
 * the herder's place (the same rules as push alerts), then the detail views.
 */
function HazardsView({ onBack, openView }: { readonly onBack: () => void; readonly openView: (view: HerderView) => void }) {
  const [location, setLocation] = useMyLocation();
  const hazards = useHazards(location);
  return <>
    <ScreenHeading title="Аюулт үзэгдэл" description="Таны нутагт ойрын 24 цагт" onBack={onBack} />
    <section className="form-card"><LocationPicker label="Нутаг, байршил" value={location} onChange={setLocation} rememberAsMine /></section>
    {location
      ? <section className="data-card" aria-label="Ойрын 24 цагийн аюулт үзэгдэл"><HazardResult state={hazards} /></section>
      : <section className="empty-state"><SpriteIcon name="weather" /><h2>Байршлаа сонгоно уу</h2><p>«Миний байршил» дарах эсвэл сум, аймгийн нэрээр хайна уу.</p></section>}
    <SectionRows views={["weather", "fire", "notifications"]} openView={openView} label="Дэлгэрэнгүй" />
  </>;
}

export function ConditionsViews({ view, onBack, openView }: { readonly view: HerderView; readonly onBack: () => void; readonly openView: (view: HerderView) => void }) {
  if (view === "hazards") return <HazardsView onBack={onBack} openView={openView} />;
  if (view === "fire") return <FireView onBack={onBack} />;
  if (view === "weather") return <WeatherView onBack={onBack} />;
  return null;
}
