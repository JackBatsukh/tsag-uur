"use client";

import { useMemo, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { LocationPicker } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";

import { ScreenHeading, Notice } from "./herder-ui";
import { buildEmergencyMessage, manualSmsHref } from "./safety";
import type { EmergencyDraft } from "./types";

const EMPTY: EmergencyDraft = { category: "stranded", description: "", contactName: "", latitude: "", longitude: "" };
const NUMBERS = [{ number: "101", label: "Гал түймэр" }, { number: "102", label: "Цагдаа" }, { number: "103", label: "Түргэн" }, { number: "105", label: "Онцгой байдал" }] as const;

export function SosView({ contacts, onBack }: { readonly contacts: string; readonly onBack: () => void }) {
  const [draft, setDraft] = useState<EmergencyDraft>(EMPTY);
  const [preview, setPreview] = useState(false);
  const [status, setStatus] = useState("");
  const [location, setLocation] = useState<PickedLocation | null>(null);
  const message = useMemo(() => buildEmergencyMessage(draft), [draft]);

  // The SOS message keeps full precision; nothing here is stored.
  const changeLocation = (next: PickedLocation | null) => {
    setLocation(next);
    setDraft((value) => ({
      ...value,
      latitude: next ? next.latitude.toFixed(5) : "",
      longitude: next ? next.longitude.toFixed(5) : "",
      // A label that is just the coordinates again adds nothing to the message.
      placeLabel: next && !/^-?\d/.test(next.label) ? next.label : "",
    }));
    setPreview(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(message); setStatus("Мессеж хуулсан. Хаашаа илгээхээ та өөрөө сонгоно."); }
    catch { setStatus("Автоматаар хуулж чадсангүй. Текстийг гараар хуулна уу."); }
  };
  const share = async () => {
    if (!navigator.share) { setStatus("Хуваалцах цонх дэмжигдээгүй. «Мессеж бичих» эсвэл «Хуулах»-ыг ашиглана уу."); return; }
    try { await navigator.share({ title: "Яаралтай тусламж", text: message }); setStatus("Хуваалцах цонх хаагдсан. Хүргэлтийг Tsag-uur батлах боломжгүй."); }
    catch { setStatus("Хуваалцах үйлдэл цуцлагдсан эсвэл дуусаагүй."); }
  };

  return <>
    <ScreenHeading title="Яаралтай тусламж" description="Дуудлага хийх эсвэл итгэлтэй хүндээ мессеж бэлтгэх" onBack={onBack} />
    <section className="emergency-numbers" aria-label="Албан ёсны яаралтай тусламжийн дугаар">{NUMBERS.map((item) => <a href={`tel:${item.number}`} key={item.number}><strong>{item.number}</strong><span>{item.label}</span><small>Залгах</small></a>)}</section>
    <Notice tone="danger" icon="sos"><strong>Автоматаар дуудлага хийхгүй.</strong> Дугаар дээр дарахад утасны цонх нээгдэнэ; эцсийн залгах үйлдлийг та хийнэ.</Notice>
    <section className="form-card"><div className="section-title"><span>1</span><div><h2>Тусламжийн мэдээлэл</h2><p>Хамгийн чухал зүйлээ товч бичнэ үү.</p></div></div><div className="form-grid">
      <label><span>Тусламжийн төрөл</span><select value={draft.category} onChange={(event) => { setDraft({ ...draft, category: event.target.value as EmergencyDraft["category"] }); setPreview(false); }}><option value="stranded">Хүн төөрсөн / саатсан</option><option value="medical">Эмнэлгийн тусламж</option><option value="vehicle">Машин эвдэрсэн</option><option value="livestock">Малтай холбоотой</option><option value="snowstorm">Цасан шуурга / зуд</option><option value="other">Бусад</option></select></label>
      <label><span>Таны нэр эсвэл таних нэр</span><input value={draft.contactName} onChange={(event) => { setDraft({ ...draft, contactName: event.target.value }); setPreview(false); }} placeholder="Бат — Хар-Ус баг" /></label>
      <label className="wide"><span>Юу болсон бэ?</span><textarea value={draft.description} onChange={(event) => { setDraft({ ...draft, description: event.target.value }); setPreview(false); }} placeholder="Нөхцөл, хэдэн хүн, ямар тусламж хэрэгтэйг бичнэ үү." /></label>
      <div className="wide"><LocationPicker label="Таны байршил" value={location} onChange={changeLocation} hint="Байршилгүй ч мессеж бэлдэж болно. Ойрын уул, ус, багийн нэрээ тайлбарт бичээрэй." /></div>
    </div><div className="contact-note"><SpriteIcon name="person" /><span>Итгэлтэй хүмүүс: {contacts.trim() || "«Миний мэдээлэл»-д дугаар оруулаагүй"}</span></div><button className="primary-button" type="button" onClick={() => setPreview(true)}>2. Мессежээ урьдчилан харах</button></section>
    {preview ? <section className="preview-card" aria-live="polite"><div className="section-title"><span>2</span><div><h2>Та өөрөө баталж хуваалцана</h2><p>Tsag-uur хүргэлтийг баталгаажуулахгүй.</p></div></div><pre>{message}</pre><div className="share-actions"><button type="button" onClick={copy}><SpriteIcon name="copy" />Хуулах</button><button type="button" onClick={share}><SpriteIcon name="share" />Хуваалцах</button><a href={manualSmsHref(message)} onClick={() => setStatus("Мессеж бичих цонх нээгдлээ. Илгээх товчийг та өөрөө дарна.")}><SpriteIcon name="message" />Мессеж бичих</a></div></section> : null}
    {status ? <p className="action-status" role="status">{status}</p> : null}
    <details className="offline-help"><summary>Сүлжээгүй үед хийх зүйл</summary><ol><li>105 эсвэл нөхцөлдөө тохирох дугаар руу залгах.</li><li>Координат, ойрын уул ус, багийн нэрээ хэлэх.</li><li>Дулаан, хоргодох байр, ус, цэнэгээ хамгаалах.</li><li>Мессеж хүрсэн эсэхийг утасныхаа мессеж хэсгээс шалгах.</li></ol></details>
  </>;
}
