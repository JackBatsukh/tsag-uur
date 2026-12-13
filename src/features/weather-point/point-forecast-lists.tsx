/*
 * The forecast lists below the hero: 48 hours, 10 days, now tiles and the
 * source line. Loaded with a dynamic import once the page is idle, so this
 * code is not part of the first-load JavaScript on slow phones.
 */
import { WeatherIcon } from "@/components/weather-icon";
import { formatMnDateTimeShort } from "@/lib/format-mn";
import { weatherCodeLabelMn } from "@/lib/weather-code";

import {
  clockOf,
  dayLabel,
  formatTemperature,
  hourOf,
  monthDay,
  weekdayShort,
  windCardinalMn,
} from "./forecast-format";
import type { PointForecast } from "./point-forecast";

const oneDecimal = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

/** Hourly, daily and now tiles, in reading order. */
export function ForecastLists({ forecast }: { readonly forecast: PointForecast }) {
  return (
    <>
      <HourlyForecast forecast={forecast} />
      <DailyForecast forecast={forecast} />
      <NowTiles forecast={forecast} />
    </>
  );
}

/* ---------- 48 hours: icons, temperature line, precipitation ---------- */

const COLUMN = 56;
const CHART_HEIGHT = 64;
const CHART_PAD = 16;

export function HourlyForecast({ forecast }: { readonly forecast: PointForecast }) {
  const hours = forecast.hourly;
  const temperatures = hours.map((hour) => hour.temperatureC);
  // At least 8° of range, centred, so a flat day draws a calm line instead
  // of a full-height zigzag over a single degree.
  const middle = (Math.max(...temperatures) + Math.min(...temperatures)) / 2;
  const span = Math.max(8, Math.max(...temperatures) - Math.min(...temperatures));
  const high = middle + span / 2;
  const width = hours.length * COLUMN;
  const y = (value: number) => CHART_PAD + ((high - value) / span) * (CHART_HEIGHT - CHART_PAD * 1.4);
  const points = hours.map((hour, index) => [index * COLUMN + COLUMN / 2, y(hour.temperatureC)] as const);
  const line = points.map(([x, py], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${py.toFixed(1)}`).join("");
  const area = `${line}L${points.at(-1)![0]} ${CHART_HEIGHT}L${points[0]![0]} ${CHART_HEIGHT}Z`;

  return (
    <section className="fc-section" aria-labelledby="hourly-title">
      <h2 id="hourly-title" className="fc-title">Ойрын 48 цаг</h2>
      {/* Focusable so keyboard users can scroll it sideways. */}
      <div className="hourly" tabIndex={0} role="group" aria-labelledby="hourly-title">
        <ol className="hourly__track" style={{ width }}>
          {hours.map((hour, index) => {
            const midnight = hourOf(hour.time) === "00";
            const label = index === 0 ? "Одоо" : midnight ? weekdayShort(hour.time) : hourOf(hour.time);
            const chance = hour.precipitationChancePercent;
            return (
              <li key={hour.time} className="hourly__col" data-midnight={midnight || undefined}>
                <span className="hourly__time">
                  {index === 0 ? label : midnight ? label : <>{label}<span className="sr-only"> цаг</span></>}
                </span>
                <WeatherIcon code={hour.weatherCode} isDay={hour.isDay} size={28} label={weatherCodeLabelMn(hour.weatherCode)} />
                <span className="hourly__temp num" style={{ transform: `translateY(${(points[index]![1] - 20).toFixed(1)}px)` }}>
                  {formatTemperature(hour.temperatureC)}°
                </span>
                <span className="hourly__rain">
                  {chance !== null && chance >= 10 ? <>{chance}%<span className="sr-only"> магадлал</span></> : hour.precipitationMm > 0 ? `${oneDecimal(hour.precipitationMm)} мм` : ""}
                </span>
              </li>
            );
          })}
        </ol>
        <svg className="hourly__chart" width={width} height={CHART_HEIGHT} viewBox={`0 0 ${width} ${CHART_HEIGHT}`} aria-hidden="true">
          <path className="hourly__area" d={area} />
          <path className="hourly__line" d={line} />
        </svg>
      </div>
    </section>
  );
}

/* ---------- 10 days ---------- */

export function DailyForecast({ forecast }: { readonly forecast: PointForecast }) {
  const days = forecast.daily;
  const today = forecast.current.time.slice(0, 10);
  const low = Math.min(...days.map((day) => day.minC));
  const high = Math.max(...days.map((day) => day.maxC));
  const span = high - low || 1;
  const position = (value: number) => ((value - low) / span) * 100;

  return (
    <section className="fc-section" aria-labelledby="daily-title">
      <h2 id="daily-title" className="fc-title">{days.length} хоногийн мэдээ</h2>
      <ol className="daily">
        {days.map((day) => {
          const chance = day.precipitationChancePercent;
          const isToday = day.date === today;
          return (
            <li key={day.date} className="daily__row">
              <span className="daily__day">
                <strong>{dayLabel(day.date, today)}</strong>
                <small className="num">{monthDay(day.date)}</small>
              </span>
              <WeatherIcon code={day.weatherCode} size={32} label={weatherCodeLabelMn(day.weatherCode)} />
              <span className="daily__rain num">
                {chance !== null && chance >= 10 ? <>{chance}%<span className="sr-only"> хур тунадасны магадлал</span></> : null}
              </span>
              <span className="daily__min num"><span className="sr-only">Хамгийн бага </span>{formatTemperature(day.minC)}°</span>
              <span className="daily__bar" aria-hidden="true">
                <i style={{ left: `${position(day.minC)}%`, right: `${100 - position(day.maxC)}%` }} />
                {isToday ? <b style={{ left: `${position(Math.min(day.maxC, Math.max(day.minC, forecast.current.temperatureC)))}%` }} /> : null}
              </span>
              <span className="daily__max num"><span className="sr-only">Хамгийн их </span>{formatTemperature(day.maxC)}°</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ---------- Now: bento tiles ---------- */

function uvLabel(index: number): string {
  if (index < 3) return "Бага";
  if (index < 6) return "Дунд";
  if (index < 8) return "Өндөр";
  if (index < 11) return "Маш өндөр";
  return "Туйлын өндөр";
}

export function NowTiles({ forecast }: { readonly forecast: PointForecast }) {
  const now = forecast.current;
  const today = forecast.daily[0];
  return (
    <section className="fc-section" aria-labelledby="now-title">
      <h2 id="now-title" className="fc-title">Одоогийн нөхцөл</h2>
      <div className="tile-grid fc-tiles">
        <div className="tile fc-tile--wide">
          <span className="label">Салхи</span>
          <span className="fc-wind">
            <span className="fc-wind__dial" aria-hidden="true">
              {/* Points where the wind blows to: from-direction + 180°. */}
              <svg viewBox="0 0 24 24" style={{ transform: `rotate(${now.windDirectionDegrees + 180}deg)` }}>
                <path d="M12 3 18 19 12 15.5 6 19Z" />
              </svg>
            </span>
            <span className="tile__value">{oneDecimal(now.windSpeedMps)}<small>м/с</small></span>
          </span>
          <span className="tile__note">
            {windCardinalMn(now.windDirectionDegrees)} зүгээс · шуурга {oneDecimal(now.windGustMps)} м/с
          </span>
        </div>
        <div className="tile">
          <span className="label">Чийгшил</span>
          <span className="tile__value">{Math.round(now.humidityPercent)}<small>%</small></span>
          <span className="tile__note">Харьцангуй</span>
        </div>
        <div className="tile">
          <span className="label">Даралт</span>
          <span className="tile__value">{Math.round(now.pressureHpa)}<small>гПа</small></span>
          <span className="tile__note">Далайн түвшинд</span>
        </div>
        {today ? (
          <div className="tile">
            <span className="label">Өнөөдрийн тунадас</span>
            <span className="tile__value">{oneDecimal(today.precipitationMm)}<small>мм</small></span>
            <span className="tile__note">
              {today.precipitationChancePercent !== null ? `Магадлал ${today.precipitationChancePercent}%` : "Магадлал тодорхойгүй"}
              {today.snowfallCm > 0 ? ` · цас ${oneDecimal(today.snowfallCm)} см` : ""}
            </span>
          </div>
        ) : null}
        <div className="tile">
          <span className="label">Үүлшил</span>
          <span className="tile__value">{Math.round(now.cloudCoverPercent)}<small>%</small></span>
          <span className="tile__note">Тэнгэрийн бүрхэвч</span>
        </div>
        {today?.sunrise && today.sunset ? (
          <div className="tile">
            <span className="label">Нар</span>
            <span className="tile__value num">{clockOf(today.sunrise)}</span>
            <span className="tile__note">Мандах · шингэх {clockOf(today.sunset)}</span>
          </div>
        ) : null}
        {today && today.uvIndexMax !== null ? (
          <div className="tile">
            <span className="label">Хэт ягаан туяа</span>
            <span className="tile__value">{oneDecimal(today.uvIndexMax)}</span>
            <span className="tile__note">{uvLabel(today.uvIndexMax)} · өдрийн дээд</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/* ---------- Source and honesty line ---------- */

export function ForecastSource({ forecast }: { readonly forecast: PointForecast }) {
  return (
    <p className="source-note fc-source">
      <span className="badge" data-kind={forecast.stale ? "stale" : "forecast"}>
        {forecast.stale ? "Хуучирсан урьдчилсан мэдээ" : "Урьдчилсан мэдээ"}
      </span>{" "}
      <a href={forecast.source.url} target="_blank" rel="noreferrer">Open-Meteo</a> · олон загварын нэгтгэл (Best Match) ·
      {" "}~5 км нарийвчлал · {forecast.latitude.toFixed(2)}°, {forecast.longitude.toFixed(2)}° · {Math.round(forecast.elevationM)} м ·
      {" "}Татсан {formatMnDateTimeShort(forecast.fetchedAt, "Asia/Ulaanbaatar")} (УБ цаг). Албан ёсны сэрэмжлүүлэг биш.
    </p>
  );
}
