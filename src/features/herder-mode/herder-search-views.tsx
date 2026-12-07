"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { labelForPoint, LocationPicker } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";

import { DynamicLivestockSearchMap } from "./dynamic-livestock-search-map";
import { compassLabelMn, simulateLivestockProbability } from "./livestock-probability";
import { DataBadge, Notice, ScreenHeading } from "./herder-ui";
import { buildLivestockMessage, manualSmsHref, validateLivestockShare, validateMissingPersonDraft } from "./safety";
import type { HerderCoordinates, HerderView, LivestockSearchPayload, MissingLivestockDraft, MissingPersonDraft } from "./types";

const LIVESTOCK_KEY = "tsag-uur-herder-v2-livestock";
const PERSON_KEY = "tsag-uur-herder-v2-person";
const EMPTY_LIVESTOCK: MissingLivestockDraft = { species: "Хонь", count: "", lastSeenTime: "", lastSeenPlace: "", directionNote: "", lastSeenLatitude: "", lastSeenLongitude: "", observedDirectionDegrees: "", maxSearchKm: "15" };
const EMPTY_PERSON: MissingPersonDraft = { identifyingDescription: "", lastKnownPlace: "", lastSeenTime: "", weatherNote: "", coordinatorContact: "", authorizationConfirmed: false, vulnerablePerson: false };

function restore<Value>(key: string, fallback: Value): Value {
  try { const value = window.localStorage.getItem(key); return value ? JSON.parse(value) as Value : fallback; }
  catch { return fallback; }
}

function validCoordinatePair(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

async function requestHistory(draft: MissingLivestockDraft): Promise<LivestockSearchPayload> {
  const response = await fetch(`/api/livestock-search?lat=${Number(draft.lastSeenLatitude)}&lon=${Number(draft.lastSeenLongitude)}&lastSeen=${encodeURIComponent(new Date(draft.lastSeenTime).toISOString())}`, { cache: "no-store" });
  const body = await response.json() as LivestockSearchPayload | { readonly error?: string };
  if (!response.ok || !("analysis" in body)) throw new Error("error" in body ? body.error : "Архив татаж чадсангүй.");
  return body;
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

/** Draft fields that change the weather archive request; others only re-run the local model. */
const ARCHIVE_FIELDS: readonly (keyof MissingLivestockDraft)[] = ["lastSeenLatitude", "lastSeenLongitude", "lastSeenTime"];

function LivestockView({ contacts, onBack }: { readonly contacts: string; readonly onBack: () => void }) {
  const [draft, setDraft] = useState<MissingLivestockDraft>(EMPTY_LIVESTOCK);
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState<LivestockSearchPayload | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setDraft(restore(LIVESTOCK_KEY, EMPTY_LIVESTOCK)), 0); return () => window.clearTimeout(timer); }, []);
  const trustedCount = contacts.split(/[,\n]/).filter((value) => value.trim()).length;
  const message = useMemo(() => buildLivestockMessage(draft), [draft]);
  // Species, heading and distance only re-run the local simulation (~30 ms).
  const probability = useMemo(() => search ? simulateLivestockProbability({
    origin: search.location,
    hours: search.hourly,
    species: draft.species,
    maxSearchKm: Number(draft.maxSearchKm),
    observedDirectionDegrees: draft.observedDirectionDegrees ? Number(draft.observedDirectionDegrees) : null,
  }) : null, [draft.maxSearchKm, draft.observedDirectionDegrees, draft.species, search]);

  const persist = (next: MissingLivestockDraft) => {
    try { window.localStorage.setItem(LIVESTOCK_KEY, JSON.stringify(next)); }
    catch { setStatus("Нооргийг энэ төхөөрөмжид хадгалж чадсангүй."); }
  };
  const update = <Key extends keyof MissingLivestockDraft>(key: Key, value: MissingLivestockDraft[Key]) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    setPreview(false);
    if (ARCHIVE_FIELDS.includes(key)) setSearch(null);
    persist(next);
  };
  const analyze = async (target: MissingLivestockDraft = draft) => {
    const latitude = Number(target.lastSeenLatitude);
    const longitude = Number(target.lastSeenLongitude);
    if (!target.lastSeenLatitude.trim() || !target.lastSeenLongitude.trim() || !validCoordinatePair(latitude, longitude)) {
      setStatus("Сүүлд харсан газраа сонгоно уу: «Миний байршил», газрын нэр эсвэл газрын зураг.");
      return;
    }
    if (!Number.isFinite(Date.parse(target.lastSeenTime))) { setStatus("Сүүлд харсан огноо, цагаа оруулна уу."); return; }
    setSearching(true); setStatus("");
    try { setSearch(await requestHistory(target)); }
    catch (reason) { setStatus(reason instanceof Error ? reason.message : "Архив татаж чадсангүй."); }
    finally { setSearching(false); }
  };
  const lastSeen: PickedLocation | null = useMemo(() => {
    const latitude = Number(draft.lastSeenLatitude);
    const longitude = Number(draft.lastSeenLongitude);
    if (!draft.lastSeenLatitude.trim() || !validCoordinatePair(latitude, longitude)) return null;
    return { latitude, longitude, label: draft.lastSeenPlaceLabel ?? "", source: "map" };
  }, [draft.lastSeenLatitude, draft.lastSeenLongitude, draft.lastSeenPlaceLabel]);
  const changeLastSeen = (value: PickedLocation | null) => {
    const next = {
      ...draft,
      lastSeenLatitude: value ? value.latitude.toFixed(5) : "",
      lastSeenLongitude: value ? value.longitude.toFixed(5) : "",
      lastSeenPlaceLabel: value?.label ?? "",
    };
    setDraft(next); setSearch(null); setPreview(false); persist(next); setStatus("");
  };
  const moveLastSeen = (point: HerderCoordinates) => {
    const next = { ...draft, lastSeenLatitude: point.latitude.toFixed(5), lastSeenLongitude: point.longitude.toFixed(5), lastSeenPlaceLabel: "" };
    setDraft(next); persist(next);
    // Name the new point for the message once the place list answers.
    void labelForPoint(point).then((label) => setDraft((current) => {
      if (current.lastSeenLatitude !== next.lastSeenLatitude || current.lastSeenLongitude !== next.lastSeenLongitude) return current;
      const named = { ...current, lastSeenPlaceLabel: label };
      persist(named);
      return named;
    }));
    void analyze(next);
  };
  const prepare = () => { const nextErrors = validateLivestockShare(draft, trustedCount); setErrors(nextErrors); setPreview(nextErrors.length === 0); };
  const copyMessage = () => {
    void navigator.clipboard.writeText(message)
      .then(() => setStatus("Мессеж хуулсан. Хүргэлт баталгаажаагүй."))
      .catch(() => setStatus("Автоматаар хуулж чадсангүй. Текстийг гараар хуулна уу."));
  };
  const core = probability?.contours[0];
  const wide = probability?.contours[1];
  const formatArea = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)} км²`;

  return <>
    <ScreenHeading title="Алга болсон мал" description="Хаана байж болохыг тооцож, итгэлтэй хүмүүстээ мэдэгдэнэ." onBack={onBack} />
    <section className="form-card">
      <div className="form-grid">
        <label><span>Малын төрөл</span><select value={draft.species} onChange={(event) => update("species", event.target.value)}><option>Хонь</option><option>Ямаа</option><option>Адуу</option><option>Үхэр</option><option>Сарлаг</option><option>Тэмээ</option></select></label>
        <label><span>Тоо</span><input inputMode="numeric" min="1" type="number" value={draft.count} onChange={(event) => update("count", event.target.value)} placeholder="12" /></label>
        <label><span>Сүүлд харсан цаг</span><input type="datetime-local" value={draft.lastSeenTime} onChange={(event) => update("lastSeenTime", event.target.value)} /></label>
        <label><span>Явсан зүг (харсан бол)</span><select value={draft.observedDirectionDegrees} onChange={(event) => update("observedDirectionDegrees", event.target.value)}>{DIRECTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        <div className="wide"><LocationPicker label="Сүүлд харсан газар" value={lastSeen} onChange={changeLastSeen} hint={search ? "Газрын зураг дээр дарж засаж болно." : undefined} /></div>
        <label><span>Нутгийн нэр (заавал биш)</span><input value={draft.lastSeenPlace} onChange={(event) => update("lastSeenPlace", event.target.value)} placeholder="Баг, уул усны нэр" /></label>
        <label><span>Хайх дээд зай (км)</span><input inputMode="numeric" min="1" max="100" type="number" value={draft.maxSearchKm} onChange={(event) => update("maxSearchKm", event.target.value)} /></label>
        <label className="wide"><span>Зүс, им, онцлог</span><textarea rows={2} value={draft.directionNote} onChange={(event) => update("directionNote", event.target.value)} placeholder="Улаан будагтай, хар толгойтой..." /></label>
      </div>
      <div className="button-row">
        <button className="primary-button" type="button" onClick={() => void analyze()} disabled={searching}>{searching ? "Тооцоолж байна…" : "Хаана байж болохыг тооцох"}</button>
        <button className="secondary-button" type="button" onClick={prepare}>Мессеж бэлдэх</button>
      </div>
      {errors.length ? <ul className="form-errors" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}
      {status ? <p className="action-status" role="status">{status}</p> : null}
    </section>

    {search && probability && core && wide ? <section className="analysis-card probability-card" aria-labelledby="probability-title">
      <div className="probability-card__head">
        <DataBadge kind="forecast">Тооцоолсон таамаглал</DataBadge>
        <h2 id="probability-title">Хамгийн магадлалтай: <strong>{probability.peak.distanceKm < 0.5 ? "сүүлд харсан газрын ойролцоо" : `${probability.peak.distanceKm.toFixed(1)} км, ${compassLabelMn(probability.peak.bearingDegrees)} зүгт`}</strong></h2>
      </div>
      <DynamicLivestockSearchMap location={search.location} result={probability} onSelectLocation={moveLastSeen} />
      <dl>
        <div><dt>50% магадлалтай бүс</dt><dd>{formatArea(core.areaKm2)}</dd></div>
        <div><dt>80% магадлалтай бүс</dt><dd>{formatArea(wide.areaKm2)}</dd></div>
        <div><dt>Өнгөрсөн хугацаа</dt><dd>{probability.hoursSimulated} цаг{probability.stormHours ? ` · ${probability.stormHours} шуургатай` : ""}</dd></div>
        <div><dt>Хамгийн хүчтэй салхи</dt><dd>{search.analysis.strongestWindMps.toFixed(1)} м/с</dd></div>
        <div><dt>Цас · тунадас</dt><dd>{search.analysis.totalSnowfallCm.toFixed(1)} см · {search.analysis.totalPrecipitationMm.toFixed(1)} мм</dd></div>
      </dl>
      <p className="probability-card__note">Өнгөрсөн цагийн салхи, цас болон малын төрлөөр мал хэрхэн явж болохыг 1500 удаа загварчилсан. Газрын бартаа, ус, хашаа тооцоогүй тул мөр, нутгийн мэдлэгээ давуу гэж үзээрэй. Газрын зураг дээр дарж сүүлд харсан цэгийг засна.</p>
    </section> : null}

    {preview ? <section className="preview-card">
      <DataBadge kind="local">Илгээгээгүй ноорог</DataBadge>
      <h2>Мессеж</h2>
      <pre>{message}</pre>
      <div className="share-actions">
        <button type="button" onClick={copyMessage}><SpriteIcon name="copy" />Хуулах</button>
        <a href={manualSmsHref(message)} onClick={() => setStatus("SMS апп нээгдлээ. Илгээх үйлдлийг та өөрөө хийнэ.")}><SpriteIcon name="message" />SMS нээх</a>
      </div>
      <p className="contact-note"><SpriteIcon name="person" /><span>{trustedCount ? `${trustedCount} итгэлтэй хүнд илгээхэд бэлэн. Яг байршлыг нийтэд бүү нийтэл.` : "«Миний хэсэг»-т итгэлтэй хүний дугаар нэмнэ үү."}</span></p>
    </section> : null}
  </>;
}

function PersonView({ onBack }: { readonly onBack: () => void }) {
  const [draft, setDraft] = useState<MissingPersonDraft>(EMPTY_PERSON);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [saved, setSaved] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setDraft(restore(PERSON_KEY, EMPTY_PERSON)), 0); return () => window.clearTimeout(timer); }, []);
  const update = <Key extends keyof MissingPersonDraft>(key: Key, value: MissingPersonDraft[Key]) => { setDraft({ ...draft, [key]: value }); setSaved(false); };
  const save = (event: FormEvent) => { event.preventDefault(); const nextErrors = validateMissingPersonDraft(draft); setErrors(nextErrors); if (nextErrors.length) return; try { window.localStorage.setItem(PERSON_KEY, JSON.stringify(draft)); setSaved(true); } catch { setErrors(["Нооргийг энэ төхөөрөмжид хадгалж чадсангүй."]); setSaved(false); } };
  return <>
    <ScreenHeading title="Сураггүй болсон хүн хайх" description="Нийтэд нээлттэй сан биш — зохион байгуулагчийн дотоод төлөвлөгөө" onBack={onBack} />
    <Notice tone="warning" icon="shield"><strong>Эмзэг мэдээлэл:</strong> зөвшөөрөлгүй нэр, зураг, яг байршлыг нийтэд бүү тавь. Хүүхдийн мэдээллийг эрх бүхий байгууллагатай хуваалцана.</Notice>
    <section className="official-actions"><a href="tel:102"><strong>102</strong><span>Цагдаад мэдэгдэх</span></a><a href="tel:105"><strong>105</strong><span>Онцгой байдлаас тусламж авах</span></a></section>
    <form className="form-card" onSubmit={save}><div className="section-title"><span>1</span><div><h2>Хайлтын дотоод ноорог</h2><p>Сервер рүү илгээхгүй, нийтэд харуулахгүй.</p></div></div><div className="form-grid">
      <label className="wide"><span>Нэр эсвэл таних тайлбар</span><input value={draft.identifyingDescription} onChange={(event) => update("identifyingDescription", event.target.value)} placeholder="Зөвшөөрөгдсөн хэмжээнд" /></label><label><span>Сүүлд байсан газар</span><input value={draft.lastKnownPlace} onChange={(event) => update("lastKnownPlace", event.target.value)} /></label><label><span>Сүүлд харсан цаг</span><input type="datetime-local" value={draft.lastSeenTime} onChange={(event) => update("lastSeenTime", event.target.value)} /></label><label><span>Тухайн үеийн цаг агаар</span><input value={draft.weatherNote} onChange={(event) => update("weatherNote", event.target.value)} placeholder="Мэдэж байвал" /></label><label><span>Зохицуулагчийн холбоо</span><input value={draft.coordinatorContact} onChange={(event) => update("coordinatorContact", event.target.value)} /></label><label className="check-field"><input type="checkbox" checked={draft.vulnerablePerson} onChange={(event) => update("vulnerablePerson", event.target.checked)} /><span>Хүүхэд эсвэл эмзэг хүн</span></label><label className="check-field wide"><input type="checkbox" checked={draft.authorizationConfirmed} onChange={(event) => update("authorizationConfirmed", event.target.checked)} /><span>Би энэ мэдээллийг дотоод төлөвлөгөөнд ашиглах зохих эрх / зөвшөөрөлтэй.</span></label>
    </div>{errors.length ? <ul className="form-errors" role="alert">{errors.map((error) => <li key={error}>{error}</li>)}</ul> : null}<button className="primary-button" type="submit">Энэ төхөөрөмжид ноорог хадгалах</button></form>
    {saved ? <div className="success-card" role="status"><SpriteIcon name="shield" /><div><strong>Дотоод ноорог хадгалагдлаа</strong><p>Нийтлээгүй, хэн нэгэнд илгээгээгүй.</p></div></div> : null}
    <section className="planner-card"><h2>Хайлтын бүс төлөвлөх зарчим</h2><ol><li>Сүүлд баталгаатай байсан цэгийг тэмдэглэ.</li><li>Хайсан бүсээ зохион байгуулагч өөрөө тэмдэглэ.</li><li>Баталгаатай ба баталгаагүй ажиглалтыг тусад нь хөтөл.</li><li>Салхинаас хүний одоогийн байршлыг бүү таа.</li></ol><p className="muted-note">Мэдээллийг хянах, хандах эрхийн систем байхгүй тул олон нийтэд нийтлэх боломжийг зориудаар хаасан.</p></section>
  </>;
}

export function SearchViews({ view, contacts, onBack }: { readonly view: HerderView; readonly contacts: string; readonly onBack: () => void }) {
  if (view === "livestock") return <LivestockView contacts={contacts} onBack={onBack} />;
  if (view === "person") return <PersonView onBack={onBack} />;
  return null;
}
