import Link from "next/link";

import {
  WEATHER_LAYER_DEFINITIONS,
  WEATHER_MODE_DEFINITIONS,
} from "@/features/weather-data";
import type {
  WeatherMetadata,
  WeatherLayerId,
  WeatherUserMode,
} from "@/features/weather-data";
import { formatMnDateTimeShort } from "@/lib/format-mn";

import type { WeatherDataStatus } from "./explorer-config";

import { CloseIcon, InfoCircleIcon, LiteIcon } from "./explorer-icons";

const MODE_ROUTES: Partial<Record<WeatherUserMode, string>> = {
  citizen: "/",
  herder: "/herder",
  agriculture: "/farmer",
};

interface ExplorerSidebarProps {
  readonly open: boolean;
  readonly activeLayer: WeatherLayerId;
  readonly onLayerChange: (layer: WeatherLayerId) => void;
  readonly onClose: () => void;
  readonly liteMode: boolean;
  readonly onLiteModeChange: (enabled: boolean) => void;
  readonly showWindParticles: boolean;
  readonly onWindParticlesChange: (enabled: boolean) => void;
  readonly metadata: WeatherMetadata | null;
  readonly dataStatus: WeatherDataStatus;
}

export function ExplorerSidebar({
  open,
  activeLayer,
  onLayerChange,
  onClose,
  liteMode,
  onLiteModeChange,
  showWindParticles,
  onWindParticlesChange,
  metadata,
  dataStatus,
}: ExplorerSidebarProps) {
  return (
    <aside
      className="explorer-sidebar"
      id="explorer-sidebar"
      data-open={open}
      aria-label="Газрын зургийн тохиргоо"
    >
      <div className="sidebar-heading">
        <h2>Цаг агаарын давхарга</h2>
        <button type="button" onClick={onClose} aria-label="Цэс хаах">
          <CloseIcon />
        </button>
      </div>

      <div className="layer-list" role="group" aria-label="Өгөгдлийн давхарга">
        {WEATHER_LAYER_DEFINITIONS.map((layer) => (
          <button
            key={layer.id}
            type="button"
            className="layer-option"
            aria-pressed={activeLayer === layer.id}
            onClick={() => {
              onLayerChange(layer.id);
              onClose();
            }}
          >
            <span className={`layer-option__symbol layer-option__symbol--${layer.id}`} aria-hidden="true" />
            <span>
              <strong>{layer.labelMn}</strong>
              <small>{layer.unit}</small>
            </span>
            <span className="layer-option__state" aria-hidden="true" />
          </button>
        ))}
      </div>

      <div className="sidebar-section">
        <p className="sidebar-section__label">Хэрэглэгчийн горим</p>
        <div className="mode-grid">
          {WEATHER_MODE_DEFINITIONS.filter((mode) => mode.available && MODE_ROUTES[mode.id]).map((mode) => (
            <Link
              key={mode.id}
              href={MODE_ROUTES[mode.id] ?? "/"}
              aria-current={mode.id === "citizen" ? "page" : undefined}
              onClick={onClose}
            >
              {mode.labelMn}
            </Link>
          ))}
        </div>
      </div>

      <div className="sidebar-section sidebar-toggles">
        <label className="toggle-row">
          <span className="toggle-row__icon"><LiteIcon /></span>
          <span>
            <strong>Lite Mode</strong>
            <small>Хурдан, бага дата зарцуулна</small>
          </span>
          <input
            type="checkbox"
            checked={liteMode}
            onChange={(event) => onLiteModeChange(event.target.checked)}
          />
          <span className="toggle-control" aria-hidden="true" />
        </label>
        <label className="toggle-row">
          <span className="toggle-row__icon toggle-row__icon--wind" aria-hidden="true">≈</span>
          <span>
            <strong>Салхи ба хур тунадасны хөдөлгөөн</strong>
            <small>GFS загвар, 10 м өндөр</small>
          </span>
          <input
            type="checkbox"
            checked={showWindParticles}
            onChange={(event) => onWindParticlesChange(event.target.checked)}
            disabled={liteMode}
          />
          <span className="toggle-control" aria-hidden="true" />
        </label>
      </div>

      <div className="sidebar-data-note" data-live={dataStatus === "live"}>
        <InfoCircleIcon />
        <p>
          {metadata && (dataStatus === "live" || dataStatus === "stale") ? (
            <>
              <strong>{dataStatus === "live" ? "NOAA GFS · Open-Meteo" : `Хуучирсан мэдээ · ${formatMnDateTimeShort(metadata.generatedAt, "Asia/Ulaanbaatar")}`}</strong>
              {dataStatus === "stale" ? "Шинэ мэдээ татагдсангүй. " : null}
              CC BY 4.0. Албан ёсны сэрэмжлүүлэг биш.
              {metadata.sourceUrl ? <> <a href={metadata.sourceUrl} target="_blank" rel="noreferrer">Эх сурвалж</a></> : null}
            </>
          ) : dataStatus === "loading" ? (
            <>Цаг агаарын мэдээ ачаалж байна…</>
          ) : (
            <><strong>Мэдээ татагдсангүй.</strong> Сүлжээгээ шалгаад дахин оролдоно уу.</>
          )}
        </p>
      </div>
    </aside>
  );
}
