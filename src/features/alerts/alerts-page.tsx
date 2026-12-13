"use client";

import { useSyncExternalStore } from "react";

import { AppBar } from "@/components/app-bar";

import { AlertSettings } from "./alert-settings";
import type { AlertGroup } from "./alert-rules";

const subscribeHash = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};

/** /alerts#road, #herder or #farmer picks the default alert types. */
function readGroup(): AlertGroup {
  const hash = window.location.hash.slice(1);
  return hash === "herder" || hash === "farmer" ? hash : "road";
}

export function AlertsPage() {
  const group = useSyncExternalStore(subscribeHash, readGroup, () => "road" as const);
  return (
    <div className="alerts-page ds">
      <AppBar />
      <main className="alerts-page__main">
        <h1>Цаг агаарын анхааруулга</h1>
        <p className="alert-muted">Зам, мал, тариалангийн хувьд аюултай цаг агаар ойрын 24 цагт таарвал мэдэгдэнэ.</p>
        <AlertSettings key={group} group={group} />
      </main>
    </div>
  );
}
