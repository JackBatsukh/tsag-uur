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
  useAlertSettings,
} from "./alert-client";
import type { AlertPlace, AlertSettings as Settings, PushSupport } from "./alert-client";
import { defaultAlertPoints } from "./default-points";
import { ALERT_DEFINITIONS, ALERT_GROUP_LABELS_MN, alertTypesFor } from "./alert-rules";
import type { AlertGroup, AlertType, WeatherAlert } from "./alert-rules";

const GROUPS: readonly AlertGroup[] = ["road", "herder", "farmer"];

const SUPPORT_MESSAGES_MN: Readonly<Record<Exclude<PushSupport, "supported">, string>> = {
  insecure: "Мэдэгдэл зөвхөн https хаягаар нээсэн үед ажиллана.",
  unsupported: "Энэ хөтөч утсан мэдэгдэл дэмжихгүй байна. Апп нээх үед анхааруулга харагдана.",
  "ios-install": "iPhone дээр: Safari-ийн «Хуваалцах» товч → «Нүүр дэлгэцэд нэмэх». Дараа нь нүүр дэлгэцээс Tsag-uur-ыг нээгээд энд дахин орно уу (iOS 16.4+).",
  denied: "Мэдэгдлийг хориглосон байна. Хөтчийн тохиргоо → Сайтын тохиргоо → Мэдэгдэл хэсгээс энэ сайтыг зөвшөөрнө үү.",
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
  if (current.alerts.length === 0) return <p className="alert-muted">Ойрын 24 цагт анхааруулах зүйлгүй.</p>;
  return (
    <ul className="alert-current">
      {current.alerts.map((alert) => (
        <li key={alert.type}><strong>{alert.titleMn}</strong> {alert.detailMn}</li>
      ))}
    </ul>
  );
}

function TypeGroup({ group, settings, toggleType }: {
  readonly group: AlertGroup;
  readonly settings: Settings;
  readonly toggleType: (type: AlertType) => void;
}) {
  return (
    <fieldset className="alert-group">
      <legend>{ALERT_GROUP_LABELS_MN[group]}</legend>
      {alertTypesFor(group).map((type) => (
        <label key={type}>
          <input type="checkbox" checked={settings.types.includes(type)} onChange={() => toggleType(type)} />
          <span>{ALERT_DEFINITIONS[type].labelMn}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Where and what to be warned about, and the switch for phone notifications.
 * Without push the same rules still show as a banner inside the app.
 */
export function AlertSettings({ group }: { readonly group: AlertGroup }) {
  const stored = useAlertSettings();
  const saved = useSavedLocation();
  const farmerRaw = useFarmerRaw(group === "farmer");
  const defaults: Settings = {
    points: defaultAlertPoints(group, saved, farmerRaw),
    types: alertTypesFor(group),
    push: false,
  };
  const settings = stored ?? defaults;
  const [adding, setAdding] = useState(false);
  const [consent, setConsent] = useState(false);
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

  const update = (next: Settings) => {
    saveAlertSettings(next);
    if (next.push) setStatus("Өөрчлөлтийг хадгалахын тулд «Шинэчлэх» товчийг дарна уу.");
  };
  const toggleType = (type: AlertType) => update({
    ...settings,
    types: settings.types.includes(type) ? settings.types.filter((item) => item !== type) : [...settings.types, type],
  });
  const addPoint = (value: PickedLocation | null) => {
    if (!value) return;
    update({ ...settings, points: [...settings.points, { latitude: value.latitude, longitude: value.longitude, label: value.label }].slice(0, 3) });
    setAdding(false);
  };
  const removePoint = (index: number) => update({ ...settings, points: settings.points.filter((_, at) => at !== index) });

  const turnOn = async () => {
    if (!consent && !settings.push) { setStatus("Эхлээд доорх зөвшөөрлийг тэмдэглэнэ үү."); return; }
    if (settings.points.length === 0) { setStatus("Дор хаяж нэг байршил нэмнэ үү."); return; }
    if (settings.types.length === 0) { setStatus("Дор хаяж нэг анхааруулга сонгоно уу."); return; }
    setBusy(true);
    setStatus("Бүртгэж байна…");
    try {
      await enablePush(settings);
      setStatus("Мэдэгдэл асаалаа. Сонгосон зүйл таарвал энэ утсанд ирнэ.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Бүртгэж чадсангүй.");
      setSupport(pushSupport());
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    setBusy(true);
    try {
      await disablePush(settings);
      setStatus("Мэдэгдлийг зогсоож, серверт хадгалсан мэдээллийг устгалаа.");
    } finally {
      setBusy(false);
    }
  };

  const canPush = support === "supported" && serverReady === true;
  const others = GROUPS.filter((item) => item !== group);
  const otherChosen = others.flatMap((item) => alertTypesFor(item)).filter((type) => settings.types.includes(type)).length;

  return (
    <div className="alert-settings">
      {settings.push ? <p className="alert-on" role="status"><span aria-hidden="true">✓</span> Мэдэгдэл асаалттай</p> : null}

      <section className="alert-card" aria-labelledby="alert-places">
        <h2 id="alert-places">Байршил (3 хүртэл)</h2>
        {settings.points.length === 0 ? <p className="alert-muted">Байршил нэмээгүй байна.</p> : (
          <ul className="alert-places">
            {settings.points.map((point, index) => (
              <li key={`${point.latitude},${point.longitude}`}>
                <div>
                  <strong>{point.label || `${point.latitude.toFixed(2)}, ${point.longitude.toFixed(2)}`}</strong>
                  <CurrentAlerts point={point} />
                </div>
                <button type="button" onClick={() => removePoint(index)}>Хасах</button>
              </li>
            ))}
          </ul>
        )}
        {settings.points.length < 3 ? (
          adding ? (
            <LocationPicker label="Шинэ байршил" value={null} onChange={addPoint} />
          ) : <button type="button" className="alert-button" onClick={() => setAdding(true)}>+ Байршил нэмэх</button>
        ) : null}
      </section>

      <section className="alert-card" aria-labelledby="alert-types">
        <h2 id="alert-types">Юуны тухай анхааруулах вэ</h2>
        <TypeGroup group={group} settings={settings} toggleType={toggleType} />
        {/* Other people's alerts stay one tap away: a herder rarely needs road ice. */}
        <details className="alert-more">
          <summary>Бусад{otherChosen ? ` (${otherChosen} сонгосон)` : ""}: {others.map((item) => ALERT_GROUP_LABELS_MN[item].toLowerCase()).join(", ")}</summary>
          {others.map((item) => <TypeGroup key={item} group={item} settings={settings} toggleType={toggleType} />)}
        </details>
      </section>

      <section className="alert-card" aria-labelledby="alert-push">
        <h2 id="alert-push">Утсанд мэдэгдэл авах</h2>
        {support && support !== "supported" ? <p className="alert-warning">{SUPPORT_MESSAGES_MN[support]}</p> : null}
        {serverReady === false ? <p className="alert-warning">Мэдэгдэл илгээх сервер одоогоор тохируулагдаагүй. Апп нээх үед анхааруулга апп дотор харагдана.</p> : null}
        {settings.push ? (
          <div className="alert-actions">
            <button type="button" className="alert-button alert-button--primary" onClick={() => void turnOn()} disabled={busy || !canPush}>Шинэчлэх</button>
            <button type="button" className="alert-button" onClick={() => void turnOff()} disabled={busy}>Мэдэгдлийг зогсоох</button>
          </div>
        ) : (
          <>
            <label className="alert-consent">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>Байршлыг (~5 км) серверт хадгалахыг зөвшөөрч байна</span>
            </label>
            <details className="alert-more">
              <summary>Юу хадгалах вэ?</summary>
              <p className="alert-muted">
                Сонгосон байршлыг ~5 км нарийвчлалтай, газрын нэр болон анхааруулгын төрлийн хамт Tsag-uur-ын серверт (Cloudflare) хадгална.
                Өөр хувийн мэдээлэл хадгалахгүй. 90 хоног апп нээгээгүй бол автоматаар устна; «Зогсоох» дарвал шууд устна.
              </p>
            </details>
            <button type="button" className="alert-button alert-button--primary" onClick={() => void turnOn()} disabled={busy || !canPush}>
              {busy ? "Бүртгэж байна…" : "Мэдэгдэл асаах"}
            </button>
          </>
        )}
        <p className="alert-status" role="status" aria-live="polite">{status}</p>
      </section>

      <details className="alert-more alert-how">
        <summary>Яаж ажилладаг вэ?</summary>
        <p className="alert-muted">
          Open-Meteo-ийн урьдчилсан мэдээг Tsag-uur-ын дүрмээр 15 минут тутам шалгаж, аюул таарвал мэдэгдэнэ. Энэ нь тооцоо, албан ёсны сэрэмжлүүлэг биш:
          түүнийг <a href="https://tsag-agaar.gov.mn" target="_blank" rel="noreferrer">Цаг уурын газар</a> гаргадаг.
        </p>
        <p className="alert-muted">Нэг анхааруулга өдөрт нэг удаа, нийт өдөрт 4-өөс ихгүй ирнэ. Ойр хавьд алга болсон малын мэдэгдэл үүнээс тусдаа, өдөрт 3 хүртэл. Заримдаа хоцорч болно.</p>
      </details>
    </div>
  );
}
