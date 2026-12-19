"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { labelForPoint } from "@/features/location/location-picker";
import { useSavedLocation } from "@/features/location/saved-location";
import type { MapAreaOverlay } from "@/features/map";

import { estimateLivestockArea } from "./livestock-estimate";
import { setLivestockOnMap } from "./livestock-map-flag";
import { livestockOverlay } from "./livestock-overlay";
import {
  LIVESTOCK_ASSUMPTIONS_MN,
  LivestockLegend,
  LivestockSchematic,
  estimateHeadline,
} from "./livestock-schematic";
import {
  fetchLivestockTerrain,
  fetchLivestockWeather,
  radiusKm,
  saveLivestockDraft,
  useLivestockDraft,
  useLivestockTerrain,
  useLivestockWeather,
  useNaturalZones,
  useWaterFeatures,
  weatherKey,
} from "./livestock-store";

/** Weather older than this gets a "recalculate to now" prompt. */
const REFRESH_AFTER_MS = 60 * 60 * 1_000;

function formatTime(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime())
    ? `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
    : "";
}

interface LivestockMapCardProps {
  readonly liteMode: boolean;
  /** A point the user tapped on the map, if any. */
  readonly tappedPoint: { readonly latitude: number; readonly longitude: number } | null;
  readonly onOverlayChange: (overlay: MapAreaOverlay | null) => void;
}

/**
 * The missing-livestock estimate on the main map: a short summary with the
 * legend, the zone drawn by the map (or a schematic in Lite Mode), and a
 * way to move the last-seen point to a tapped spot.
 */
export function LivestockMapCard({ liteMode, tappedPoint, onOverlayChange }: LivestockMapCardProps) {
  const draft = useLivestockDraft();
  const weather = useLivestockWeather();
  const terrain = useLivestockTerrain(draft);
  const water = useWaterFeatures(weather !== null);
  const zones = useNaturalZones(weather !== null);
  const [expanded, setExpanded] = useState(liteMode);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  // When the card opened; enough to tell whether the weather is over an hour old.
  const [openedAt] = useState(() => Date.now());
  const key = weatherKey(draft);
  const radius = radiusKm(draft);
  const previous = useMemo(() => draft.previousSightings ?? [], [draft.previousSightings]);
  const observedBearing = draft.observedDirectionDegrees ? Number(draft.observedDirectionDegrees) : null;
  // The herder's saved place is their camp, which homing species walk back to.
  const savedLocation = useSavedLocation();
  const homeLatitude = savedLocation?.latitude ?? null;
  const homeLongitude = savedLocation?.longitude ?? null;
  const estimate = useMemo(() => {
    if (!weather || weather.key !== key) return null;
    const [latitude, longitude] = weather.key.split(",").map(Number);
    return estimateLivestockArea({
      origin: { latitude: latitude ?? Number.NaN, longitude: longitude ?? Number.NaN },
      hours: weather.hours,
      speciesLabel: draft.species,
      radiusKm: radius,
      observedBearingDegrees: observedBearing,
      home: homeLatitude !== null && homeLongitude !== null ? { latitude: homeLatitude, longitude: homeLongitude } : null,
      terrain,
      water,
      zones,
      windWeek: weather.windWeek,
    });
  }, [draft.species, key, observedBearing, radius, weather, homeLatitude, homeLongitude, terrain, water, zones]);
  const overlay = useMemo(
    () => (estimate && key ? livestockOverlay(estimate, previous, key) : null),
    [estimate, key, previous],
  );

  useEffect(() => {
    onOverlayChange(overlay);
  }, [onOverlayChange, overlay]);
  useEffect(() => () => onOverlayChange(null), [onOverlayChange]);

  const close = () => {
    setLivestockOnMap(false);
    onOverlayChange(null);
  };

  const recalculate = async (next = draft) => {
    setBusy(true);
    setStatus("Тооцоолж байна…");
    try {
      const [, terrainOk] = await Promise.all([fetchLivestockWeather(next), fetchLivestockTerrain(next)]);
      setStatus(terrainOk ? "Шинэчиллээ." : "Шинэчиллээ. Газрын гадаргын мэдээ татагдсангүй тул гадаргыг тооцоогүй.");
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Цаг агаарын архив татаж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };

  const moveHere = async () => {
    if (!tappedPoint) return;
    const label = await labelForPoint(tappedPoint);
    const next = {
      ...draft,
      lastSeenLatitude: tappedPoint.latitude.toFixed(5),
      lastSeenLongitude: tappedPoint.longitude.toFixed(5),
      lastSeenPlaceLabel: label,
    };
    saveLivestockDraft(next);
    await recalculate(next);
  };

  const tappedElsewhere = tappedPoint && estimate
    && (Math.abs(tappedPoint.latitude - estimate.origin.latitude) > 1e-4
      || Math.abs(tappedPoint.longitude - estimate.origin.longitude) > 1e-4);
  const old = weather && openedAt - Date.parse(weather.fetchedAt) > REFRESH_AFTER_MS;

  return (
    <section className="livestock-map-card" aria-labelledby="livestock-map-title" data-expanded={expanded}>
      <header className="livestock-map-card__head">
        <span className="livestock-map-card__badge">Тооцоолсон таамаглал</span>
        <div className="livestock-map-card__actions">
          {estimate ? (
            <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
              {expanded ? "Хураах" : "Дэлгэрэнгүй"}
            </button>
          ) : null}
          <button type="button" onClick={close} aria-label="Мал хайх тооцоог газрын зургаас хаах">✕</button>
        </div>
      </header>
      <h2 id="livestock-map-title">
        Алга болсон {draft.species.toLowerCase()}
        {estimate ? <strong>{estimateHeadline(estimate)}</strong> : null}
      </h2>

      {!estimate ? (
        <p className="livestock-map-card__text">
          Тооцоо алга эсвэл мэдээлэл өөрчлөгдсөн. <Link href="/herder#livestock" prefetch={false}>Малчин хэсэгт тооцоолох</Link>
        </p>
      ) : null}

      {estimate && expanded ? (
        <div className="livestock-map-card__body">
          {liteMode ? <LivestockSchematic estimate={estimate} previousSightings={previous} water={water} /> : null}
          <LivestockLegend estimate={estimate} hasPrevious={previous.length > 0} />
          <p className="livestock-map-card__text">
            {estimate.hours} цагийн салхи, цасаар тооцсон{weather ? ` (${formatTime(weather.fetchedAt)}-ийн байдлаар)` : ""}.
            {estimate.limitedByRadius ? ` ${estimate.limit.radiusKm} км хязгаараар таслав.` : ""}
          </p>
          <details className="livestock-map-card__details">
            <summary>Өөрөө шалгах зүйлс</summary>
            <ul className="livestock-assumptions">{LIVESTOCK_ASSUMPTIONS_MN.map((item) => <li key={item}>{item}</li>)}</ul>
          </details>
          <div className="livestock-map-card__buttons">
            {!liteMode ? (
              tappedElsewhere ? (
                <button type="button" onClick={() => void moveHere()} disabled={busy}>Сонгосон цэгийг сүүлд харсан газар болгох</button>
              ) : <p className="livestock-map-card__hint">Сүүлд харсан газрыг засах бол газрын зураг дээр дарна уу.</p>
            ) : null}
            {old ? <button type="button" onClick={() => void recalculate()} disabled={busy}>Одоог хүртэл дахин тооцох</button> : null}
            <Link href="/herder#livestock" prefetch={false}>Засах</Link>
          </div>
          <p className="livestock-map-card__status" role="status" aria-live="polite">{status}</p>
        </div>
      ) : null}
    </section>
  );
}
