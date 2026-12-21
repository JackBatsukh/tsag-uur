"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { AppBar } from "@/components/app-bar";
import { SpriteIcon } from "@/components/sprite-icon";
import { LazyAlertBanner } from "@/features/alerts/lazy-alert-banner";
import { useSavedLocation } from "@/features/location/saved-location";

import { HerderHome } from "./herder-home";
import { EmergencyRail, HerderNav } from "./herder-nav";
import { isHerderView, PARENT } from "./herder-sections";
import type { HerderView } from "./types";

const loadSos = () => import("./herder-sos-view");
const loadSearch = () => import("./herder-search-views");
const SosView = dynamic(() => loadSos().then((module) => module.SosView), { ssr: false });
const SearchViews = dynamic(() => loadSearch().then((module) => module.SearchViews), { ssr: false });
const ConditionsViews = dynamic(() => import("./herder-conditions-views").then((module) => module.ConditionsViews), { ssr: false });
const CommunityViews = dynamic(() => import("./herder-community-views").then((module) => module.CommunityViews), { ssr: false });
const LostView = dynamic(() => import("./herder-lost-view").then((module) => module.LostView), { ssr: false });
const HerderMenu = dynamic(() => import("./herder-menu").then((module) => module.HerderMenu), { ssr: false });

export const HERDER_STORAGE_PREFIX = "tsag-uur-herder-v2";
export const CONTACTS_KEY = `${HERDER_STORAGE_PREFIX}-trusted-contacts`;

/** The screen named in the address, e.g. /herder#livestock; the feed otherwise. */
function viewFromHash(): HerderView {
  const name = window.location.hash.slice(1);
  if (name.startsWith("lost=")) return "lost";
  return isHerderView(name) ? name : "home";
}

/** The notice a notification points to: /herder#lost=<id>. */
function noticeFromHash(): string {
  return /^#lost=([0-9a-f]{32})$/.exec(window.location.hash)?.[1] ?? "";
}

export function HerderMode() {
  const [view, setView] = useState<HerderView>("home");
  // The hub this screen was opened from; "back" returns there.
  const [hub, setHub] = useState<HerderView | null>(null);
  const [noticeId, setNoticeId] = useState("");
  const [online, setOnline] = useState(true);
  const [contacts, setContacts] = useState("");
  const savedLocation = useSavedLocation();

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      setOnline(navigator.onLine);
      setContacts(window.localStorage.getItem(CONTACTS_KEY) ?? "");
      setView(viewFromHash());
      setNoticeId(noticeFromHash());
    }, 0);
    const updateOnline = () => setOnline(navigator.onLine);
    // The phone's own back button moves between screens.
    const followAddress = () => {
      setView(viewFromHash());
      setNoticeId(noticeFromHash());
    };
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    window.addEventListener("popstate", followAddress);
    return () => {
      window.clearTimeout(restoreTimer);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
      window.removeEventListener("popstate", followAddress);
    };
  }, []);

  // Help and livestock search must open without a network, and in a tab left
  // open across a deployment: fetch them once the first screen has settled.
  useEffect(() => {
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const timer = window.setTimeout(() => {
      void Promise.all([loadSos(), loadSearch()]).catch(() => undefined);
    }, 4_000);
    return () => window.clearTimeout(timer);
  }, []);

  const openView = (next: HerderView) => {
    setHub(view === "home" || view === "menu" || view === "hazards" ? view : null);
    if (next !== view) window.history.pushState(null, "", next === "home" ? window.location.pathname : `#${next}`);
    setView(next);
    window.scrollTo({ top: 0 });
  };
  const back = () => openView(hub && hub !== view ? hub : PARENT[view] ?? "home");

  return <div className="herder-app ds" data-mode="herder">
    <a className="skip-link" href="#herder-main" onClick={(event) => {
      // Keep the address for screens: move focus without changing the hash.
      event.preventDefault();
      document.getElementById("herder-main")?.focus();
    }}>Үндсэн хэсэг рүү очих</a>
    <AppBar mode="herder" onBrandClick={() => openView("home")}>
      <button type="button" className="round-button" aria-label="Мэдэгдэл" aria-current={view === "notifications" ? "page" : undefined} onClick={() => openView("notifications")}><SpriteIcon name="bell" /></button>
    </AppBar>
    {online ? null : <p className="offline-strip" role="status">Сүлжээгүй байна. Залгах, мал хайх хэсэг ажиллана.</p>}
    <div className="herder-layout">
      <HerderNav view={view} openView={openView} />
      <main id="herder-main" className="herder-main" tabIndex={-1}>
        {view === "home" ? <HerderHome openView={openView} /> : null}
        {view === "lost" ? <LostView id={noticeId} onBack={back} /> : null}
        {view === "menu" ? <HerderMenu openView={openView} /> : null}
        {view === "sos" ? <SosView contacts={contacts} onBack={back} /> : null}
        {view === "livestock" || view === "person" ? <SearchViews view={view} contacts={contacts} onBack={back} /> : null}
        {view === "hazards" || view === "fire" || view === "weather" ? <ConditionsViews view={view} onBack={back} openView={openView} /> : null}
        {view === "notifications" || view === "profile" ? <CommunityViews view={view} contacts={contacts} setContacts={setContacts} onBack={back} /> : null}
      </main>
      <EmergencyRail />
    </div>
    {savedLocation && view !== "notifications" && view !== "home" && view !== "hazards" ? <LazyAlertBanner group="herder" point={savedLocation} placeLabel={savedLocation.label} /> : null}
  </div>;
}
