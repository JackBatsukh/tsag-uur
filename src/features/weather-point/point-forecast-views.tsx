import { SpriteIcon } from "@/components/sprite-icon";
import { WeatherIcon } from "@/components/weather-icon";
import { weatherCodeLabelMn } from "@/lib/weather-code";

import { formatTemperature, skyFor } from "./forecast-format";
import type { PointForecastState } from "./use-point-forecast";

/* ---------- Hero: the sheet header, visible even at "peek" ---------- */

interface ForecastHeroProps {
  readonly place: string;
  readonly state: PointForecastState;
}

/**
 * Place, temperature now, condition, feels-like and today's range on a sky
 * that follows the weather and the sun. The same element exists while
 * loading (with "—"), so the layout never shifts when data arrives.
 */
export function ForecastHero({ place, state }: ForecastHeroProps) {
  const forecast = "forecast" in state ? state.forecast : null;
  const now = forecast?.current;
  const today = forecast?.daily[0];
  const sky = now ? skyFor(now.weatherCode, now.isDay, now.time, today?.sunrise, today?.sunset) : "loading";
  const condition = now ? weatherCodeLabelMn(now.weatherCode) : {
    loading: "Ачаалж байна…",
    outside: "Мэдээний хүрээнээс гадуур",
    error: "Мэдээ татагдсангүй",
    ready: "",
    stale: "",
  }[state.status];

  return (
    <div className="hero" data-sky={sky}>
      <div className="hero__sky" aria-hidden="true">
        <span className="hero__glow" />
        <span className="hero__cloud hero__cloud--a" />
        <span className="hero__cloud hero__cloud--b" />
      </div>
      <div className="hero__top">
        <h1 className="hero__place">
          <SpriteIcon name="location" />
          <span>{place || "Сонгосон цэг"}</span>
        </h1>
        {state.status === "stale" ? <span className="badge hero__badge" data-kind="stale">Хуучирсан</span> : null}
      </div>
      <div className="hero__main">
        <p className="hero__temp num">
          <span className="sr-only">Одоо </span>
          {now ? formatTemperature(now.temperatureC) : "—"}
          <span className="hero__deg">°</span>
        </p>
        <span className="hero__icon">
          {now ? <WeatherIcon code={now.weatherCode} isDay={now.isDay} size={64} priority /> : null}
        </span>
        <p className="hero__desc">
          <strong>{condition}</strong>
          {now && today ? (
            <>
              <span className="num">Мэдрэгдэх {formatTemperature(now.apparentTemperatureC)}°</span>
              <span className="num">
                <span aria-hidden="true">↑</span><span className="sr-only">Өдөр </span>{formatTemperature(today.maxC)}°{" "}
                <span aria-hidden="true">↓</span><span className="sr-only">шөнө </span>{formatTemperature(today.minC)}°
              </span>
            </>
          ) : <><span>&nbsp;</span><span>&nbsp;</span></>}
        </p>
      </div>
    </div>
  );
}

/** Loading or failed body: fixed-height skeletons so nothing jumps. */
export function ForecastBodyPlaceholder({ state }: { readonly state: PointForecastState }) {
  if (state.status === "error") {
    return (
      <div className="fc-section">
        <div className="notice" data-tone="danger" role="status">
          <span>{state.message}</span>
        </div>
        <button type="button" className="btn btn--secondary fc-retry" onClick={state.retry}>Дахин оролдох</button>
      </div>
    );
  }
  if (state.status === "outside") {
    return (
      <div className="fc-section">
        <p className="notice" role="status">Урьдчилсан мэдээ зөвхөн Монголын нутаг дэвсгэрт ажиллана. Газрын зураг дээр Монгол доторх цэг сонгоно уу.</p>
      </div>
    );
  }
  return (
    <div className="fc-section" aria-hidden="true">
      <span className="skeleton fc-skeleton fc-skeleton--title" />
      <span className="skeleton fc-skeleton fc-skeleton--hourly" />
      <span className="skeleton fc-skeleton fc-skeleton--title" />
      <span className="skeleton fc-skeleton fc-skeleton--daily" />
    </div>
  );
}
