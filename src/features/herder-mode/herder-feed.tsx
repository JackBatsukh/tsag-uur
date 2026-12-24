"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import type { SpriteIconName } from "@/components/sprite-icon";
import { WeatherIcon } from "@/components/weather-icon";
import { enablePush, renewPushIfDue, useAlertSettings } from "@/features/alerts/alert-client";
import { LocationPicker, useMyLocation, useResolvedLabel } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { usePointForecast } from "@/features/weather-point/use-point-forecast";
import { relativeDayTimeMn } from "@/lib/format-mn";
import { weatherCodeLabelMn } from "@/lib/weather-code";

import { HazardResult, useHazards } from "./hazards";
import { SectionIcon } from "./herder-sections";
import type { HerderView, MissingLivestockDraft } from "./types";

type OpenView = (view: HerderView) => void;

// Read here directly: the full livestock store would pull the estimate code
// into the first screen.
const LIVESTOCK_KEY = "tsag-uur-herder-v2-livestock";

function readLocal(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as unknown;
  } catch {
    return null;
  }
}

function readLivestock(): MissingLivestockDraft | null {
  const value = readLocal(LIVESTOCK_KEY) as Partial<MissingLivestockDraft> | null;
  if (!value || typeof value !== "object" || typeof value.species !== "string") return null;
  return value.lastSeenLatitude && Number.isFinite(Date.parse(value.lastSeenTime ?? "")) ? value as MissingLivestockDraft : null;
}

function Post({ view, title, meta, aside, children, actions }: {
  readonly view: HerderView;
  readonly title: string;
  readonly meta: ReactNode;
  readonly aside?: ReactNode;
  readonly children?: ReactNode;
  readonly actions?: ReactNode;
}) {
  return <article className="post">
    <header className="post__head"><SectionIcon view={view} /><div><h2>{title}</h2><p>{meta}</p></div>{aside}</header>
    {children ? <div className="post__body">{children}</div> : null}
    {actions ? <div className="post__actions">{actions}</div> : null}
  </article>;
}

function Action({ icon, children, onClick }: { readonly icon: SpriteIconName; readonly children: ReactNode; readonly onClick: () => void }) {
  return <button type="button" onClick={onClick}><SpriteIcon name={icon} />{children}</button>;
}

function HazardPost({ place, label, openView }: { readonly place: PickedLocation; readonly label: string; readonly openView: OpenView }) {
  const hazards = useHazards(place);
  return <Post view="hazards" title="Аюулт үзэгдэл" meta={`${label} · ойрын 24 цаг`} actions={<>
    <Action icon="arrow" onClick={() => openView("hazards")}>Дэлгэрэнгүй</Action>
    <Action icon="bell" onClick={() => openView("notifications")}>Мэдэгдэл авах</Action>
  </>}><HazardResult state={hazards} /></Post>;
}

function WeatherPost({ place, label, now, openView, onChangePlace }: { readonly now: number; readonly place: PickedLocation; readonly label: string; readonly openView: OpenView; readonly onChangePlace: () => void }) {
  const state = usePointForecast(place.latitude, place.longitude);
  const forecast = "forecast" in state ? state.forecast : null;
  return <Post
    view="weather"
    title={label}
    meta={!forecast ? "Одоогийн цаг агаар" : <>Урьдчилсан мэдээ · {relativeDayTimeMn(forecast.fetchedAt, now)} татсан{state.status === "stale" ? <strong className="post__stale"> · хуучирсан</strong> : null}</>}
    actions={<>
      <Action icon="clock" onClick={() => openView("weather")}>24 цаг</Action>
      <Action icon="location" onClick={onChangePlace}>Газар солих</Action>
    </>}
  >
    {forecast ? <div className="post-weather">
      <WeatherIcon code={forecast.current.weatherCode} isDay={forecast.current.isDay} size={72} />
      <strong>{Math.round(forecast.current.temperatureC)}°</strong>
      <div><b>{weatherCodeLabelMn(forecast.current.weatherCode)}</b><span>Мэдрэгдэх {Math.round(forecast.current.apparentTemperatureC)}°</span><span><SpriteIcon name="wind" />Салхи {forecast.current.windSpeedMps.toFixed(0)} м/с</span></div>
    </div> : null}
    {state.status === "loading" ? <p className="loading-row" role="status">Татаж байна…</p> : null}
    {state.status === "outside" ? <p className="post__error">Байршил Монголоос гадна байна.</p> : null}
    {state.status === "error" ? <p className="post__error" role="alert">{state.message} <button type="button" className="link-button" onClick={state.retry}>Дахин оролдох</button></p> : null}
  </Post>;
}

const NEIGHBOUR_ASKED_KEY = "tsag-uur-herder-v2-neighbour-asked";
const LOST_TYPE = "herder-lost-livestock";

/**
 * Notices reach only people who turned them on, so ask once. Someone who
 * already gets weather alerts adds them with one tap; others go to settings.
 */
function NeighbourPost({ openView }: { readonly openView: OpenView }) {
  const settings = useAlertSettings();
  const [hidden, setHidden] = useState(() => readLocal(NEIGHBOUR_ASKED_KEY) === true);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const pushOn = settings?.push === true;
  if (pushOn && settings.types.includes(LOST_TYPE)) {
    // Stays on the feed so the herder can see that it is on.
    return <p className="neighbour-on" role="status">
      <SpriteIcon name="check" />
      <span><strong>Айл хөршдөө тусалж байна</strong>Ойр хавьд мал алга болбол утсанд тань ирнэ</span>
    </p>;
  }
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(NEIGHBOUR_ASKED_KEY, "true");
    } catch {
      // Asked again next visit.
    }
  };
  const accept = async () => {
    if (!settings || !pushOn) { openView("notifications"); return; }
    setBusy(true);
    try {
      await enablePush({ ...settings, types: [...settings.types, LOST_TYPE] });
      setStatus("Асаалаа. Ойр хавьд мал алга болбол утсанд тань ирнэ.");
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Асааж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };
  return <Post view="notifications" title="Айл хөршдөө туслах уу?" meta="Ойр хавьд мал алга болбол утсанд тань мэдэгдэнэ" actions={<>
    <button type="button" onClick={() => void accept()} disabled={busy}><SpriteIcon name="bell" />{busy ? "Асааж байна…" : "Туслах"}</button>
    <Action icon="close" onClick={hide}>Одоо биш</Action>
  </>}>{status ? <p className="post__error" role="alert">{status}</p> : null}</Post>;
}

/** The home feed: live cards for the herder's place, then what this phone keeps. */
export function HerderFeed({ openView }: { readonly openView: OpenView }) {
  const [place, setPlace] = useMyLocation();
  const [changing, setChanging] = useState(false);
  const [livestock] = useState(readLivestock);
  const [now] = useState(() => Date.now());
  const label = useResolvedLabel(place, place?.label) || "Миний байршил";

  // The alert strip normally renews push; it is not shown on the feed.
  const alertSettings = useAlertSettings();
  useEffect(() => {
    if (alertSettings) void renewPushIfDue(alertSettings).catch(() => undefined);
  }, [alertSettings]);

  const changePlace = (value: PickedLocation | null) => {
    setPlace(value);
    if (value) setChanging(false);
  };

  return <div className="feed">
    {!place || changing ? <section className="post post--place">
      <h2>{place ? "Газар солих" : "Нутгаа сонгоно уу"}</h2>
      <LocationPicker label="Цаг агаар, аюулыг энэ газраар харуулна" value={changing ? null : place} onChange={changePlace} rememberAsMine />
      {changing && place ? <button type="button" className="secondary-button" onClick={() => setChanging(false)}>Болих</button> : null}
    </section> : null}
    {place ? <HazardPost place={place} label={label} openView={openView} /> : null}
    {place ? <WeatherPost place={place} label={label} now={now} openView={openView} onChangePlace={() => setChanging(true)} /> : null}
    <NeighbourPost openView={openView} />
    {livestock ? <Post
      view="livestock"
      title={`Алга болсон мал: ${livestock.species}${livestock.count ? ` · ${livestock.count}` : ""}`}
      meta={`Сүүлд харсан: ${relativeDayTimeMn(livestock.lastSeenTime, now)}`}
      actions={<Action icon="search" onClick={() => openView("livestock")}>Хайлт үргэлжлүүлэх</Action>}
    >{livestock.lastSeenPlace || livestock.lastSeenPlaceLabel ? <p className="post__text">{livestock.lastSeenPlace || livestock.lastSeenPlaceLabel}</p> : null}</Post> : null}
  </div>;
}
