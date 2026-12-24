"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { FARMER_STORAGE_KEY } from "@/features/farmer-mode/storage";
import { LocationPicker } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { useSavedLocation } from "@/features/location/saved-location";

import "./alerts.css";
import {
  disablePush,
  enablePush,
  fetchAlerts,
  fetchPushConfig,
  pushSupport,
  saveAlertSettings,
  showTestNotification,
  useAlertSettings,
} from "./alert-client";
import type { AlertPlace, AlertSettings as Settings, PushSupport } from "./alert-client";
import { defaultAlertPoints } from "./default-points";
import { ALERT_DEFINITIONS, alertTypesFor } from "./alert-rules";
import type { AlertGroup, AlertType, WeatherAlert } from "./alert-rules";

/** What to do when this phone cannot take notifications yet, as short steps. */
const FIX_STEPS_MN: Readonly<Record<Exclude<PushSupport, "supported">, { readonly title: string; readonly steps: readonly string[] }>> = {
  "ios-install": {
    title: "iPhone дээр эхлээд нүүр дэлгэцэд нэмнэ",
    steps: [
      "Safari-ийн доод талын «Хуваалцах» товчийг (□↑) дарна.",
      "«Нүүр дэлгэцэд нэмэх» (Add to Home Screen) сонгоно.",
      "Нүүр дэлгэц дээрх Tsag-uur-ыг нээгээд энд орж «Мэдэгдэл асаах» дарна.",
    ],
  },
  denied: {
    title: "Мэдэгдлийг хориглосон байна",
    steps: [
      "Дээд талын хаягийн мөрний зүүн талын дүрсийг (🔒) дарна.",
      "«Мэдэгдэл» (Notifications) → «Зөвшөөрөх» (Allow) болгоно.",
      "Доорх «Дахин шалгах» товчийг дарна.",
    ],
  },
  unsupported: {
    title: "Энэ хөтөч мэдэгдэл дэмжихгүй",
    steps: [
      "Facebook, Messenger доторх хөтөч мэдэгдэл дэмжихгүй.",
      "Энэ хуудсыг Chrome (iPhone дээр Safari) хөтчөөр нээнэ үү.",
    ],
  },
  insecure: {
    title: "Аюулгүй хаягаар нээгээгүй байна",
    steps: ["Хаяг https:// гэж эхэлсэн байх ёстой. Tsag-uur-ын жинхэнэ хаягаар нээнэ үү."],
  },
};

function readFarmer(): string | null {
  try {
    return window.localStorage.getItem(FARMER_STORAGE_KEY);
  } catch {
    return null;
  }
}

function subscribeStorage(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** The farmer's stored fields as raw text; null on the server and when not needed. */
function useFarmerRaw(enabled: boolean): string | null {
  return useSyncExternalStore(subscribeStorage, () => (enabled ? readFarmer() : null), () => null);
}

function CurrentAlerts({ point }: { readonly point: AlertPlace }) {
  const [state, setState] = useState<{ key: string; alerts: readonly WeatherAlert[] | null; error: boolean } | null>(null);
  const key = `${point.latitude},${point.longitude}`;
  useEffect(() => {
    const controller = new AbortController();
    fetchAlerts(point, controller.signal)
      .then((alerts) => setState({ key, alerts, error: false }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, alerts: null, error: true });
      });
    return () => controller.abort();
    // `key` captures the point's value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = state?.key === key ? state : null;
  if (!current) return <p className="alert-muted">Шалгаж байна…</p>;
  if (current.error || !current.alerts) return <p className="alert-muted">Одоо шалгаж чадсангүй.</p>;
  if (current.alerts.length === 0) return <p className="alert-muted">Одоогоор аюул алга.</p>;
  return (
    <ul className="alert-current">
      {current.alerts.map((alert) => (
        <li key={alert.type}><strong>{alert.titleMn}</strong> {alert.detailMn}</li>
      ))}
    </ul>
  );
}

function FixSteps({ support, onRecheck }: { readonly support: Exclude<PushSupport, "supported">; readonly onRecheck: () => void }) {
  const fix = FIX_STEPS_MN[support];
  return (
    <div className="alert-fix" role="status">
      <strong>{fix.title}</strong>
      <ol>{fix.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      {support === "denied" ? <button type="button" className="alert-button" onClick={onRecheck}>Дахин шалгах</button> : null}
    </div>
  );
}

const placeName = (point: AlertPlace) => point.label || `${point.latitude.toFixed(2)}, ${point.longitude.toFixed(2)}`;

/**
 * Phone notifications in one big step: the place and the user's own kind of
 * warnings are filled in, one button turns them on and a test notification
 * shows they arrive. Places and kinds can be changed behind a tap. Without
 * push the same rules still show as a banner inside the app.
 */
export function AlertSettings({ group }: { readonly group: AlertGroup }) {
  const stored = useAlertSettings();
  const saved = useSavedLocation();
  const farmerRaw = useFarmerRaw(group === "farmer");
  const groupTypes = alertTypesFor(group);
  const defaultPoints = defaultAlertPoints(group, saved, farmerRaw);
  const settings: Settings = stored ?? { points: defaultPoints, types: groupTypes, push: false };
  const hasGroupType = settings.types.some((type) => groupTypes.includes(type));
  // "On" here means on for this person's own warnings, not just any.
  const isOn = settings.push && hasGroupType;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [serverReady, setServerReady] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) setSupport(pushSupport());
    }, 0);
    fetchPushConfig()
      .then((config) => { if (active) setServerReady(config.configured); })
      .catch(() => { if (active) setServerReady(false); });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const test = async () => {
    try {
      await showTestNotification();
      setStatus("Утсандаа «Мэдэгдэл ажиллаж байна» гэсэн мэдэгдэл ирсэн бол бүх зүйл зөв.");
    } catch {
      setStatus("Туршилтын мэдэгдэл гаргаж чадсангүй. Утасны тохиргоонд Tsag-uur-ын мэдэгдэл нээлттэй эсэхийг шалгана уу.");
    }
  };

  const register = async (next: Settings, done: string, withTest: boolean) => {
    setBusy(true);
    setStatus("Түр хүлээнэ үү…");
    try {
      await enablePush(next);
      setStatus(done);
      if (withTest) await test();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Асааж чадсангүй. Дахин оролдоно уу.");
      setSupport(pushSupport());
    } finally {
      setBusy(false);
    }
  };

  // While notifications are on, every change is sent to the server at once.
  const update = (next: Settings) => {
    if (next.push && next.points.length === 0) { setStatus("Дор хаяж нэг газар үлдээнэ үү."); return; }
    if (next.push && next.types.length === 0) { setStatus("Дор хаяж нэгийг сонгосон байна уу."); return; }
    saveAlertSettings(next);
    if (next.push) void register(next, "Хадгаллаа ✓", false);
    else setStatus("");
  };
  const toggleType = (type: AlertType) => update({
    ...settings,
    types: settings.types.includes(type) ? settings.types.filter((item) => item !== type) : [...settings.types, type],
  });
  const addPoint = (value: PickedLocation | null) => {
    if (!value) return;
    setAdding(false);
    update({ ...settings, points: [...settings.points, { latitude: value.latitude, longitude: value.longitude, label: value.label }].slice(0, 3) });
  };
  const removePoint = (index: number) => update({ ...settings, points: settings.points.filter((_, at) => at !== index) });

  const turnOn = () => {
    const next: Settings = {
      points: settings.points.length ? settings.points : defaultPoints,
      types: hasGroupType ? settings.types : [...settings.types, ...groupTypes],
      push: settings.push,
    };
    if (next.points.length === 0) { setAdding(true); setStatus("Эхлээд газраа сонгоно уу."); return; }
    void register(next, "Асаалаа ✓", true);
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      await disablePush(settings);
      setStatus("Унтраалаа. Серверт хадгалсан мэдээллийг устгасан.");
    } finally {
      setBusy(false);
    }
  };

  const blocked = support && support !== "supported" ? support : null;
  const canPush = support === "supported" && serverReady === true;
  const shownPoints = settings.points.length ? settings.points : defaultPoints;
  const shownTypes = isOn ? groupTypes.filter((type) => settings.types.includes(type)) : groupTypes;

  return (
    <div className="alert-settings">
      <section className={`alert-hero${isOn ? " alert-hero--on" : ""}`} aria-labelledby="alert-hero-title">
        <h2 id="alert-hero-title">
          <span className="alert-hero__mark" aria-hidden="true">{isOn ? "✓" : "🔔"}</span>
          {isOn ? "Мэдэгдэл асаалттай" : "Аюул ойртвол утас тань дуугарна"}
        </h2>

        <ul className="alert-chips" aria-label="Юуны тухай">
          {shownTypes.map((type) => <li key={type}>{ALERT_DEFINITIONS[type].labelMn}</li>)}
        </ul>

        {shownPoints.length ? (
          <div className="alert-place">
            <span aria-hidden="true">📍</span>
            <div>
              <strong>{shownPoints.map(placeName).join(", ")}</strong>
              <CurrentAlerts point={shownPoints[0]} />
            </div>
          </div>
        ) : (
          <LocationPicker label="Аль газрын аюулыг мэдэх вэ?" value={null} onChange={addPoint} rememberAsMine />
        )}

        {blocked ? <FixSteps support={blocked} onRecheck={() => setSupport(pushSupport())} /> : null}
        {serverReady === false ? <p className="alert-warning">Мэдэгдэл илгээх сервер одоогоор ажиллахгүй байна. Апп нээх үед аюул апп дотор харагдана.</p> : null}

        {isOn ? (
          <div className="alert-actions">
            <button type="button" className="alert-button" onClick={() => void test()} disabled={busy}>Туршиж үзэх</button>
            <button type="button" className="alert-button" onClick={() => void turnOff()} disabled={busy}>Унтраах</button>
          </div>
        ) : blocked ? null : (
          <>
            <button type="button" className="alert-big-button" onClick={turnOn} disabled={busy || !canPush}>
              {busy ? "Түр хүлээнэ үү…" : "Мэдэгдэл асаах"}
            </button>
            <p className="alert-muted">Утас «Зөвшөөрөх үү?» гэж асуувал <strong>«Зөвшөөрөх» (Allow)</strong> дарна уу.</p>
            <p className="alert-muted">Дарснаар таны газрыг ойролцоогоор (~5 км) хадгална. Өөр мэдээлэл авахгүй.</p>
          </>
        )}
        <p className="alert-status" role="status" aria-live="polite">{status}</p>
      </section>

      <details className="alert-more alert-how">
        <summary>Газар, төрөл өөрчлөх</summary>
        <h3 className="alert-sub">Газар (3 хүртэл)</h3>
        {settings.points.length === 0 ? <p className="alert-muted">Газар сонгоогүй байна.</p> : (
          <ul className="alert-places">
            {settings.points.map((point, index) => (
              <li key={`${point.latitude},${point.longitude}`}>
                <strong>{placeName(point)}</strong>
                <button type="button" onClick={() => removePoint(index)}>Хасах</button>
              </li>
            ))}
          </ul>
        )}
        {settings.points.length < 3 ? (
          adding ? (
            <LocationPicker label="Шинэ газар" value={null} onChange={addPoint} />
          ) : <button type="button" className="alert-button" onClick={() => setAdding(true)}>+ Газар нэмэх</button>
        ) : null}
        <fieldset className="alert-group">
          <legend>Юуны тухай</legend>
          {groupTypes.map((type) => (
            <label key={type}>
              <input type="checkbox" checked={settings.types.includes(type)} onChange={() => toggleType(type)} />
              <span>{ALERT_DEFINITIONS[type].labelMn}</span>
            </label>
          ))}
        </fieldset>
      </details>

      <details className="alert-more alert-how">
        <summary>Яаж ажилладаг вэ?</summary>
        <p className="alert-muted">
          Урьдчилсан мэдээг (Open-Meteo) 15 минут тутам шалгаж, аюул таарвал мэдэгдэнэ. Энэ нь тооцоо, албан ёсны сэрэмжлүүлэг биш:
          түүнийг <a href="https://tsag-agaar.gov.mn" target="_blank" rel="noreferrer">Цаг уурын газар</a> гаргадаг.
        </p>
        <p className="alert-muted">Нэг аюулын тухай өдөрт нэг удаа, нийт өдөрт 4-өөс ихгүй ирнэ. Ойр хавьд алга болсон малын мэдэгдэл тусдаа, өдөрт 3 хүртэл. Заримдаа хоцорч болно.</p>
        <p className="alert-muted">
          Газрыг ~5 км нарийвчлалтай, нэр болон сонгосон төрлийн хамт Tsag-uur-ын серверт (Cloudflare) хадгална. 90 хоног апп нээгээгүй бол
          автоматаар устна; «Унтраах» дарвал шууд устна.
        </p>
      </details>
    </div>
  );
}
