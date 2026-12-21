"use client";

import { useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { clearSavedLocation, useSavedLocation } from "@/features/location/saved-location";

import { AlertSettings } from "@/features/alerts/alert-settings";

import { ScreenHeading } from "./herder-ui";
import type { HerderView } from "./types";

const HERDER_STORAGE_PREFIX = "tsag-uur-herder-v2";
const CONTACTS_KEY = `${HERDER_STORAGE_PREFIX}-trusted-contacts`;

function NotificationsView({ onBack }: { readonly onBack: () => void }) {
  return <><ScreenHeading title="Мэдэгдэл" description="Аюул ойртоход утсанд сануулна" onBack={onBack} /><AlertSettings group="herder" /></>;
}

function ProfileView({ contacts, setContacts, onBack }: { readonly contacts: string; readonly setContacts: (value: string) => void; readonly onBack: () => void }) {
  const [status, setStatus] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const savedLocation = useSavedLocation();
  const saveContacts = () => { try { window.localStorage.setItem(CONTACTS_KEY, contacts); setStatus("Итгэлтэй хүмүүс зөвхөн энэ төхөөрөмжид хадгалагдлаа."); } catch { setStatus("Итгэлтэй хүмүүсийг энэ төхөөрөмжид хадгалж чадсангүй."); } };
  const clearLocal = () => {
    if (!confirmClear) { setConfirmClear(true); setStatus("Устгалтыг батлахын тулд улаан товчийг дахин дарна уу."); return; }
    try {
      Object.keys(window.localStorage).filter((key) => key.startsWith(HERDER_STORAGE_PREFIX)).forEach((key) => window.localStorage.removeItem(key));
      clearSavedLocation();
      setContacts(""); setStatus("Herder Mode-ийн локал мэдээллийг энэ төхөөрөмжөөс устгалаа."); setConfirmClear(false);
    } catch { setStatus("Локал мэдээллийг бүрэн устгаж чадсангүй. Хөтчийн тохиргооноос энэ сайтын өгөгдлийг устгана уу."); }
  };
  return <>
    <ScreenHeading title="Миний мэдээлэл" description="Итгэлтэй хүмүүс, байршил" onBack={onBack} />
    <section className="form-card"><div className="section-title"><span><SpriteIcon name="person" /></span><div><h2>Итгэлтэй хүмүүс</h2><p>Дугаар эсвэл нэрийг таслалаар тусгаарлана. Автоматаар мессеж илгээхгүй.</p></div></div><label><span>Холбоо барих хүмүүс</span><textarea value={contacts} onChange={(event) => { setContacts(event.target.value); setStatus(""); }} placeholder="9911xxxx — гэр бүл, 8811xxxx — багийн хүн" /></label><button className="primary-button" type="button" onClick={saveContacts}>Энэ төхөөрөмжид хадгалах</button></section>
    <section className="form-card"><div className="section-title"><span><SpriteIcon name="location" /></span><div><h2>Хадгалсан байршил</h2><p>Зөвхөн энэ утсанд, ойролцоогоор (~100 м) хадгална. Сервер рүү илгээхгүй.</p></div></div>{savedLocation ? <div className="button-row"><p className="saved-location">{savedLocation.label || `${savedLocation.latitude}, ${savedLocation.longitude}`}</p><button className="secondary-button" type="button" onClick={() => { clearSavedLocation(); setStatus("Хадгалсан байршлыг устгалаа."); }}>Арилгах</button></div> : <p className="saved-location">Байршил хадгалаагүй.</p>}</section>
    <section className="danger-zone"><h2>Локал өгөгдөл</h2><p>Тэмдэглэл, итгэлтэй хүмүүс, хадгалсан байршлыг устгана. Буцаах боломжгүй.</p><div className="button-row"><button type="button" onClick={clearLocal}>{confirmClear ? "Тийм, бүрмөсөн устгах" : "Миний локал өгөгдлийг устгах"}</button>{confirmClear ? <button type="button" onClick={() => { setConfirmClear(false); setStatus("Устгалтыг цуцаллаа."); }}>Цуцлах</button> : null}</div></section>{status ? <p className="action-status" role="status">{status}</p> : null}
  </>;
}

export function CommunityViews({ view, contacts, setContacts, onBack }: { readonly view: HerderView; readonly contacts: string; readonly setContacts: (value: string) => void; readonly onBack: () => void }) {
  if (view === "notifications") return <NotificationsView onBack={onBack} />;
  if (view === "profile") return <ProfileView contacts={contacts} setContacts={setContacts} onBack={onBack} />;
  return null;
}
