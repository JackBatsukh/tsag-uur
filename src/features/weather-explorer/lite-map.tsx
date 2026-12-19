import type {
  WeatherLayerDefinition,
  WeatherMetadata,
  WeatherSample,
} from "@/features/weather-data";
import { formatMnDateTimeShort } from "@/lib/format-mn";

import { LiteIcon } from "./explorer-icons";
import { MONGOLIA_PATH, MONGOLIA_VIEWBOX } from "./mongolia-path";

// Same box and projection as MONGOLIA_PATH (scripts/generate-mongolia-svg.mjs).
const WEST = 87.5;
const EAST = 120;
const NORTH = 52.2;
const SOUTH = 41.3;

interface LiteMapProps {
  readonly sample: WeatherSample | null;
  readonly activeLayer: WeatherLayerDefinition;
  /** null while the first real grid is loading or failed to load. */
  readonly metadata: WeatherMetadata | null;
  readonly onEnableFullMap: () => void;
}

/**
 * Lite Mode stand-in for the map: Mongolia's outline (inline SVG, ~1 KB
 * gzipped) with the selected point, and a way to load the real map.
 * No MapLibre, no tiles, no animation.
 */
export function LiteMap({ sample, activeLayer, metadata, onEnableFullMap }: LiteMapProps) {
  return (
    <section className="lite-map" aria-labelledby="lite-map-title">
      <div className="lite-map__card">
        <span className="lite-map__icon" aria-hidden="true"><LiteIcon /></span>
        <div>
          <h2 id="lite-map-title">Хэмнэлттэй горим</h2>
          <p>Газрын зураг ачаалаагүй тул дата бага зарцуулна. Мэдээ бүрэн ажиллана.</p>
        </div>
        <button type="button" className="btn btn--primary" onClick={onEnableFullMap}>
          Газрын зураг ачаалах
        </button>
      </div>
      <div className="lite-map__country" aria-hidden="true">
        <svg className="lite-map__shape" viewBox={MONGOLIA_VIEWBOX} preserveAspectRatio="none">
          <path d={MONGOLIA_PATH} />
        </svg>
        {sample ? (
          <span
            className="lite-map__pin"
            style={{
              left: `${((sample.coordinates.longitude - WEST) / (EAST - WEST)) * 100}%`,
              top: `${((NORTH - sample.coordinates.latitude) / (NORTH - SOUTH)) * 100}%`,
            }}
          />
        ) : null}
      </div>
      <p className="lite-map__meta source-note">
        {activeLayer.labelMn} · GFS ·{" "}
        {metadata ? <>татсан <time dateTime={metadata.generatedAt}>{formatMnDateTimeShort(metadata.generatedAt, "Asia/Ulaanbaatar")}</time></> : "ачаалж байна…"}
      </p>
    </section>
  );
}
