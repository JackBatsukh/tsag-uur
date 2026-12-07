import type {
  WeatherLayerDefinition,
  WeatherMetadata,
  WeatherSample,
} from "@/features/weather-data";

import { LiteIcon, MapPinIcon } from "./explorer-icons";

interface LiteMapProps {
  readonly sample: WeatherSample | null;
  readonly activeLayer: WeatherLayerDefinition;
  readonly initializing?: boolean;
  /** null while the first real grid is loading or failed to load. */
  readonly metadata: WeatherMetadata | null;
  readonly onEnableFullMap: () => void;
}

function formatUlaanbaatarTimestamp(isoTimestamp: string): string {
  const timestamp = Date.parse(isoTimestamp);
  if (!Number.isFinite(timestamp)) return isoTimestamp;
  const local = new Date(timestamp + 8 * 60 * 60 * 1_000);
  const month = String(local.getUTCMonth() + 1).padStart(2, "0");
  const day = String(local.getUTCDate()).padStart(2, "0");
  const hour = String(local.getUTCHours()).padStart(2, "0");
  const minute = String(local.getUTCMinutes()).padStart(2, "0");
  return `${month}.${day} ${hour}:${minute}`;
}

export function LiteMap({
  sample,
  activeLayer,
  initializing = false,
  metadata,
  onEnableFullMap,
}: LiteMapProps) {
  return (
    <section className="lite-map" aria-labelledby="lite-map-title">
      <div className="lite-map__grid" aria-hidden="true">
        <span className="lite-map__mongolia">МОНГОЛ</span>
        {sample ? (
          <span
            className="lite-map__pin"
            style={{
              left: `${((sample.coordinates.longitude - 87.5) / (120 - 87.5)) * 100}%`,
              top: `${100 - ((sample.coordinates.latitude - 41.3) / (52.2 - 41.3)) * 100}%`,
            }}
          />
        ) : null}
      </div>
      <div className="lite-map__content">
        <span className="lite-map__icon"><LiteIcon /></span>
        <h1 id="lite-map-title">
          {initializing ? "Горимыг шалгаж байна" : "Хөнгөн горим"}
        </h1>
        <p>
          Газрын зураг, салхины хөдөлгөөнийг ачаалаагүй тул дата бага зарцуулна. Цаг агаарын мэдээ бүрэн ажиллана.
        </p>
        <p className="lite-map__freshness">
          {metadata ? (
            <>Шинэчилсэн: <time dateTime={metadata.generatedAt}>{formatUlaanbaatarTimestamp(metadata.generatedAt)}</time></>
          ) : "Цаг агаарын мэдээ ачаалж байна…"}
          {sample ? (
            <> · Хүчинтэй: <time dateTime={sample.validTime}>{formatUlaanbaatarTimestamp(sample.validTime)}</time></>
          ) : null} (Улаанбаатарын цаг)
        </p>
        {sample ? (
          <div className="lite-map__selection">
            <MapPinIcon />
            <span>
              {sample.coordinates.latitude.toFixed(3)}° N, {sample.coordinates.longitude.toFixed(3)}° E
              <small>{activeLayer.labelMn} · GFS</small>
            </span>
          </div>
        ) : null}
        {!initializing ? (
          <button type="button" onClick={onEnableFullMap}>
            Газрын зураг ачаалах
          </button>
        ) : null}
      </div>
    </section>
  );
}
