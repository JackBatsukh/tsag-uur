"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { type ComponentProps, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { LocationPicker } from "@/features/location/location-picker";
import { useSavedLocation } from "@/features/location/saved-location";
import type { PickedLocation } from "@/features/location/location-picker";

import { estimateLivestockArea } from "./livestock-estimate";
import { setLivestockOnMap } from "./livestock-map-flag";
import { LivestockNoticeCard } from "./livestock-notice-card";
import { livestockOverlay } from "./livestock-overlay";
import {
  LIVESTOCK_ASSUMPTIONS_MN,
  directionSummaryMn,
  settingSummaryMn,
  terrainSummaryMn,
  LivestockLegend,
  LivestockSchematic,
  WindRoseCard,
  estimateHeadline,
} from "./livestock-schematic";
import { LIVESTOCK_SPECIES, MAX_RADIUS_KM, MIN_RADIUS_KM, speciesByLabel } from "./livestock-species";
import {
  fetchLivestockTerrain,
  fetchLivestockWeather,
  lastSeenPoint,
  radiusKm,
  saveLivestockDraft,
  useLivestockDraft,
  useLivestockTerrain,
  useLivestockWeather,
  useNaturalZones,
  useWaterFeatures,
  weatherKey,
} from "./livestock-store";
import { DataBadge, Notice, ScreenHeading } from "./herder-ui";
import { MAX_SIGHTING_AGE_MS, buildLivestockMessage, manualSmsHref, sightingTimeProblem, validateLivestockShare, validateMissingPersonDraft } from "./safety";
import type { HerderView, MissingLivestockDraft, MissingPersonDraft } from "./types";

const mapPlaceholder = () => <div className="livestock-area-map livestock-area-map--loading" role="status">Газрын зураг ачаалж байна…</div>;

// MapLibre (about 1 MB) loads only once an estimate exists, never with the herder page.
const LivestockAreaMapNow = dynamic(() => import("./livestock-area-map"), { ssr: false, loading: mapPlaceholder });

/**
 * …and only when the map comes near the screen: under the neighbour notice
 * on a phone it often starts below the fold, so opening the screen does not
 * spend a slow connection on map code and tiles nobody is looking at yet.
 */
function LivestockAreaMap(props: ComponentProps<typeof LivestockAreaMapNow>) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const box = boxRef.current;
    if (near || !box) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true);
    }, { rootMargin: "300px 0px" });
    observer.observe(box);
    return () => observer.disconnect();
  }, [near]);
  if (near) return <LivestockAreaMapNow {...props} />;
  return <div ref={boxRef} className="livestock-area-map livestock-area-map--loading" role="status">Газрын зураг ачаалж байна…</div>;
}

/** Save-Data phones start on the tile-free sketch. */
function prefersSketch(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

const PERSON_KEY = "tsag-uur-herder-v2-person";
const EMPTY_PERSON: MissingPersonDraft = { identifyingDescription: "", lastKnownPlace: "", lastSeenTime: "", weatherNote: "", coordinatorContact: "", authorizationConfirmed: false, vulnerablePerson: false };

function restore<Value>(key: string, fallback: Value): Value {
  try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as Value : fallback; }
  catch { return fallback; }
}

/** Current local time as a datetime-local value. */
function nowLocalInput(offsetMs = 0): string {
  const now = new Date(Date.now() + offsetMs);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Local "YYYY-MM-DDTHH:mm" for `hour` o'clock, `daysAgo` days back. */
function localAt(daysAgo: number, hour: number): string {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  day.setHours(hour, 0, 0, 0);
  return new Date(day.getTime() - day.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** When herders usually notice: typing a date on an old phone is slow. */
function quickTimes(): readonly { readonly label: string; readonly value: string }[] {
  const hour = new Date().getHours();
  return [
    { label: "1 цагийн өмнө", value: nowLocalInput(-60 * 60_000) },
    hour >= 9 ? { label: "Өнөө өглөө", value: localAt(0, 8) } : { label: "Өчигдөр үдэш", value: localAt(1, 18) },
    { label: "Өчигдөр өглөө", value: localAt(1, 8) },
  ];
}

const DIRECTION_OPTIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: "", label: "Мэдэхгүй" },
  { value: "0", label: "Хойд" },
  { value: "45", label: "Зүүн хойд" },
  { value: "90", label: "Зүүн" },
  { value: "135", label: "Зүүн өмнөд" },
  { value: "180", label: "Өмнөд" },
  { value: "225", label: "Баруун өмнөд" },
  { value: "270", label: "Баруун" },
  { value: "315", label: "Баруун хойд" },
];

function LivestockView({ contacts, onBack }: { readonly contacts: string; readonly onBack: () => void }) {
  const draft = useLivestockDraft();
  const weather = useLivestockWeather();
  const terrain = useLivestockTerrain(draft);
  const water = useWaterFeatures(weather !== null);
  const zones = useNaturalZones(weather !== null);
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [status, setStatus] = useState("");
  const [searching, setSearching] = useState(false);
  const [visual, setVisual] = useState<"map" | "sketch">(() => (prefersSketch() ? "sketch" : "map"));
  const mapFailed = useCallback(() => setVisual("sketch"), []);
  // Saved people fill the SMS recipients; none is fine, the herder picks in the SMS app.
  const recipients = contacts.split(/[,\n;]/).map((value) => value.replace(/[^\d+]/g, "")).filter((value) => value.length >= 6).join(",");
  const species = speciesByLabel(draft.species);
  const radius = radiusKm(draft);
  const previousSightings = useMemo(() => draft.previousSightings ?? [], [draft.previousSightings]);
  const origin = lastSeenPoint(draft);
  const currentKey = weatherKey(draft);
  const observedBearing = draft.observedDirectionDegrees ? Number(draft.observedDirectionDegrees) : null;
  // The herder's saved place is their camp, which homing species walk back to.
  const savedLocation = useSavedLocation();
  const homeLatitude = savedLocation?.latitude ?? null;
  const homeLongitude = savedLocation?.longitude ?? null;
  // Analytic and instant: species, heading and radius re-run it locally.
  // `currentKey` pins the sighting point and time the weather belongs to.
  const estimate = useMemo(() => {
    if (!weather || weather.key !== currentKey) return null;
    const [latitude, longitude] = weather.key.split(",").map(Number);
    return estimateLivestockArea({
      origin: { latitude: latitude ?? Number.NaN, longitude: longitude ?? Number.NaN },
      hours: weather.hours,
      speciesLabel: draft.species,
      radiusKm: radius,
      observedBearingDegrees: observedBearing,
      home: homeLatitude !== null && homeLongitude !== null ? { latitude: homeLatitude, longitude: homeLongitude } : null,
      terrain,
      water,
      zones,
      windWeek: weather.windWeek,
    });
  }, [currentKey, draft.species, observedBearing, radius, weather, homeLatitude, homeLongitude, terrain, water, zones]);
  const overlay = useMemo(
    () => (estimate && currentKey ? livestockOverlay(estimate, previousSightings, currentKey) : null),
    [estimate, currentKey, previousSightings],
  );

  const save = (next: MissingLivestockDraft) => {
    if (!saveLivestockDraft(next)) setStatus("Тэмдэглэлийг энэ утсанд хадгалж чадсангүй.");
    setPreview(false);
  };
  const update = <Key extends keyof MissingLivestockDraft>(key: Key, value: MissingLivestockDraft[Key]) => save({ ...draft, [key]: value });

  const analyze = async () => {
    if (!lastSeenPoint(draft)) {
      setStatus("Сүүлд харсан газраа сонгоно уу: «Миний байршил» эсвэл газрын нэр.");
      return;
    }
    const timeProblem = sightingTimeProblem(draft.lastSeenTime, Date.now());
    if (timeProblem) { setStatus(timeProblem); return; }
    const time = Date.parse(draft.lastSeenTime);
    const previous = previousSightings[previousSightings.length - 1];
    if (previous && time <= Date.parse(previous.time)) {
      setStatus("Шинэ мэдээний цаг өмнөх мэдээнээс хойш байх ёстой.");
      return;
    }
    setSearching(true); setStatus("");
    try {
      const [, terrainOk] = await Promise.all([fetchLivestockWeather(draft), fetchLivestockTerrain(draft)]);
      if (!terrainOk) setStatus("Газрын гадаргын мэдээ татагдсангүй тул уул, хөндийг тооцоогүй. Дахин оролдож болно.");
    }
    catch (reason) { setStatus(reason instanceof Error ? reason.message : "Цаг агаарын архив татаж чадсангүй."); }
    finally { setSearching(false); }
  };

  const lastSeen: PickedLocation | null = origin
    ? { ...origin, label: draft.lastSeenPlaceLabel ?? "", source: "map" }
    : null;
  // Animals are most often lost from the herder's own camp: start there once.
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !savedLocation) return;
    prefilled.current = true;
    if (draft.lastSeenLatitude || previousSightings.length) return;
    // Written to the draft store (localStorage); the view re-reads it.
    saveLivestockDraft({
      ...draft,
      lastSeenLatitude: savedLocation.latitude.toFixed(5),
      lastSeenLongitude: savedLocation.longitude.toFixed(5),
      lastSeenPlaceLabel: savedLocation.label,
    });
    // Runs once, when the saved place is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedLocation]);

  const changeLastSeen = (value: PickedLocation | null) => {
    save({
      ...draft,
      lastSeenLatitude: value ? value.latitude.toFixed(5) : "",
      lastSeenLongitude: value ? value.longitude.toFixed(5) : "",
      lastSeenPlaceLabel: value?.label ?? "",
    });
    setStatus("");
  };

  // A newer sighting becomes the origin; the old one stays on the map.
  const addSighting = () => {
    if (!origin || !Number.isFinite(Date.parse(draft.lastSeenTime))) return;
    save({
      ...draft,
      previousSightings: [...previousSightings, {
        time: draft.lastSeenTime,
        latitude: origin.latitude,
        longitude: origin.longitude,
        label: draft.lastSeenPlaceLabel ?? "",
      }].slice(-5),
      lastSeenTime: nowLocalInput(),
      lastSeenLatitude: "",
      lastSeenLongitude: "",
      lastSeenPlaceLabel: "",
      observedDirectionDegrees: "",
    });
    setStatus("Шинээр харсан газар, цагаа оруулаад дахин тооцоолно уу.");
  };
  const clearSightings = () => { save({ ...draft, previousSightings: [] }); setStatus("Өмнөх мэдээг арилгалаа."); };

  const message = buildLivestockMessage(draft, estimate ? estimateHeadline(estimate) : "");
  const prepare = () => { const nextErrors = validateLivestockShare(draft); setErrors(nextErrors); setPreview(nextErrors.length === 0); };
  const copyMessage = () => {
    void navigator.clipboard.writeText(message)
      .then(() => setStatus("Мессеж хуулсан. Хүргэлт баталгаажаагүй."))
      .catch(() => setStatus("Автоматаар хуулж чадсангүй. Текстийг гараар хуулна уу."));
  };

  return <>
    <ScreenHeading title="Мал хайх" description="Хаана байж болохыг тооцно" onBack={onBack} />
    <section className="form-card">
      {previousSightings.length ? <p className="sighting-note">Өмнө {previousSightings.length} удаа харсан. Тооцоо хамгийн сүүлийн мэдээнээс эхэлнэ. <button type="button" className="text-button" onClick={clearSightings}>Өмнөх мэдээг арилгах</button></p> : null}
      <div className="form-grid">
        <label><span>Малын төрөл</span><select value={draft.species} onChange={(event) => update("species", event.target.value)}>{LIVESTOCK_SPECIES.map((item) => <option key={item.id}>{item.labelMn}</option>)}</select></label>
        <label><span>Тоо</span><input inputMode="numeric" min="1" type="number" value={draft.count} onChange={(event) => update("count", event.target.value)} placeholder="12" /></label>
        <label><span>{previousSightings.length ? "Шинээр харсан цаг" : "Сүүлд харсан цаг"} <small>(сүүлийн 7 хоногт)</small></span><input type="datetime-local" value={draft.lastSeenTime} min={nowLocalInput(-MAX_SIGHTING_AGE_MS)} max={nowLocalInput()} onChange={(event) => update("lastSeenTime", event.target.value)} /><span className="time-chips">{quickTimes().map((choice) => <button type="button" key={choice.label} aria-pressed={draft.lastSeenTime === choice.value} onClick={() => update("lastSeenTime", choice.value)}>{choice.label}</button>)}</span></label>
        <label><span>Явсан зүг (харсан бол)</span><select value={draft.observedDirectionDegrees} onChange={(event) => update("observedDirectionDegrees", event.target.value)}>{DIRECTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <div className="wide"><LocationPicker label={previousSightings.length ? "Шинээр харсан газар" : "Сүүлд харсан газар"} value={lastSeen} onChange={changeLastSeen} hint="Үндсэн газрын зураг дээр дарж ч засаж болно." /></div>
        <label className="wide"><span>Нутгийн нэр (заавал биш)</span><input value={draft.lastSeenPlace} onChange={(event) => update("lastSeenPlace", event.target.value)} placeholder="Баг, уул усны нэр" /></label>
        <label className="range-field wide"><span>Хайх дээд зай: <strong>{radius} км</strong></span><input type="range" min={MIN_RADIUS_KM} max={MAX_RADIUS_KM} step="1" value={radius} onChange={(event) => update("maxSearchKm", event.target.value)} aria-valuetext={`${radius} километр`} /><small>{species.labelMn}: санал болгох зай {species.defaultRadiusKm} км{draft.maxSearchKm ? <> · <button type="button" className="text-button" onClick={() => update("maxSearchKm", "")}>Буцаах</button></> : null}</small></label>
        <label className="wide"><span>Зүс, им, онцлог</span><textarea rows={2} value={draft.directionNote} onChange={(event) => update("directionNote", event.target.value)} placeholder="Улаан будагтай, хар толгойтой..." /></label>
      </div>
      <div className="button-row">
        <button className="primary-button" type="button" onClick={() => void analyze()} disabled={searching}>{searching ? "Тооцоолж байна…" : "Хаана байж болохыг тооцох"}</button>
        <button className="secondary-button" type="button" onClick={prepare}>Мессеж бэлдэх</button>
      </div>
      {errors.length ? <ul className="form-errors" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}
      {status ? <p className="action-status" role="status">{status}</p> : null}
    </section>

    {/* Telling the neighbours is the first thing to do, so it comes right under the button. */}
    {estimate && currentKey ? <LivestockNoticeCard estimate={estimate} draft={draft} zoneKey={`${currentKey}|${draft.species}|${radius}|${draft.observedDirectionDegrees}`} /> : null}

    {estimate ? <section className="analysis-card probability-card" aria-labelledby="probability-title">
      <div className="probability-card__head">
        <DataBadge kind="forecast">Тооцоолсон таамаглал</DataBadge>
        <h2 id="probability-title">Хамгийн их байж болох газар: <strong>{estimateHeadline(estimate)}</strong></h2>
      </div>
      <div className="livestock-visual-toggle" role="group" aria-label="Харах хэлбэр">
        <button type="button" aria-pressed={visual === "map"} onClick={() => setVisual("map")}>Газрын зураг</button>
        <button type="button" aria-pressed={visual === "sketch"} onClick={() => setVisual("sketch")}>Схем</button>
      </div>
      <div className="probability-card__visual" data-visual={visual}>
        {visual === "map" && overlay
          ? <LivestockAreaMap overlay={overlay} onFail={mapFailed} />
          : <LivestockSchematic estimate={estimate} previousSightings={previousSightings} water={water} />}
        <LivestockLegend estimate={estimate} hasPrevious={previousSightings.length > 0} />
      </div>
      <p className="livestock-centre">
        Бүсийн төв: <strong>{estimate.centre.latitude.toFixed(4)}, {estimate.centre.longitude.toFixed(4)}</strong>{" "}
        <a href={`https://www.google.com/maps/search/?api=1&query=${estimate.centre.latitude.toFixed(5)},${estimate.centre.longitude.toFixed(5)}`} target="_blank" rel="noopener noreferrer">Утасны газрын зурагт нээх</a>
      </p>
      <div className="button-row">
        <button className="secondary-button" type="button" onClick={addSighting}>Дахин харсан бол нэмэх</button>
        <Link className="secondary-button" href="/" prefetch={false} onClick={() => setLivestockOnMap(true)}><SpriteIcon name="location" />Цаг агаарын газрын зураг дээр харах</Link>
      </div>
      <dl>
        <div><dt>Өнгөрсөн хугацаа</dt><dd>{estimate.hours} цаг</dd></div>
        <div><dt>Салхинд туугдсан</dt><dd>{estimate.driftHours ? `${estimate.driftHours} цаг · ~${estimate.windDriftKm} км` : "Үгүй"}</dd></div>
        <div><dt>Хамгийн хүчтэй салхи</dt><dd>{estimate.strongestWindMps} м/с</dd></div>
        <div><dt>Цас</dt><dd>{estimate.snowfallCm} см</dd></div>
        {estimate.homingKm > 0 ? <div><dt>Хотон руу буцсан</dt><dd>~{estimate.homingKm} км</dd></div> : null}
        {estimate.stormHaltHours > 0 ? <div><dt>Шуурга хүлээсэн</dt><dd>{estimate.stormHaltHours} цаг</dd></div> : null}
        {estimate.terrain.turnHours > 0 ? <div><dt>Уул тойрсон</dt><dd>{estimate.terrain.turnHours} цаг</dd></div> : null}
        {estimate.terrain.shelterHours > 0 ? <div><dt>Нөмөрт хоргодсон</dt><dd>{estimate.terrain.shelterHours} цаг</dd></div> : null}
        {estimate.terrain.waterStopHours > 0 ? <div><dt>Гол, нуурт тулсан</dt><dd>{estimate.terrain.waterStopHours} цаг</dd></div> : null}
      </dl>
      <p className="livestock-terrain-note">{directionSummaryMn(estimate)} {terrainSummaryMn(estimate)} {settingSummaryMn(estimate)}</p>
      <p className="livestock-behaviour">{species.behaviourMn}</p>
      {species.homingKmh > 0 && !estimate.home ? <p className="probability-card__note">«Миний байршил»-д хотонгоо хадгалбал {species.labelMn} хотон руугаа буцах замыг тооцно.</p> : null}
      {weather?.windWeek?.length ? <WindRoseCard hours={weather.windWeek} /> : null}
      {estimate.limitedByRadius ? <p className="probability-card__note">Тооцоолсон бүс таны {estimate.limit.radiusKm} км хязгаараас давсан тул хязгаараар таслав. Мал үүнээс цааш явсан байж болно.</p> : null}
      <details className="probability-card__details">
        <summary>Яаж тооцсон, юуг шалгах вэ</summary>
        <p>Алга болсноос хойших цаг бүрийн салхи, цасыг (7 хоног хүртэл) ашиглан {species.labelMn} салхи {species.driftStartWindMps} м/с-ээс хүчтэй үед салхи даган туугдана гэж тооцсон. Салхины чиг, явсан зайг бага зэрэг өөрчилсөн олон хувилбарыг давхцуулсан тул бүс сүүлд харсан газраас нарийн эхэлж, салхины уруу өргөсдөг. Салхи сул үед ч мал харсан зүг, эсвэл өмнөх 7 хоногийн салхины уруу аажуухан бэлчин холдоно гэж үзсэн (малчдын туршлага, хэмжилтгүй). Энэ зүгийн тогтвортой байдлаас бүсийн өргөн хамаарна: салхи нэг зүгээс байнга салхилсан бол нарийн, хувирамтгай байсан бол өргөн. Санамсаргүй тоо ашиглаагүй: ижил мэдээлэл үргэлж ижил хариу өгнө.</p>
        <p>Газрын гадаргыг ~2 км торын өндрийн мэдээгээр (SRTM, GMTED2010) тооцсон: мал эгц өгсүүр авирахгүй хөндий даган эргэх, уулын нөмөрт хоргодох, адуу уруудах, ямаа өгсөх хандлагатай. Том гол, нуурыг (Natural Earth) 5–10-р сард саад гэж, мөстэй үед гатлах боломжтой гэж үзсэн.</p>
        <p>Байгалийн бүсийг RESOLVE Ecoregions 2017 (CC-BY 4.0) зургаас тодорхойлсон. Монголын ойт хээр, хээр, цөлөрхөг хээрт GPS зүүсэн хонины судалгаагаар (Lkhamaachin нар, 2026) бүсүүдийн хооронд өдөрт явах зай бараг ялгаагүй, харин улирлаар ялгаатай байсан (зун, намар ~6 км, өвөл, хавар ~4 км) тул бүсээр биш, улирлаар тохируулсан. Тайга, уулын ойд модод салхи сулруулдаг тул туугдалтыг хагасаар бууруулсан нь хэмжилтгүй таамаг.</p>
        <p className="advice-unknowns-title">Өөрөө шалгах зүйлс:</p>
        <ul className="livestock-assumptions">{LIVESTOCK_ASSUMPTIONS_MN.map((item) => <li key={item}>{item}</li>)}</ul>
      </details>
    </section> : null}

    {preview ? <section className="preview-card">
      <DataBadge kind="local">Илгээгээгүй тэмдэглэл</DataBadge>
      <h2>Мессеж</h2>
      <pre>{message}</pre>
      <div className="share-actions">
        <button type="button" onClick={copyMessage}><SpriteIcon name="copy" />Хуулах</button>
        <a href={manualSmsHref(message, recipients)} onClick={() => setStatus("Мессеж бичих цонх нээгдлээ. Илгээх товчийг та өөрөө дарна.")}><SpriteIcon name="message" />Мессеж бичих</a>
      </div>
      {recipients ? <p className="contact-note"><SpriteIcon name="person" /><span>Хадгалсан хүмүүс хүлээн авагчид орсон.</span></p> : null}
    </section> : null}
  </>;
}

function PersonView({ onBack }: { readonly onBack: () => void }) {
  const [draft, setDraft] = useState<MissingPersonDraft>(EMPTY_PERSON);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [saved, setSaved] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setDraft(restore(PERSON_KEY, EMPTY_PERSON)), 0); return () => window.clearTimeout(timer); }, []);
  const update = <Key extends keyof MissingPersonDraft>(key: Key, value: MissingPersonDraft[Key]) => { setDraft({ ...draft, [key]: value }); setSaved(false); };
  const save = (event: FormEvent) => { event.preventDefault(); const nextErrors = validateMissingPersonDraft(draft); setErrors(nextErrors); if (nextErrors.length) return; try { window.localStorage.setItem(PERSON_KEY, JSON.stringify(draft)); setSaved(true); } catch { setErrors(["Тэмдэглэлийг энэ утсанд хадгалж чадсангүй."]); setSaved(false); } };
  return <>
    <ScreenHeading title="Хүн хайх" description="Хайлтын төлөвлөгөө, нийтэд харагдахгүй" onBack={onBack} />
    <Notice tone="warning" icon="shield"><strong>Эмзэг мэдээлэл:</strong> зөвшөөрөлгүй нэр, зураг, яг байршлыг нийтэд бүү тавь. Хүүхдийн мэдээллийг эрх бүхий байгууллагатай хуваалцана.</Notice>
    <section className="official-actions"><a href="tel:102"><strong>102</strong><span>Цагдаад мэдэгдэх</span></a><a href="tel:105"><strong>105</strong><span>Онцгой байдлаас тусламж авах</span></a></section>
    <form className="form-card" onSubmit={save}><div className="section-title"><span>1</span><div><h2>Хайлтын дотоод тэмдэглэл</h2><p>Сервер рүү илгээхгүй, нийтэд харуулахгүй.</p></div></div><div className="form-grid">
      <label className="wide"><span>Нэр эсвэл таних тайлбар</span><input value={draft.identifyingDescription} onChange={(event) => update("identifyingDescription", event.target.value)} placeholder="Зөвшөөрөгдсөн хэмжээнд" /></label><label><span>Сүүлд байсан газар</span><input value={draft.lastKnownPlace} onChange={(event) => update("lastKnownPlace", event.target.value)} /></label><label><span>Сүүлд харсан цаг</span><input type="datetime-local" value={draft.lastSeenTime} onChange={(event) => update("lastSeenTime", event.target.value)} /></label><label><span>Тухайн үеийн цаг агаар</span><input value={draft.weatherNote} onChange={(event) => update("weatherNote", event.target.value)} placeholder="Мэдэж байвал" /></label><label><span>Зохицуулагчийн холбоо</span><input value={draft.coordinatorContact} onChange={(event) => update("coordinatorContact", event.target.value)} /></label><label className="check-field"><input type="checkbox" checked={draft.vulnerablePerson} onChange={(event) => update("vulnerablePerson", event.target.checked)} /><span>Хүүхэд эсвэл эмзэг хүн</span></label><label className="check-field wide"><input type="checkbox" checked={draft.authorizationConfirmed} onChange={(event) => update("authorizationConfirmed", event.target.checked)} /><span>Би энэ мэдээллийг дотоод төлөвлөгөөнд ашиглах зохих эрх / зөвшөөрөлтэй.</span></label>
    </div>{errors.length ? <ul className="form-errors" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}<button className="primary-button" type="submit">Энэ утсанд тэмдэглэл хадгалах</button></form>
    {saved ? <div className="success-card" role="status"><SpriteIcon name="shield" /><div><strong>Тэмдэглэл хадгалагдлаа</strong><p>Нийтлээгүй, хэн нэгэнд илгээгээгүй.</p></div></div> : null}
    <section className="planner-card"><h2>Хайлтын бүс төлөвлөх зарчим</h2><ol><li>Сүүлд баталгаатай байсан цэгийг тэмдэглэ.</li><li>Хайсан бүсээ зохион байгуулагч өөрөө тэмдэглэ.</li><li>Баталгаатай ба баталгаагүй ажиглалтыг тусад нь хөтөл.</li><li>Салхинаас хүний одоогийн байршлыг бүү таа.</li></ol><p className="muted-note">Мэдээллийг хянах, хандах эрхийн систем байхгүй тул олон нийтэд нийтлэх боломжийг зориудаар хаасан.</p></section>
  </>;
}

export function SearchViews({ view, contacts, onBack }: { readonly view: HerderView; readonly contacts: string; readonly onBack: () => void }) {
  if (view === "livestock") return <LivestockView contacts={contacts} onBack={onBack} />;
  if (view === "person") return <PersonView onBack={onBack} />;
  return null;
}
