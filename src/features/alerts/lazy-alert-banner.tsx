"use client";

import dynamic from "next/dynamic";

/** The banner code loads only on pages that know a location. */
export const LazyAlertBanner = dynamic(
  () => import("./alert-banner").then((module) => module.AlertBanner),
  { ssr: false },
);
