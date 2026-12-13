import {
  WEATHER_CONDITION_LABELS_MN,
  WIND_DIRECTION_LABELS_MN,
} from "@/features/weather-data";
import type {
  WeatherMetadata,
  WeatherSample,
  WeatherTimeStep,
} from "@/features/weather-data";
import type { ReactNode } from "react";

import { formatMnDateTimeShort } from "@/lib/format-mn";

const oneDecimal = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

interface WeatherPointPanelProps {
  readonly sample: WeatherSample | null;
  readonly timeStep: WeatherTimeStep;
  readonly metadata: WeatherMetadata;
  /** True when the grid is an older real grid, not a fresh fetch. */
  readonly stale: boolean;
  /** Optional map-time control shown under the time line. */
  readonly children?: ReactNode;
}

/**
 * What the map layer shows at the selected point and map time (GFS grid,
 * ~25 km), kept apart from the Best Match forecast above it and labelled so.
 */
export function WeatherPointPanel({ sample, timeStep, metadata, stale, children }: WeatherPointPanelProps) {
  return (
    <section className="fc-section map-point" aria-labelledby="map-point-title" aria-live="polite">
      <div className="map-point__head">
        <h2 id="map-point-title" className="fc-title">Газрын зураг дээрх утга</h2>
        <span className="badge" data-kind={stale ? "stale" : "forecast"}>{stale ? "Хуучирсан GFS" : "GFS загвар"}</span>
      </div>
      <p className="map-point__time">
        <time dateTime={timeStep.validTime}>{timeStep.labelMn}</time> · цагийн гулсуураар солигдоно
      </p>
      {children}
      {sample ? (
        <>
          <dl className="tile-grid map-point__grid">
            <div className="tile">
              <dt className="label">Агаар</dt>
              <dd className="tile__value">{oneDecimal(sample.temperatureC)}<small>°C</small></dd>
              <dd className="tile__note">{WEATHER_CONDITION_LABELS_MN[sample.condition]}</dd>
            </div>
            <div className="tile">
              <dt className="label">Салхи</dt>
              <dd className="tile__value">{oneDecimal(sample.windSpeedMps)}<small>м/с</small></dd>
              <dd className="tile__note">{WIND_DIRECTION_LABELS_MN[sample.windDirectionCardinal]} · {Math.round(sample.windDirectionDegrees)}°</dd>
            </div>
            <div className="tile">
              <dt className="label">Хур тунадас</dt>
              <dd className="tile__value">{oneDecimal(sample.hourlyPrecipitationMm)}<small>мм/ц</small></dd>
              <dd className="tile__note">Бороо, цасны ус</dd>
            </div>
            <div className="tile">
              <dt className="label">Цас</dt>
              <dd className="tile__value">{oneDecimal(sample.snowfallCm)}<small>см/ц</small></dd>
              <dd className="tile__note">Зузааны эквивалент</dd>
            </div>
            <div className="tile">
              <dt className="label">Чийгшил</dt>
              <dd className="tile__value">{Math.round(sample.relativeHumidityPercent)}<small>%</small></dd>
              <dd className="tile__note">Харьцангуй</dd>
            </div>
            <div className="tile">
              <dt className="label">Даралт</dt>
              <dd className="tile__value">{Math.round(sample.pressureHpa)}<small>гПа</small></dd>
              <dd className="tile__note">Далайн түвшинд</dd>
            </div>
          </dl>
          <details className="map-point__meta">
            <summary>Өгөгдлийн дэлгэрэнгүй</summary>
            <dl>
              <div><dt>Цэг</dt><dd>{sample.coordinates.latitude.toFixed(3)}° N, {sample.coordinates.longitude.toFixed(3)}° E</dd></div>
              <div><dt>Эх сурвалж</dt><dd>{metadata.sourceUrl ? <a href={metadata.sourceUrl} target="_blank" rel="noreferrer">{metadata.model}</a> : metadata.model}</dd></div>
              <div><dt>Татсан</dt><dd><time dateTime={metadata.generatedAt}>{formatMnDateTimeShort(metadata.generatedAt, "Asia/Ulaanbaatar")} (УБ цаг)</time></dd></div>
              <div><dt>Нягт</dt><dd>~{metadata.nominalResolutionKm} км тутамд ({metadata.gridColumns} × {metadata.gridRows})</dd></div>
            </dl>
          </details>
        </>
      ) : (
        <p className="notice" role="status">Энэ цэг газрын зургийн мэдээний хүрээнээс гадуур байна. Монгол доторх цэг сонгоно уу.</p>
      )}
    </section>
  );
}
