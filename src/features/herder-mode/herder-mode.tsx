"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { AppBar } from "@/components/app-bar";
import { SpriteIcon } from "@/components/sprite-icon";
import { LazyAlertBanner } from "@/features/alerts/lazy-alert-banner";
import { useSavedLocation } from "@/features/location/saved-location";

import { HerderHome } from "./herder-home";
import type { HerderView } from "./types";

const SosView = dynamic(() => import("./herder-sos-view").then((module) => module.SosView), { ssr: false });
const SearchViews = dynamic(() => import("./herder-search-views").then((module) => module.SearchViews), { ssr: false });
const ConditionsViews = dynamic(() => import("./herder-conditions-views").then((module) => module.ConditionsViews), { ssr: false });
const CommunityViews = dynamic(() => import("./herder-community-views").then((module) => module.CommunityViews), { ssr: false });

export const HERDER_STORAGE_PREFIX = "tsag-uur-herder-v2";
export const CONTACTS_KEY = `${HERDER_STORAGE_PREFIX}-trusted-contacts`;

export function HerderMode() {
  const [view, setView] = useState<HerderView>("home");
  const [online, setOnline] = useState(true);
  const [contacts, setContacts] = useState("");
  const savedLocation = useSavedLocation();

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      setOnline(navigator.onLine);
      setContacts(window.localStorage.getItem(CONTACTS_KEY) ?? "");
      // Deep link from the main map, e.g. /herder#livestock.
      if (window.location.hash === "#livestock") setView("livestock");
    }, 0);
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => { window.clearTimeout(restoreTimer); window.removeEventListener("online", updateOnline); window.removeEventListener("offline", updateOnline); };
  }, []);

  const openView = (next: HerderView) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const back = () => openView("home");

  return <div className="herder-app" data-mode="herder">
    <a className="skip-link" href="#herder-main">Үндсэн хэсэг рүү очих</a>
    <AppBar mode="herder" onBrandClick={() => openView("home")}>
      {online ? null : <div className="network-pill is-offline" role="status"><span />Офлайн — дуудлага, ноорог ажиллана</div>}
    </AppBar>
    <main id="herder-main" className="herder-main">
      {view === "home" ? <HerderHome openView={openView} /> : null}
      {view === "sos" ? <SosView contacts={contacts} onBack={back} /> : null}
      {view === "livestock" || view === "person" ? <SearchViews view={view} contacts={contacts} onBack={back} /> : null}
      {view === "fire" || view === "weather" || view === "road" ? <ConditionsViews view={view} onBack={back} /> : null}
      {view === "report" || view === "notifications" || view === "profile" ? <CommunityViews view={view} contacts={contacts} setContacts={setContacts} onBack={back} /> : null}
    </main>
    {savedLocation && view !== "notifications" ? <LazyAlertBanner group="herder" point={savedLocation} placeLabel={savedLocation.label} /> : null}
    <nav className="herder-bottom-nav" aria-label="Үндсэн цэс"><button className={view === "home" ? "active" : ""} type="button" onClick={() => openView("home")}><SpriteIcon name="home" /><span>Нүүр</span></button><button className={view === "sos" ? "active sos" : "sos"} type="button" onClick={() => openView("sos")}><SpriteIcon name="sos" /><span>SOS</span></button><button className={view === "notifications" ? "active" : ""} type="button" onClick={() => openView("notifications")}><SpriteIcon name="bell" /><span>Мэдэгдэл</span></button><button className={view === "profile" ? "active" : ""} type="button" onClick={() => openView("profile")}><SpriteIcon name="person" /><span>Миний хэсэг</span></button></nav>
  </div>;
}
