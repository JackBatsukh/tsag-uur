import Link from "next/link";

import { ThemeSwitch } from "@/components/theme-switch";
import { WEATHER_LAYER_DEFINITIONS } from "@/features/weather-data";
import type { WeatherLayerId } from "@/features/weather-data";

import { CloseIcon, LiteIcon } from "./explorer-icons";

interface ExplorerSidebarProps {
  readonly open: boolean;
  readonly activeLayer: WeatherLayerId;
  readonly onLayerChange: (layer: WeatherLayerId) => void;
  readonly onClose: () => void;
  readonly liteMode: boolean;
  readonly onLiteModeChange: (enabled: boolean) => void;
  readonly showWindParticles: boolean;
  readonly onWindParticlesChange: (enabled: boolean) => void;
}

/**
 * Map layers and display settings. A drawer on phones, a floating panel over
 * the map on wide screens; Escape and the backdrop close it.
 */
export function ExplorerSidebar({
  open,
  activeLayer,
  onLayerChange,
  onClose,
  liteMode,
  onLiteModeChange,
  showWindParticles,
  onWindParticlesChange,
}: ExplorerSidebarProps) {
  return (
    <aside
      className="layers-panel"
      id="explorer-sidebar"
      data-open={open}
      aria-label="Газрын зургийн давхарга ба тохиргоо"
      hidden={!open}
    >
      <div className="layers-panel__head">
        <h2>Давхарга</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Хаах">
          <CloseIcon />
        </button>
      </div>

      <div className="layer-list" role="group" aria-label="Газрын зургийн давхарга">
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
            <span className="layer-option__name">{layer.labelMn}</span>
            <small>{layer.unit}</small>
          </button>
        ))}
      </div>

      <div className="layers-panel__section">
        <label className="switch-row">
          <span className="switch-row__icon" aria-hidden="true"><LiteIcon /></span>
          <span>
            <strong>Хэмнэлттэй горим</strong>
            <small>Газрын зураггүй, бага дата</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={liteMode}
            onChange={(event) => onLiteModeChange(event.target.checked)}
          />
        </label>
        <label className="switch-row">
          <span className="switch-row__icon" aria-hidden="true">≈</span>
          <span>
            <strong>Салхины хөдөлгөөн</strong>
            <small>{liteMode ? "Бүтэн газрын зурагт л ажиллана" : "GFS, 10 м өндөр"}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={showWindParticles}
            onChange={(event) => onWindParticlesChange(event.target.checked)}
            disabled={liteMode}
          />
        </label>
      </div>

      <div className="layers-panel__section">
        <p className="label" id="theme-label">Өнгөний горим</p>
        <ThemeSwitch />
      </div>

      <Link className="layers-panel__link" href="/alerts#road" prefetch={false}>
        <strong>Цаг агаарын анхааруулга</strong>
        <small>Цас, мөстөлт, манан, шуурга — тохируулах</small>
      </Link>
      <Link className="layers-panel__link" href="/researcher" prefetch={false}>
        <strong>Судлаачдад</strong>
        <small>Мэдээллийн эх сурвалж; татах боломж удахгүй</small>
      </Link>
    </aside>
  );
}
