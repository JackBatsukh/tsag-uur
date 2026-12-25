"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import type { SpriteIconName } from "@/components/sprite-icon";
import { WeatherIcon } from "@/components/weather-icon";
import { disablePush, enablePush, pushSupport, renewPushIfDue, roundForAlerts, useAlertSettings } from "@/features/alerts/alert-client";
import type { AlertSettings, PushSupport } from "@/features/alerts/alert-client";
import { LocationPicker, useMyLocation, useResolvedLabel } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { usePointForecast } from "@/features/weather-point/use-point-forecast";
import { relativeDayTimeMn } from "@/lib/format-mn";
import { weatherCodeLabelMn } from "@/lib/weather-code";

import { HazardResult, useHazards } from "./hazards";
import { animalsMn, whereFromMn } from "./livestock-notice";
import type { NoticeDetails } from "./livestock-notice";
import { fetchNotice, fetchReceivedNotices } from "./livestock-notice-client";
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

/** What to do when this phone cannot take notifications yet, as short steps. */
const FIX_STEPS_MN: Readonly<Record<Exclude<PushSupport, "supported">, readonly string[]>> = {
  "ios-install": [
    "Safari-ийн доод талын «Хуваалцах» товчийг (□↑) дарна.",
    "«Нүүр дэлгэцэд нэмэх» (Add to Home Screen) сонгоно.",
    "Нүүр дэлгэц дээрх Tsag-uur-ыг нээгээд «Туслах» дарна.",
  ],
  denied: [
    "Дээд талын хаягийн мөрний зүүн талын дүрсийг (🔒) дарна.",
    "«Мэдэгдэл» (Notifications) → «Зөвшөөрөх» (Allow) болгоно.",
    "Дахин «Туслах» дарна.",
  ],
  unsupported: [
    "Facebook, Messenger доторх хөтөч мэдэгдэл дэмжихгүй.",
    "Энэ хуудсыг Chrome (iPhone дээр Safari) хөтчөөр нээгээд «Туслах» дарна.",
  ],
  insecure: ["Tsag-uur-ын жинхэнэ (https://) хаягаар нээнэ үү."],
};

/** The only notification: someone's animals went missing near this place. */
function neighbourSettings(place: PickedLocation): AlertSettings {
  return {
    points: [{ latitude: place.latitude, longitude: place.longitude, label: (place.label || "Миний нутаг").slice(0, 60) }],
    types: [LOST_TYPE],
    push: true,
  };
}

/**
 * One tap: when animals go missing nearby, this phone is told, for the
 * herder's own place. Asked once; once on, a quiet line shows it is on.
 */
function NeighbourPost({ place }: { readonly place: PickedLocation | null }) {
  const settings = useAlertSettings();
  const on = settings?.push === true && settings.types.includes(LOST_TYPE);
  const [hidden, setHidden] = useState(() => readLocal(NEIGHBOUR_ASKED_KEY) === true);
  const [status, setStatus] = useState("");
  const [blocked, setBlocked] = useState<Exclude<PushSupport, "supported"> | null>(null);
  const [busy, setBusy] = useState(false);

  // A herder who moves camp is told about the new place, not the old one.
  const placeKey = place ? `${roundForAlerts(place.latitude)},${roundForAlerts(place.longitude)}` : "";
  const savedKey = settings?.points[0] ? `${roundForAlerts(settings.points[0].latitude)},${roundForAlerts(settings.points[0].longitude)}` : "";
  useEffect(() => {
    if (on && place && placeKey !== savedKey) void enablePush(neighbourSettings(place)).catch(() => undefined);
    // `placeKey` stands for the place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, placeKey, savedKey]);

  const accept = async () => {
    if (!place) { setStatus("Эхлээд дээрээс нутгаа сонгоно уу."); return; }
    const support = pushSupport();
    if (support !== "supported") { setBlocked(support); return; }
    setBusy(true);
    setStatus("");
    setBlocked(null);
    try {
      await enablePush(neighbourSettings(place));
    } catch (reason) {
      const after = pushSupport();
      if (after !== "supported") setBlocked(after);
      else setStatus(reason instanceof Error ? reason.message : "Асааж чадсангүй. Дахин оролдоно уу.");
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      await disablePush(settings);
    } finally {
      setBusy(false);
    }
  };
  const hide = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(NEIGHBOUR_ASKED_KEY, "true");
    } catch {
      // Asked again next visit.
    }
  };

  if (on) {
    return <div className="neighbour-on" role="status">
      <SpriteIcon name="check" />
      <span><strong>Айл хөршдөө тусалж байна</strong>Ойр хавьд мал алга болбол утсанд тань ирнэ</span>
      <button type="button" className="link-button" onClick={() => void turnOff()} disabled={busy}>Унтраах</button>
    </div>;
  }
  if (hidden) return null;
  return <Post view="lost" title="Айл хөршдөө туслах уу?" meta="Ойр хавьд мал алга болбол утсанд тань ирнэ" actions={<>
    <button type="button" onClick={() => void accept()} disabled={busy}><SpriteIcon name="bell" />{busy ? "Түр хүлээнэ үү…" : "Туслах"}</button>
    <Action icon="close" onClick={hide}>Одоо биш</Action>
  </>}>
    {blocked ? <ol className="neighbour-steps">{FIX_STEPS_MN[blocked].map((step) => <li key={step}>{step}</li>)}</ol> : null}
    {status ? <p className="post__error" role="alert">{status}</p> : null}
    {!blocked && !status ? <p className="post__text">Утас «Зөвшөөрөх үү?» гэж асуувал <strong>«Зөвшөөрөх»</strong> дарна уу.</p> : null}
  </Post>;
}

/**
 * Searches near this herder that their phone was told about, still going on.
 * A missed or swiped-away notification is not lost: it waits here.
 */
function NearbyLostPosts({ place, now }: { readonly place: PickedLocation; readonly now: number }) {
  const settings = useAlertSettings();
  const on = settings?.push === true && settings.types.includes(LOST_TYPE);
  const [notices, setNotices] = useState<readonly { id: string; createdAt: string; details: NoticeDetails }[]>([]);
  useEffect(() => {
    if (!on) return;
    const controller = new AbortController();
    void fetchReceivedNotices(controller.signal)
      .then((list) => Promise.all(list.slice(0, 3).map(async (item) => {
        const view = await fetchNotice(item.id, controller.signal);
        return view.status === "open" ? { id: item.id, createdAt: item.createdAt, details: view.details } : null;
      })))
      .then((found) => setNotices(found.filter((item) => item !== null)))
      .catch(() => undefined);
    return () => controller.abort();
  }, [on]);
  if (!on) return null;
  return <>{notices.map(({ id, createdAt, details }) => <Post
    key={id}
    view="lost"
    title={`Ойр хавьд ${animalsMn(details)} алга болжээ`}
    meta={`${relativeDayTimeMn(createdAt, now)} · ${whereFromMn(place, details.centre)} байж магадгүй`}
    actions={<>
      <a href={`tel:${details.phone}`}><SpriteIcon name="sos" />Харсан бол залгах</a>
      <a href={`#lost=${id}`}><SpriteIcon name="location" />Газрын зураг</a>
    </>}
  >{details.marks ? <p className="post__text">{details.marks}</p> : null}</Post>)}</>;
}

/** The home feed: live cards for the herder's place, then what this phone keeps. */
export function HerderFeed({ openView }: { readonly openView: OpenView }) {
  const [place, setPlace] = useMyLocation();
  const [changing, setChanging] = useState(false);
  const [livestock] = useState(readLivestock);
  const [now] = useState(() => Date.now());
  const label = useResolvedLabel(place, place?.label) || "Миний байршил";

  // Keeps the server record alive. Weather alert pushes were removed, so a
  // phone that only had those is unsubscribed and its record deleted.
  const alertSettings = useAlertSettings();
  useEffect(() => {
    if (!alertSettings?.push) return;
    const job = alertSettings.types.includes(LOST_TYPE)
      ? renewPushIfDue({ ...alertSettings, types: [LOST_TYPE] })
      : disablePush(alertSettings);
    void job.catch(() => undefined);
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
    {place ? <NearbyLostPosts place={place} now={now} /> : null}
    {place ? <NeighbourPost place={place} /> : null}
    {place ? <HazardPost place={place} label={label} openView={openView} /> : null}
    {place ? <WeatherPost place={place} label={label} now={now} openView={openView} onChangePlace={() => setChanging(true)} /> : null}
    {livestock ? <Post
      view="livestock"
      title={`Алга болсон мал: ${livestock.species}${livestock.count ? ` · ${livestock.count}` : ""}`}
      meta={`Сүүлд харсан: ${relativeDayTimeMn(livestock.lastSeenTime, now)}`}
      actions={<Action icon="search" onClick={() => openView("livestock")}>Хайлт үргэлжлүүлэх</Action>}
    >{livestock.lastSeenPlace || livestock.lastSeenPlaceLabel ? <p className="post__text">{livestock.lastSeenPlace || livestock.lastSeenPlaceLabel}</p> : null}</Post> : null}
  </div>;
}
