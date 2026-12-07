"use client";

import { type Ref, useEffect, useId, useMemo, useRef, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";

import "./location-picker.css";
import { DeviceLocationFailure, LOW_ACCURACY_M, requestDevicePosition } from "./device-location";
import {
  describePosition,
  formatCoordinates,
  loadPlaces,
  PLACES_ATTRIBUTION,
  placeTitle,
  searchPlaces,
} from "./places";
import type { Coordinates, Place } from "./places";
import { clearSavedLocation, saveLocation, useSavedLocation } from "./saved-location";

export interface PickedLocation extends Coordinates {
  /** Human-readable name; empty means "resolve from the place list". */
  readonly label: string;
  readonly source: "device" | "search" | "map" | "saved";
  readonly accuracyM?: number;
}

/** A place name for a point, or its coordinates if no place is near / the list failed. */
export async function labelForPoint(point: Coordinates): Promise<string> {
  try {
    return describePosition(await loadPlaces(), point) ?? formatCoordinates(point);
  } catch {
    return formatCoordinates(point);
  }
}

/** Resolves an empty label for display; keeps a given one. */
export function useResolvedLabel(point: Coordinates | null, label = ""): string {
  const [resolved, setResolved] = useState<{ key: string; text: string } | null>(null);
  const key = point ? `${point.latitude},${point.longitude}` : "";
  useEffect(() => {
    if (!point || label) return;
    let active = true;
    void labelForPoint(point).then((text) => {
      if (active) setResolved({ key, text });
    });
    return () => {
      active = false;
    };
    // `key` captures the point's value; the object identity may change every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, label]);
  if (!point) return "";
  if (label) return label;
  return resolved?.key === key ? resolved.text : "";
}

/**
 * The user's own location for a screen: what they picked here, else the
 * saved one. `undefined` = untouched, so a later save still shows up.
 */
export function useMyLocation(): [PickedLocation | null, (value: PickedLocation | null) => void] {
  const saved = useSavedLocation();
  const [picked, setPicked] = useState<PickedLocation | null | undefined>(undefined);
  const value = picked !== undefined ? picked : saved ? { ...saved, source: "saved" as const } : null;
  return [value, setPicked];
}

/** Device fix → picker value with a place name, or a Mongolian error message. */
export async function locateDevice(): Promise<{ readonly value: PickedLocation; readonly message: string }> {
  const position = await requestDevicePosition();
  const label = await labelForPoint(position);
  return {
    value: { ...position, label, source: "device" },
    message: position.accuracyM > LOW_ACCURACY_M
      ? `Байршил ойролцоо (±${Math.round(position.accuracyM / 1_000)} км). Илүү нарийн бол газрын зураг дээр дарж засна уу.`
      : "Таны байршлыг сонголоо.",
  };
}

export function deviceErrorMessage(error: unknown): string {
  return error instanceof DeviceLocationFailure
    ? error.message
    : "Байршил тодорхойлж чадсангүй. Газрын нэрээр хайна уу.";
}

interface PlaceSearchBoxProps {
  readonly inputId: string;
  readonly placeholder: string;
  readonly onPick: (place: Place) => void;
  readonly onMessage: (message: string) => void;
  readonly className?: string;
  readonly inputRef?: Ref<HTMLInputElement>;
}

/**
 * Accessible combobox over the bundled place list. The list (~5 KB) is
 * fetched on first focus, never on page load.
 */
export function PlaceSearchBox({ inputId, placeholder, onPick, onMessage, className = "", inputRef }: PlaceSearchBoxProps) {
  const listId = `${inputId}-list`;
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<readonly Place[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const ensurePlaces = () => {
    if (places) return;
    loadPlaces()
      .then(setPlaces)
      .catch(() => onMessage("Газрын нэрсийг ачаалж чадсангүй. Сүлжээгээ шалгана уу."));
  };

  // Re-runs when the place list arrives after the user started typing.
  const results = useMemo(
    () => (places && query ? searchPlaces(places, query) : []),
    [places, query],
  );
  const listOpen = results.length > 0;

  const choose = (place: Place) => {
    onPick(place);
    setQuery("");
    setActiveIndex(-1);
  };

  return (
    <div className={`loc-search ${className}`}>
      <input
        ref={inputRef}
        id={inputId}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listOpen}
        aria-controls={listId}
        aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        value={query}
        onFocus={ensurePlaces}
        onChange={(event) => {
          ensurePlaces();
          setQuery(event.target.value);
          setActiveIndex(-1);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && listOpen) {
            event.preventDefault();
            setActiveIndex((index) => (index + 1) % results.length);
          } else if (event.key === "ArrowUp" && listOpen) {
            event.preventDefault();
            setActiveIndex((index) => (index <= 0 ? results.length - 1 : index - 1));
          } else if (event.key === "Enter") {
            event.preventDefault();
            const pick = results[activeIndex >= 0 ? activeIndex : 0];
            if (pick) choose(pick);
            else if (query.trim() && places) onMessage("Ийм нэртэй сум, аймаг олдсонгүй.");
          } else if (event.key === "Escape") {
            setQuery("");
            setActiveIndex(-1);
          }
        }}
      />
      <div className="loc-search__panel" hidden={!listOpen}>
        <ul className="loc-search__results" id={listId} role="listbox" aria-label="Олдсон газрууд">
          {results.map((place, index) => (
            <li
              key={`${place.name}-${place.aimag}-${place.kind}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              // mousedown keeps the input focused so the list does not close first.
              onMouseDown={(event) => {
                event.preventDefault();
                choose(place);
              }}
            >
              {placeTitle(place)}
            </li>
          ))}
        </ul>
        <p className="loc-search__credit">Газрын нэр: {PLACES_ATTRIBUTION}</p>
      </div>
    </div>
  );
}

interface LocationPickerProps {
  readonly label: string;
  readonly value: PickedLocation | null;
  readonly onChange: (value: PickedLocation | null) => void;
  /** Offer "Миний байршил". Off for points that are not where the user is. */
  readonly allowDevice?: boolean;
  /** Save device and search picks as the user's own location for all modes. */
  readonly rememberAsMine?: boolean;
  readonly hint?: string;
  readonly placeholder?: string;
}

export function LocationPicker({
  label,
  value,
  onChange,
  allowDevice = true,
  rememberAsMine = false,
  hint,
  placeholder = "Сум, аймаг, дүүргийн нэр",
}: LocationPickerProps) {
  const inputId = `${useId()}-place`;
  const [locating, setLocating] = useState(false);
  const [status, setStatus] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const displayLabel = useResolvedLabel(value, value?.label ?? "");

  const commit = (next: PickedLocation) => {
    onChange(next);
    if (rememberAsMine && next.source !== "map") saveLocation(next, next.label);
  };

  const locate = async () => {
    setLocating(true);
    setStatus("Байршил тодорхойлж байна…");
    try {
      const { value: next, message } = await locateDevice();
      commit(next);
      setStatus(message);
    } catch (error) {
      setStatus(deviceErrorMessage(error));
    } finally {
      setLocating(false);
    }
  };

  const clear = () => {
    onChange(null);
    if (rememberAsMine) clearSavedLocation();
    setStatus("Байршлыг арилгалаа.");
    inputRef.current?.focus();
  };

  return (
    <div className="loc-picker">
      <label className="loc-picker__label" htmlFor={inputId}>{label}</label>
      {value ? (
        <div className="loc-picker__value">
          <SpriteIcon name="location" />
          <span>
            <strong>{displayLabel || "Байршлын нэр тодорхойлж байна…"}</strong>
            <small>
              {formatCoordinates(value)}
              {value.accuracyM ? ` · ±${value.accuracyM < 1_000 ? `${Math.round(value.accuracyM)} м` : `${(value.accuracyM / 1_000).toFixed(1)} км`}` : ""}
            </small>
          </span>
          <button type="button" onClick={clear}>Арилгах</button>
        </div>
      ) : null}
      <div className="loc-picker__row">
        {allowDevice ? (
          <button type="button" className="loc-picker__locate" onClick={() => void locate()} disabled={locating}>
            <SpriteIcon name="location" />
            {locating ? "Хайж байна…" : "Миний байршил"}
          </button>
        ) : null}
        <PlaceSearchBox
          inputId={inputId}
          inputRef={inputRef}
          placeholder={value ? "Өөр газар хайх" : placeholder}
          onMessage={setStatus}
          onPick={(place) => {
            commit({ latitude: place.latitude, longitude: place.longitude, label: placeTitle(place), source: "search" });
            setStatus(`${placeTitle(place)} сонгогдлоо.`);
          }}
        />
      </div>
      {hint ? <p className="loc-picker__hint">{hint}</p> : null}
      <p className="loc-picker__status" role="status" aria-live="polite">{status}</p>
    </div>
  );
}
