import { useId, useState } from "react";
import Link from "next/link";

import { BrandMark } from "@/components/icons";
import type { WeatherCoordinates } from "@/features/weather-data";
import { formatMnTime } from "@/lib/format-mn";

import { findKnownPlace, KNOWN_PLACES } from "./explorer-config";
import type { WeatherDataStatus } from "./explorer-config";
import { SearchIcon } from "./explorer-icons";

interface ExplorerHeaderProps {
  readonly onSelectCoordinates: (coordinates: WeatherCoordinates) => void;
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
  onSelectCoordinates,
  dataStatus,
  generatedAt,
}: ExplorerHeaderProps) {
  const status = statusText(dataStatus, generatedAt);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");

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

      <form
        className="location-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const location = findKnownPlace(query);
          if (!location) {
            setMessage("Жагсаалтад байгаа хотын нэрээс сонгоно уу.");
            return;
          }
          onSelectCoordinates(location.coordinates);
          setMessage(`${location.name} сонгогдлоо.`);
        }}
      >
        <SearchIcon />
        <label className="sr-only" htmlFor="location-search-input">
          Байршил хайх
        </label>
        <input
          id="location-search-input"
          list={listId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Хот, байршил хайх"
          autoComplete="off"
        />
        <datalist id={listId}>
          {KNOWN_PLACES.map((location) => (
            <option key={location.id} value={location.name}>
              {location.administrativeArea}
            </option>
          ))}
        </datalist>
        <button type="submit">Хайх</button>
        <span className="sr-only" aria-live="polite">
          {message}
        </span>
      </form>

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
