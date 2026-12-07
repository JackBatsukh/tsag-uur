"use client";

import { useEffect, useMemo, useState } from "react";

import { LocationPicker, useMyLocation } from "@/features/location/location-picker";
import { bearingDegrees, compassLabelMn, describePosition, distanceKm, loadPlaces } from "@/features/location/places";
import type { Place } from "@/features/location/places";
import { formatMnDateTimeMedium, formatMnDateTimeShort } from "@/lib/format-mn";

import { confidenceLabelMn, formatAgeMn } from "./firms";
import type { FireHotspot, FireHotspotPayload } from "./firms";

const RADIUS_OPTIONS = [50, 100, 200, 500] as const;
const AGE_OPTIONS = [6, 24, 48] as const;
const PAGE = 30;

const SATELLITE_NAMES: Readonly<Record<string, string>> = {
  N: "Suomi NPP",
  N20: "NOAA-20",
  N21: "NOAA-21",
  "1": "NOAA-20",
};

type Load =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | { readonly status: "ready"; readonly payload: FireHotspotPayload; readonly checkedAt: number };

/**
 * NASA FIRMS detections around the user: distance and direction from their
 * location, nearest soum, age of each detection. Text only, so it stays
 * light on weak phones and works in Lite Mode.
 */
export function FireHotspotsPanel() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [places, setPlaces] = useState<readonly Place[] | null>(null);
  const [myLocation, setMyLocation] = useMyLocation();
  const [radius, setRadius] = useState<number | "all">(100);
  const [maxAgeHours, setMaxAgeHours] = useState<number>(48);
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    let active = true;
    fetch("/api/fire-hotspots")
      .then(async (response) => {
        const body = await response.json() as FireHotspotPayload;
        if (!active) return;
        if (!response.ok) setLoad({ status: "error", message: body.messageMn });
        else setLoad({ status: "ready", payload: body, checkedAt: Date.now() });
      })
      .catch(() => {
        if (active) setLoad({ status: "error", message: "Мэдээлэл татаж чадсангүй. Сүлжээгээ шалгана уу." });
      });
    void loadPlaces().then((list) => { if (active) setPlaces(list); }).catch(() => undefined);
    return () => { active = false; };
  }, [reload]);

  const rows = useMemo(() => {
    if (load.status !== "ready") return [];
    const limitMs = maxAgeHours * 3_600_000;
    return load.payload.hotspots
      .filter((hotspot) => load.checkedAt - Date.parse(hotspot.detectedAt) <= limitMs)
      .map((hotspot) => ({
        hotspot,
        km: myLocation ? distanceKm(myLocation, hotspot) : null,
      }))
      .filter((row) => radius === "all" || row.km === null || row.km <= radius)
      .sort((left, right) => (left.km !== null && right.km !== null
        ? left.km - right.km
        : Date.parse(right.hotspot.detectedAt) - Date.parse(left.hotspot.detectedAt)));
  }, [load, maxAgeHours, myLocation, radius]);

  const describe = (hotspot: FireHotspot) => (places ? describePosition(places, hotspot) : null)
    ?? `${hotspot.latitude.toFixed(3)}, ${hotspot.longitude.toFixed(3)}`;
  const nearest = rows[0];

  return (
    <div className="fire-panel">
      {load.status === "ready" && !load.payload.configured ? null : <>
      <LocationPicker
        label="Зайг хэмжих газар"
        value={myLocation}
        onChange={setMyLocation}
        hint="Байршилгүй бол бүх цэгийг шинэ нь эхэндээ харуулна."
      />
      <div className="fire-filters">
        <label>
          <span>Зай</span>
          <select value={String(radius)} onChange={(event) => { setRadius(event.target.value === "all" ? "all" : Number(event.target.value)); setShown(PAGE); }} disabled={!myLocation}>
            {RADIUS_OPTIONS.map((value) => <option key={value} value={value}>{value} км дотор</option>)}
            <option value="all">Бүх Монгол</option>
          </select>
        </label>
        <label>
          <span>Хугацаа</span>
          <select value={maxAgeHours} onChange={(event) => { setMaxAgeHours(Number(event.target.value)); setShown(PAGE); }}>
            {AGE_OPTIONS.map((value) => <option key={value} value={value}>Сүүлийн {value} цаг</option>)}
          </select>
        </label>
      </div>
      </>}

      {load.status === "loading" ? <p className="loading-row" role="status">Мэдээлэл шалгаж байна…</p> : null}
      {load.status === "error" ? (
        <div className="form-errors" role="alert">
          <p>{load.message}</p>
          <button type="button" className="secondary-button" onClick={() => { setLoad({ status: "loading" }); setReload((value) => value + 1); }}>Дахин оролдох</button>
        </div>
      ) : null}

      {load.status === "ready" ? (
        <>
          {load.payload.configured ? (
            <p className="fire-summary" role="status">
              {rows.length === 0
                ? myLocation && radius !== "all" ? `Таны ${radius} км дотор сүүлийн ${maxAgeHours} цагт дулааны цэг илрээгүй.` : `Сүүлийн ${maxAgeHours} цагт дулааны цэг илрээгүй.`
                : <>
                    <strong>{rows.length}</strong> дулааны цэг
                    {nearest?.km !== null && nearest?.km !== undefined && myLocation
                      ? <> · хамгийн ойр нь <strong>{Math.round(nearest.km)} км {compassLabelMn(bearingDegrees(myLocation, nearest.hotspot))}</strong></>
                      : null}
                  </>}
            </p>
          ) : null}
          <p className="source-message">{load.payload.messageMn}</p>
          <p className="timestamp">
            {load.payload.stale ? "Хуучирсан мэдээ · " : ""}Шалгасан: {formatMnDateTimeMedium(load.payload.fetchedAt)}
          </p>
          {rows.length ? (
            <ul className="hotspot-list">
              {rows.slice(0, shown).map(({ hotspot, km }) => (
                <li key={hotspot.id}>
                  <span className="hotspot-dot" aria-hidden="true" />
                  <div>
                    <strong>{describe(hotspot)}</strong>
                    {km !== null && myLocation ? <span className="hotspot-distance">Танаас {km < 10 ? km.toFixed(1) : Math.round(km)} км {compassLabelMn(bearingDegrees(myLocation, hotspot))}</span> : null}
                    <small>
                      {formatAgeMn(hotspot.detectedAt, load.checkedAt)} ({formatMnDateTimeShort(hotspot.detectedAt)})
                      {" · "}Итгэл: {confidenceLabelMn(hotspot.confidence)}
                      {hotspot.frpMw !== null ? ` · ${hotspot.frpMw.toFixed(1)} МВт` : ""}
                      {hotspot.dayNight ? ` · ${hotspot.dayNight === "D" ? "өдөр" : "шөнө"}` : ""}
                      {" · "}{SATELLITE_NAMES[hotspot.satellite] ?? hotspot.satellite}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {rows.length > shown ? (
            <button type="button" className="secondary-button fire-more" onClick={() => setShown((value) => value + PAGE)}>
              Дахин {Math.min(PAGE, rows.length - shown)} цэг харуулах
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
