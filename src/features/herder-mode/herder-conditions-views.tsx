"use client";

import { type FormEvent, useEffect, useState } from "react";

import { SpriteIcon, type SpriteIconName } from "@/components/sprite-icon";
import { fetchAlerts } from "@/features/alerts/alert-client";
import { ALERT_DEFINITIONS, formatAlertTime } from "@/features/alerts/alert-rules";
import type { WeatherAlert } from "@/features/alerts/alert-rules";
import { FireHotspotsPanel } from "@/features/fire/fire-hotspots-panel";
import { labelForPoint, LocationPicker, useMyLocation } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { formatMnDateTimeShort, formatMnTime } from "@/lib/format-mn";

import { forecastWindowFromTime, weatherCodeLabelMn } from "./forecast-utils";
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
    <ScreenHeading title="Гал түймрийн мэдээлэл" description="Хиймэл дагуулаас илэрсэн гал, танаас хэр хол, хэзээ илэрсэн" onBack={onBack} />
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
    <ScreenHeading title="Цаг агаар" description="Байршлын одоогийн төлөв ба дараагийн 24 цаг" onBack={onBack} />
    <section className="form-card"><LocationPicker label="Байршил" value={location} onChange={setLocation} rememberAsMine /></section>
    {current?.error ? <div className="action-status" role="alert">{current.error} <button type="button" className="link-button" onClick={() => { setResult(null); setReload((value) => value + 1); }}>Дахин оролдох</button></div> : null}
    {loading ? <p className="loading-row" role="status">Урьдчилсан төлөв татаж байна…</p> : null}
    {!forecast ? (loading || current?.error ? null : <section className="empty-state"><SpriteIcon name="weather" /><h2>Байршлаа сонгоно уу</h2><p>«Миний байршил» дарах эсвэл сум, аймгийн нэрээр хайна уу.</p></section>) : <><section className="weather-now"><div><DataBadge kind="forecast">Урьдчилсан төлөв</DataBadge><p>Одоо</p><strong>{Math.round(forecast.current.temperatureC)}°</strong><span>{weatherCodeLabelMn(forecast.current.weatherCode)} · мэдрэгдэх {Math.round(forecast.current.apparentTemperatureC)}°</span></div><dl><div><dt>Салхи</dt><dd>{forecast.current.windSpeedMps.toFixed(1)} м/с</dd></div><div><dt>Ширүүсэлт</dt><dd>{forecast.current.windGustMps.toFixed(1)} м/с</dd></div><div><dt>Тунадас</dt><dd>{forecast.current.precipitationMm.toFixed(1)} мм</dd></div></dl></section><section className="hourly-card"><div className="data-card__header"><div><h2>Дараагийн 24 цаг</h2><p>{forecast.source.model}</p></div><span className="timestamp">{forecast.timezoneAbbreviation}</span></div><div className="hourly-list">{forecast.hourly.slice(0, 24).map((hour) => <article key={hour.time}><time>{formatMnTime(hour.time, forecast.timezone)}</time><strong>{Math.round(hour.temperatureC)}°</strong><span>{weatherCodeLabelMn(hour.weatherCode)}</span><small>Салхи {hour.windSpeedMps.toFixed(1)} м/с</small></article>)}</div></section><aside className="trust-strip"><SpriteIcon name="info" /><p>{forecast.limitationsMn.join(" ")}</p></aside></>}
  </>;
}

function RoadView({ onBack }: { readonly onBack: () => void }) {
  const [from, setFrom] = useMyLocation();
  const [to, setTo] = useState<PickedLocation | null>(null);
  const [departure, setDeparture] = useState("");
  const [result, setResult] = useState<{
    readonly labels: readonly [string, string];
    readonly departure: string;
    readonly forecasts: readonly HerderForecastPayload[];
  } | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const plan = async (event: FormEvent) => {
    event.preventDefault();
    if (!from || !to) {
      setStatus(!from ? "Хаанаас явахаа сонгоно уу." : "Хаашаа явахаа сонгоно уу.");
      return;
    }
    if (departure && !Number.isFinite(Date.parse(departure))) {
      setStatus("Төлөвлөсөн огноо, цагаа шалгана уу.");
      return;
    }
    setLoading(true);
    setStatus("");
    setResult(null);
    try {
      const [forecasts, fromLabel, toLabel] = await Promise.all([
        Promise.all([requestForecast(from.latitude, from.longitude), requestForecast(to.latitude, to.longitude)]),
        from.label || labelForPoint(from),
        to.label || labelForPoint(to),
      ]);
      if (departure && forecasts.some((forecast) => forecastWindowFromTime(forecast.hourly, departure).length === 0)) {
        throw new Error("Сонгосон явах цаг 36 цагийн урьдчилсан төлвийн хүрээнээс гадуур байна.");
      }
      setResult({ labels: [fromLabel, toLabel], departure, forecasts });
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Төлөв татаж чадсангүй.");
    } finally {
      setLoading(false);
    }
  };
  return <>
    <ScreenHeading title="Замын сэрэмжлүүлэг" description="Урт замын эхлэл ба төгсгөлийн цаг агаарын тойм" onBack={onBack} />
    <Notice tone="warning" icon="road"><strong>Маршрут тооцоолохгүй.</strong> Хоёр цэгийг шулуун шугамаар зам гэж үзэхгүй. Албан ёсны зам хаалтын суваг холбогдоогүй.</Notice>
    <form className="form-card" onSubmit={plan}><div className="form-grid"><div className="wide"><LocationPicker label="Хаанаас" value={from} onChange={(value) => { setFrom(value); setResult(null); }} rememberAsMine /></div><div className="wide"><LocationPicker label="Хаашаа" value={to} onChange={(value) => { setTo(value); setResult(null); }} allowDevice={false} placeholder="Очих сум, аймаг" /></div><label><span>Төлөвлөсөн цаг (заавал биш)</span><input type="datetime-local" value={departure} onChange={(event) => setDeparture(event.target.value)} /></label></div><button className="primary-button" type="submit" disabled={loading}>{loading ? "Хоёр цэгийн төлөв татаж байна…" : "Цаг агаарын эрсдэл шалгах"}</button></form>
    {status ? <p className="action-status" role="alert">{status}</p> : null}
    {result ? <section className="route-results">{result.forecasts.map((forecast, index) => { const hours = forecastWindowFromTime(forecast.hourly, result.departure); const maxGust = Math.max(...hours.map((hour) => hour.windGustMps)); const minVisibility = Math.min(...hours.map((hour) => hour.visibilityM)); const precipitation = hours.reduce((sum, hour) => sum + hour.precipitationMm, 0); const formatTime = (time: string) => formatMnDateTimeShort(time, forecast.timezone); return <article key={index ? "destination" : "origin"}><DataBadge kind="forecast">{index ? "Очих цэг" : "Явах цэг"}</DataBadge><h2>{result.labels[index]}</h2><dl><div><dt>Салхины ширүүсэлт</dt><dd>{maxGust.toFixed(1)} м/с</dd></div><div><dt>{hours.length} цагийн тунадас</dt><dd>{precipitation.toFixed(1)} мм</dd></div><div><dt>Хамгийн бага үзэгдэх орчин</dt><dd>{Math.round(minVisibility / 1000)} км</dd></div></dl><p>Хүчинтэй: {formatTime(hours[0]!.time)} – {formatTime(hours.at(-1)!.time)} · {forecast.source.model}</p></article>; })}</section> : null}
    <aside className="trust-strip"><SpriteIcon name="info" /><p>Замын дундах нөхцөл, даваа, бодит явдаг зам, албан ёсны хаалтыг энэ хувилбар үнэлэхгүй.</p></aside>
  </>;
}

const HAZARD_DETAILS: readonly { view: HerderView; icon: SpriteIconName; title: string; description: string }[] = [
  { view: "weather", icon: "weather", title: "Цаг агаар", description: "Одоо ба дараагийн 24 цаг" },
  { view: "fire", icon: "fire", title: "Гал түймэр", description: "Хиймэл дагуулаас илэрсэн гал" },
  { view: "road", icon: "road", title: "Замын нөхцөл", description: "Хоёр газрын хоорондох цаг агаар" },
  { view: "notifications", icon: "bell", title: "Утсанд мэдэгдэл авах", description: "Аюулт үзэгдэл ойртоход сануулна" },
];

/**
 * Herder mode's second main system: the next 24 h of dangerous weather for
 * the herder's place (the same rules as push alerts), then the detail views.
 */
function HazardsView({ onBack, openView }: { readonly onBack: () => void; readonly openView: (view: HerderView) => void }) {
  const [location, setLocation] = useMyLocation();
  const key = location ? `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}` : "";
  const [result, setResult] = useState<{ readonly key: string; readonly alerts?: readonly WeatherAlert[]; readonly error?: string } | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!location) return;
    const controller = new AbortController();
    fetchAlerts(location, controller.signal)
      .then((alerts) => setResult({ key, alerts: alerts.filter((alert) => ALERT_DEFINITIONS[alert.type].group !== "farmer") }))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setResult({ key, error: reason instanceof Error ? reason.message : "Мэдээлэл татаж чадсангүй." });
      });
    return () => controller.abort();
    // `key` is the location's value; the object may be rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);
  const current = result?.key === key ? result : null;
  const loading = Boolean(location) && !current;
  return <>
    <ScreenHeading title="Цаг агаарын аюулт үзэгдэл" description="Таны нутагт ойрын 24 цагт аюултай цаг агаар байгаа эсэх" onBack={onBack} />
    <section className="form-card"><LocationPicker label="Нутаг, байршил" value={location} onChange={setLocation} rememberAsMine /></section>
    {loading ? <p className="loading-row" role="status">Шалгаж байна…</p> : null}
    {current?.error ? <div className="action-status" role="alert">{current.error} <button type="button" className="link-button" onClick={() => { setResult(null); setReload((value) => value + 1); }}>Дахин оролдох</button></div> : null}
    {!location ? <section className="empty-state"><SpriteIcon name="weather" /><h2>Байршлаа сонгоно уу</h2><p>«Миний байршил» дарах эсвэл сум, аймгийн нэрээр хайна уу.</p></section> : null}
    {current?.alerts ? (current.alerts.length
      ? <ul className="hazard-list" aria-label="Ойрын 24 цагийн аюулт үзэгдэл">
        {current.alerts.map((alert) => <li key={`${alert.type}-${alert.startTime}`} className="hazard-item">
          <strong>{alert.titleMn}</strong>
          <span>{alert.detailMn}</span>
          <small>{formatAlertTime(alert.startTime)} – {formatAlertTime(alert.endTime)} (УБ цагаар)</small>
        </li>)}
      </ul>
      : <section className="hazard-clear" role="status"><SpriteIcon name="check" /><div><strong>Ойрын 24 цагт аюултай үзэгдэл илрээгүй</strong><p>Цасан шуурга, хахир хүйтэн, огцом хүйтрэлт, хүчтэй салхи, шороон шуурга, зам мөстөлтийг шалгасан.</p></div></section>)
      : null}
    {current?.alerts ? <p className="muted-note">Урьдчилсан мэдээний загварын тооцоо, албан ёсны сэрэмжлүүлэг биш. Цаг уурын албаны мэдээг давхар сонсоно уу.</p> : null}
    <div className="other-list hazard-details">
      {HAZARD_DETAILS.map((item) => <button className="report-row" type="button" key={item.view} onClick={() => openView(item.view)}>
        <SpriteIcon name={item.icon} />
        <span><strong>{item.title}</strong><small>{item.description}</small></span>
        <SpriteIcon className="report-row__arrow" name="arrow" />
      </button>)}
    </div>
  </>;
}

export function ConditionsViews({ view, onBack, openView }: { readonly view: HerderView; readonly onBack: () => void; readonly openView: (view: HerderView) => void }) {
  if (view === "hazards") return <HazardsView onBack={onBack} openView={openView} />;
  if (view === "fire") return <FireView onBack={onBack} />;
  if (view === "weather") return <WeatherView onBack={onBack} />;
  if (view === "road") return <RoadView onBack={onBack} />;
  return null;
}
