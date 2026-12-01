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
  readonly metadata: WeatherMetadata;
  readonly dataStatus: "loading" | "live" | "fallback";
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

      <div className="sidebar-primary-action">
        <Link href="/dashboard#model" onClick={onClose}>
          <span className="sidebar-primary-action__icon" aria-hidden="true">
            <InfoCircleIcon />
          </span>
          <span>
            <strong>Өгөгдлийн дэлгэрэнгүй</strong>
            <small>Эх сурвалж, загвар, шинэчлэгдсэн хугацаа</small>
          </span>
          <span className="sidebar-primary-action__arrow" aria-hidden="true">→</span>
        </Link>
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
            <small>{metadata.isSynthetic ? "Synthetic U/V vector" : "GFS 10 м U/V vector"}</small>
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
          {dataStatus === "live" ? (
            <><strong>NOAA GFS · Open-Meteo</strong> (CC BY 4.0). Албан ёсны сэрэмжлүүлэг биш.{metadata.sourceUrl ? <> <a href={metadata.sourceUrl} target="_blank" rel="noreferrer">Эх сурвалж</a></> : null}</>
          ) : (
            <><strong>Demo өгөгдөл.</strong> Live өгөгдөл түр татагдсангүй; шийдвэрт бүү ашигла.</>
          )}
        </p>
      </div>
    </aside>
  );
}
