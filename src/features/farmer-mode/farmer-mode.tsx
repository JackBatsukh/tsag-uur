"use client";

import { type FormEvent, type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import Link from "next/link";

import { AppBar } from "@/components/app-bar";
import { LazyAlertBanner } from "@/features/alerts/lazy-alert-banner";
import { LocationPicker, useResolvedLabel } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { formatMnCalendarDay, formatMnTime } from "@/lib/format-mn";

import { CROP_LABELS_MN, CROP_TYPES, MATURITY_LABELS_MN, MATURITY_VALUES, NOTE_KIND_LABELS_MN, NOTE_KINDS } from "./config";
import { buildFarmAdvice, shortDateMn } from "./farm-advisory";
import type { AdviceLevel, FarmAdvice } from "./farm-advisory";
import type { FarmForecast } from "./farm-forecast";
import {
  createEmptyFarmerState,
  FARMER_LEGACY_STORAGE_KEY,
  FARMER_STORAGE_KEY,
  migrateLegacyFarmerState,
  parseFarmerState,
  serializeFarmerState,
} from "./storage";
import type { CropMaturityObservation, CropType, FarmerLocalState, FarmField, FieldNoteKind } from "./types";

const CHANGE_EVENT = "tsag-uur-farmer-change";

const newId = () => globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(FARMER_STORAGE_KEY);
  } catch {
    return null;
  }
}

const subscribeNever = () => () => {};

function writeState(state: FarmerLocalState): boolean {
  try {
    window.localStorage.setItem(FARMER_STORAGE_KEY, serializeFarmerState(state));
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
}

const LEVEL_LABELS_MN: Record<AdviceLevel, string> = {
  good: "Тохиромжтой",
  watch: "Анхаарах",
  avoid: "Тохиромжгүй",
  "off-season": "Улирлын бус",
  unknown: "Мэдээлэл дутуу",
};

/** "12/8 10:00–14:00" for hour windows, "12/8" for day windows. */
function formatWindow(from: string, to: string): string {
  if (from.length <= 10) return from === to ? shortDateMn(from) : `${shortDateMn(from)}–${shortDateMn(to)}`;
  const endHour = String((Number(to.slice(11, 13)) + 1) % 24).padStart(2, "0");
  return `${shortDateMn(from.slice(0, 10))} ${from.slice(11, 16)}–${endHour}:00`;
}

function AdviceCard({ advice }: { readonly advice: FarmAdvice }) {
  return (
    <article className="advice-card" data-level={advice.level}>
      <header>
        <h3>{advice.titleMn}</h3>
        <span className="advice-level">{LEVEL_LABELS_MN[advice.level]}</span>
      </header>
      <p className="advice-summary">{advice.summaryMn}</p>
      {advice.windows.length && advice.id === "spray" ? (
        <ul className="advice-windows" aria-label="Тохиромжтой цагууд">
          {advice.windows.slice(0, 6).map((window) => <li key={window.from}>{formatWindow(window.from, window.to)}</li>)}
        </ul>
      ) : null}
      <details>
        <summary>Юунд үндэслэв, юуг мэдэхгүй вэ</summary>
        <ul>{advice.basisMn.map((line) => <li key={line}>{line}</li>)}</ul>
        {advice.unknownsMn.length ? (
          <>
            <p className="advice-unknowns-title">Тооцоолоогүй:</p>
            <ul>{advice.unknownsMn.map((line) => <li key={line}>{line}</li>)}</ul>
          </>
        ) : null}
      </details>
    </article>
  );
}

type ForecastResult = { readonly key: string; readonly forecast?: FarmForecast; readonly error?: string };

interface FieldForecastProps {
  readonly field: FarmField & { readonly location: NonNullable<FarmField["location"]> };
  /**
   * Content placed after the forecast. It is rendered only once the forecast
   * has settled, so the arriving cards never push it down (layout shift).
   */
  readonly children?: ReactNode;
}

function FieldForecast({ field, children }: FieldForecastProps) {
  const { latitude, longitude } = field.location;
  const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  const [result, setResult] = useState<ForecastResult | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    fetch(`/api/farm-forecast?lat=${latitude.toFixed(4)}&lon=${longitude.toFixed(4)}`)
      .then(async (response) => {
        const body = await response.json() as FarmForecast | { readonly error?: string };
        if (!response.ok || !("days" in body)) throw new Error("error" in body && body.error ? body.error : "Урьдчилсан төлөв татаж чадсангүй.");
        if (active) setResult({ key, forecast: body });
      })
      .catch((error: unknown) => {
        if (active) setResult({ key, error: error instanceof Error ? error.message : "Урьдчилсан төлөв татаж чадсангүй." });
      });
    return () => {
      active = false;
    };
  }, [key, latitude, longitude, reload]);

  const current = result?.key === key ? result : null;
  const forecast = current?.forecast ?? null;
  const advice = useMemo(
    () => (forecast ? buildFarmAdvice(forecast, { cropType: field.cropType, maturity: field.maturity }) : []),
    [field.cropType, field.maturity, forecast],
  );

  if (!current) return <p className="farm-status" role="status">Талбайн урьдчилсан төлөв татаж байна…</p>;
  if (current.error || !forecast) {
    return (
      <>
        <div className="farm-status farm-status--error" role="alert">
          {current.error}
          <button type="button" className="farm-button" onClick={() => { setResult(null); setReload((value) => value + 1); }}>Дахин оролдох</button>
        </div>
        {children}
      </>
    );
  }

  const upcoming = forecast.days.filter((day) => !day.past);
  const past = forecast.days.filter((day) => day.past);
  const pastRain = past.reduce((total, day) => total + day.rainMm, 0);
  const pastEt0 = past.reduce((total, day) => total + day.et0Mm, 0);

  return (
    <>
      <p className="farm-status" data-stale={forecast.stale ? "true" : undefined}>
        {forecast.stale ? <strong>Хуучирсан мэдээ. </strong> : null}
        {forecast.source.name} · {formatMnTime(forecast.fetchedAt, "Asia/Ulaanbaatar")}-д татсан · {CROP_LABELS_MN[field.cropType]}
      </p>
      <section className="advice-grid" aria-label="Зөвлөмж">
        {advice.map((item) => <AdviceCard key={item.id} advice={item} />)}
      </section>

      <section className="farm-card" aria-labelledby="week-title">
        <h2 id="week-title">Ирэх 7 хоног</h2>
        <div className="farm-table-scroll" tabIndex={0} role="region" aria-labelledby="week-title">
          <table className="farm-table">
            <thead>
              <tr>
                <th scope="col">Өдөр</th>
                <th scope="col">Бага / Их °C</th>
                <th scope="col">Бороо, мм</th>
                <th scope="col">Ширүүсэлт, м/с</th>
                <th scope="col">Хөрс 6 см, °C</th>
                <th scope="col">Ууршилт, мм</th>
              </tr>
            </thead>
            <tbody>
              {upcoming.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{formatMnCalendarDay(day.date)}</th>
                  <td data-frost={day.minC <= 0 ? "true" : undefined}>{Math.round(day.minC)} / {Math.round(day.maxC)}</td>
                  <td>{day.rainMm.toFixed(1)}{day.rainChancePercent !== null ? ` (${day.rainChancePercent}%)` : ""}</td>
                  <td>{day.gustMaxMps.toFixed(0)}</td>
                  <td>{day.soilTemp6cmC === null ? "—" : day.soilTemp6cmC.toFixed(0)}</td>
                  <td>{day.et0Mm.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="farm-note">
          Өнгөрсөн {past.length} хоног: бороо {pastRain.toFixed(1)} мм, ууршилт (ET₀) {pastEt0.toFixed(1)} мм.
          Бүх утга загварын тооцоо; ойрын цаг уурын станцын хэмжилт биш. {forecast.source.resolutionNoteMn}
        </p>
        <p className="farm-note">
          Эх сурвалж: <a href={forecast.source.url} target="_blank" rel="noreferrer">{forecast.source.name}</a>, {forecast.source.licence}.
          Шүршлэгийн шалгуур: GRDC (Австрали). Эдгээр нь Монголын талбайд баталгаажаагүй ерөнхий дүрэм — албан ёсны агрономийн зөвлөгөө биш.
        </p>
      </section>
      {children}
    </>
  );
}

interface FieldFormProps {
  readonly initial: FarmField | null;
  readonly onSave: (field: FarmField) => void;
  readonly onCancel: (() => void) | null;
  readonly onDelete: (() => void) | null;
}

function FieldForm({ initial, onSave, onCancel, onDelete }: FieldFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [cropType, setCropType] = useState<CropType>(initial?.cropType ?? "wheat");
  const [plantingDate, setPlantingDate] = useState(initial?.plantingDate ?? "");
  const [maturity, setMaturity] = useState<CropMaturityObservation>(initial?.maturity ?? "unknown");
  const [location, setLocation] = useState<PickedLocation | null>(
    initial?.location ? { ...initial.location, source: "map" } : null,
  );
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) { setError("Талбайн нэрийг бичнэ үү."); return; }
    if (!location) { setError("Талбайн байршлыг сонгоно уу."); return; }
    onSave({
      id: initial?.id ?? newId(),
      name: name.trim().slice(0, 120),
      cropType,
      plantingDate: plantingDate || null,
      maturity,
      location: { latitude: location.latitude, longitude: location.longitude, label: location.label },
    });
  };

  return (
    <form className="farm-card field-form" onSubmit={submit} noValidate>
      <h2>{initial ? "Талбай засах" : "Талбай нэмэх"}</h2>
      <label><span>Нэр</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Жишээ: Голын эргийн талбай" maxLength={120} /></label>
      <label><span>Таримал</span><select value={cropType} onChange={(event) => setCropType(event.target.value as CropType)}>{CROP_TYPES.map((crop) => <option key={crop} value={crop}>{CROP_LABELS_MN[crop]}</option>)}</select></label>
      <div className="field-form__wide"><LocationPicker label="Байршил" value={location} onChange={setLocation} hint="Талбай дээрээ байгаа бол «Миний байршил»-ыг дарна уу." /></div>
      <label><span>Тариалсан огноо (заавал биш)</span><input type="date" value={plantingDate} onChange={(event) => setPlantingDate(event.target.value)} /></label>
      <label><span>Ургацын боловсролт</span><select value={maturity} onChange={(event) => setMaturity(event.target.value as CropMaturityObservation)}>{MATURITY_VALUES.map((value) => <option key={value} value={value}>{MATURITY_LABELS_MN[value]}</option>)}</select></label>
      {error ? <p className="field-form__error" role="alert">{error}</p> : null}
      <div className="field-form__actions">
        <button type="submit" className="farm-button farm-button--primary">Хадгалах</button>
        {onCancel ? <button type="button" className="farm-button" onClick={onCancel}>Болих</button> : null}
        {onDelete ? (
          <button type="button" className="farm-button farm-button--danger" onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}>
            {confirmDelete ? "Тийм, устгах" : "Талбай устгах"}
          </button>
        ) : null}
      </div>
      <p className="farm-note">Талбайн мэдээлэл зөвхөн энэ утсанд хадгалагдана. Урьдчилсан төлөв авахад зөвхөн ~1 км бөөрөнхийлсөн байршил илгээнэ.</p>
    </form>
  );
}

function FieldNotes({ state, field, update }: { readonly state: FarmerLocalState; readonly field: FarmField; readonly update: (next: FarmerLocalState) => void }) {
  const [kind, setKind] = useState<FieldNoteKind>("crop-condition");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [text, setText] = useState("");
  const notes = state.notes.filter((note) => note.fieldId === field.id || note.fieldId === null);
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    update({ ...state, notes: [...state.notes, { id: newId(), fieldId: field.id, kind, date, text: text.trim().slice(0, 2_000) }] });
    setText("");
  };
  return (
    <section className="farm-card" aria-labelledby="notes-title">
      <h2 id="notes-title">Талбайн тэмдэглэл</h2>
      <form className="notes-form" onSubmit={add}>
        <label><span>Төрөл</span><select value={kind} onChange={(event) => setKind(event.target.value as FieldNoteKind)}>{NOTE_KINDS.map((value) => <option key={value} value={value}>{NOTE_KIND_LABELS_MN[value]}</option>)}</select></label>
        <label><span>Огноо</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label className="notes-form__text"><span>Тэмдэглэл</span><input value={text} onChange={(event) => setText(event.target.value)} placeholder="Жишээ: 20 мм усалсан" maxLength={2_000} /></label>
        <button type="submit" className="farm-button farm-button--primary">Нэмэх</button>
      </form>
      {notes.length ? (
        <ul className="notes-list">
          {[...notes].sort((left, right) => right.date.localeCompare(left.date)).map((note) => (
            <li key={note.id}>
              <span><strong>{formatMnCalendarDay(note.date)} · {NOTE_KIND_LABELS_MN[note.kind]}</strong>{note.text}</span>
              <button type="button" className="farm-button" onClick={() => update({ ...state, notes: state.notes.filter((item) => item.id !== note.id) })} aria-label={`${note.text} тэмдэглэлийг устгах`}>Устгах</button>
            </li>
          ))}
        </ul>
      ) : <p className="farm-note">Тэмдэглэл алга.</p>}
    </section>
  );
}

function FieldTitle({ field }: { readonly field: FarmField }) {
  const place = useResolvedLabel(field.location, field.location?.label ?? "");
  return <p className="field-place">{field.location ? place || "Байршил тодорхойлж байна…" : "Байршил сонгоогүй"}</p>;
}

export function FarmerMode() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const isClient = useSyncExternalStore(subscribeNever, () => true, () => false);
  const { state, recovered } = useMemo(() => parseFarmerState(raw), [raw]);
  const [editing, setEditing] = useState<"new" | "edit" | null>(null);
  const [message, setMessage] = useState("");

  // One-time move from the single-field v1 storage.
  useEffect(() => {
    if (readRaw() !== null) return;
    try {
      const migrated = migrateLegacyFarmerState(window.localStorage.getItem(FARMER_LEGACY_STORAGE_KEY), newId);
      if (migrated && writeState(migrated)) window.localStorage.removeItem(FARMER_LEGACY_STORAGE_KEY);
    } catch {
      // Storage blocked: nothing to migrate.
    }
  }, []);

  const update = (next: FarmerLocalState) => {
    if (!writeState(next)) setMessage("Энэ төхөөрөмжид хадгалж чадсангүй.");
  };
  const field = state.fields.find((candidate) => candidate.id === state.selectedFieldId) ?? null;
  const showForm = editing !== null || (isClient && state.fields.length === 0);

  const saveField = (saved: FarmField) => {
    const exists = state.fields.some((candidate) => candidate.id === saved.id);
    update({
      ...state,
      fields: exists ? state.fields.map((candidate) => (candidate.id === saved.id ? saved : candidate)) : [...state.fields, saved],
      selectedFieldId: saved.id,
    });
    setEditing(null);
    setMessage(`«${saved.name}» хадгалагдлаа.`);
  };

  const clearAll = (
    <ClearAll onClear={() => { update(createEmptyFarmerState()); setMessage("Бүх талбай, тэмдэглэлийг энэ төхөөрөмжөөс устгалаа."); }} />
  );
  const afterForecast = field ? (
    <>
      <FieldNotes state={state} field={field} update={update} />
      {clearAll}
    </>
  ) : null;

  const deleteField = (id: string) => {
    const fields = state.fields.filter((candidate) => candidate.id !== id);
    update({ ...state, fields, selectedFieldId: fields[0]?.id ?? null, notes: state.notes.filter((note) => note.fieldId !== id) });
    setEditing(null);
    setMessage("Талбайг устгалаа.");
  };

  return (
    <div className="farmer-app ds" data-mode="farmer">
      <a className="skip-link" href="#farmer-main">Үндсэн хэсэг рүү очих</a>
      <AppBar mode="farmer" />
      <main id="farmer-main" className="farmer-main">
        <div className="farmer-title">
          <h1>Тариалангийн цаг агаар</h1>
          <Link className="farm-button" href="/alerts#farmer" prefetch={false}>Анхааруулга авах</Link>
        </div>
        {recovered ? <p className="farm-status farm-status--error" role="status">Хадгалсан мэдээллийн зарим хэсэг гэмтсэн тул хаягдлаа.</p> : null}

        {state.fields.length ? (
          <nav className="field-tabs" aria-label="Миний талбайнууд">
            {state.fields.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={candidate.id === field?.id}
                onClick={() => { update({ ...state, selectedFieldId: candidate.id }); setEditing(null); }}
              >
                {candidate.name}
              </button>
            ))}
            <button type="button" className="field-tabs__add" onClick={() => setEditing("new")} aria-pressed={editing === "new"}>+ Талбай нэмэх</button>
          </nav>
        ) : null}

        {message ? <p className="farm-status" role="status">{message}</p> : null}

        {!isClient ? <p className="farm-status" role="status">Ачаалж байна…</p> : null}

        {showForm ? (
          <FieldForm
            key={editing === "edit" ? field?.id : "new"}
            initial={editing === "edit" ? field : null}
            onSave={saveField}
            onCancel={state.fields.length ? () => setEditing(null) : null}
            onDelete={editing === "edit" && field ? () => deleteField(field.id) : null}
          />
        ) : null}

        {field && !showForm ? (
          <>
            <section className="field-head">
              <div>
                <h2>{field.name}</h2>
                <FieldTitle field={field} />
                <p className="field-meta">{CROP_LABELS_MN[field.cropType]} · Боловсролт: {MATURITY_LABELS_MN[field.maturity]}{field.plantingDate ? ` · Тариалсан: ${formatMnCalendarDay(field.plantingDate)}` : ""}</p>
              </div>
              <button type="button" className="farm-button" onClick={() => setEditing("edit")}>Засах</button>
            </section>
            {field.location ? (
              <FieldForecast field={{ ...field, location: field.location }}>{afterForecast}</FieldForecast>
            ) : (
              <>
                <p className="farm-status">Зөвлөмж авахын тулд талбайн байршлыг сонгоно уу. <button type="button" className="farm-button" onClick={() => setEditing("edit")}>Байршил сонгох</button></p>
                {afterForecast}
              </>
            )}
          </>
        ) : null}

        {isClient && state.fields.length && (!field || showForm) ? clearAll : null}
      </main>
      {field?.location ? <LazyAlertBanner group="farmer" point={field.location} placeLabel={field.name} /> : null}
    </div>
  );
}

function ClearAll({ onClear }: { readonly onClear: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <section className="farm-card farm-card--danger">
      <h2>Энэ төхөөрөмж дээрх мэдээлэл</h2>
      <p className="farm-note">Бүх талбай, тэмдэглэлийг устгана. Буцаах боломжгүй.</p>
      <div className="field-form__actions">
        <button type="button" className="farm-button farm-button--danger" onClick={() => (confirm ? (onClear(), setConfirm(false)) : setConfirm(true))}>
          {confirm ? "Тийм, бүгдийг устгах" : "Бүгдийг устгах"}
        </button>
        {confirm ? <button type="button" className="farm-button" onClick={() => setConfirm(false)}>Болих</button> : null}
      </div>
    </section>
  );
}
