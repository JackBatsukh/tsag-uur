import { useRef, useState } from "react";
import Link from "next/link";

import { BrandMark } from "@/components/icons";
import { SpriteIcon } from "@/components/sprite-icon";
import { deviceErrorMessage, locateDevice, PlaceSearchBox } from "@/features/location/location-picker";
import type { PickedLocation } from "@/features/location/location-picker";
import { placeTitle } from "@/features/location/places";
import { formatMnTime } from "@/lib/format-mn";

import type { WeatherDataStatus } from "./explorer-config";
import { SearchIcon } from "./explorer-icons";

interface ExplorerHeaderProps {
  readonly onSelectLocation: (location: PickedLocation) => void;
  readonly dataStatus: WeatherDataStatus;
  /** ISO time the shown grid was fetched; null while nothing is loaded. */
  readonly generatedAt: string | null;
}

function statusText(status: WeatherDataStatus, generatedAt: string | null) {
  const time = generatedAt ? formatMnTime(generatedAt, "Asia/Ulaanbaatar") : "";
  switch (status) {
    case "live":
      return { long: "NOAA GFS · Open-Meteo", short: "GFS", title: `Шинэчилсэн ${time}` };
    case "stale":
      return { long: `Хуучирсан · ${time}`, short: time, title: `Шинэ мэдээ татагдсангүй. ${time}-д татсан мэдээг харуулж байна.` };
    case "loading":
      return { long: "Ачаалж байна", short: "…", title: "Цаг агаарын мэдээ ачаалж байна" };
    case "error":
      return { long: "Мэдээ алга", short: "—", title: "Цаг агаарын мэдээ татагдсангүй" };
  }
}

export function ExplorerHeader({
  onSelectLocation,
  dataStatus,
  generatedAt,
}: ExplorerHeaderProps) {
  const status = statusText(dataStatus, generatedAt);
  const [message, setMessage] = useState("");
  const [locating, setLocating] = useState(false);
  const messageTimer = useRef(0);
  // Messages (errors included) stay visible long enough to read, then clear.
  const showMessage = (text: string) => {
    window.clearTimeout(messageTimer.current);
    setMessage(text);
    if (text) messageTimer.current = window.setTimeout(() => setMessage(""), 8_000);
  };
  const locate = async () => {
    setLocating(true);
    showMessage("Байршил тодорхойлж байна…");
    try {
      const { value, message: done } = await locateDevice();
      onSelectLocation(value);
      showMessage(done);
    } catch (error) {
      showMessage(deviceErrorMessage(error));
    } finally {
      setLocating(false);
    }
  };

  return (
    <header className="explorer-header">
      <Link className="explorer-brand" href="/" aria-label="Tsag-uur газрын зургийн нүүр">
        <span className="explorer-brand__mark">
          <BrandMark />
        </span>
        <span>
          <strong>Tsag-uur</strong>
          <small>Weather Intelligence</small>
        </span>
      </Link>

      <div className="location-search" role="search">
        <SearchIcon />
        <label className="sr-only" htmlFor="location-search-input">
          Сум, аймаг хайх
        </label>
        <PlaceSearchBox
          inputId="location-search-input"
          className="location-search__box"
          placeholder="Сум, аймаг хайх"
          onMessage={showMessage}
          onPick={(place) => {
            onSelectLocation({ latitude: place.latitude, longitude: place.longitude, label: placeTitle(place), source: "search" });
            showMessage("");
          }}
        />
        <button type="button" className="location-search__locate" onClick={() => void locate()} disabled={locating} aria-label="Миний байршил" title="Миний байршил">
          <SpriteIcon name="location" />
        </button>
        <p className="location-search__status" role="status" aria-live="polite">{message}</p>
      </div>

      <div
        className="dataset-status"
        data-live={dataStatus === "live"}
        title={status.title}
      >
        <span aria-hidden="true" />
        <span className="dataset-status__long">{status.long}</span>
        <span className="dataset-status__short">{status.short}</span>
      </div>

    </header>
  );
}
