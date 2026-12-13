import type { Metadata } from "next";
import Link from "next/link";

import { AppBar } from "@/components/app-bar";

import "./researcher.css";

export const metadata: Metadata = {
  title: "Судлаачдад",
  description: "Tsag-uur-ийн ашигладаг цаг агаарын мэдээллийн эх сурвалж. Судлаачийн хэрэгслүүд удахгүй.",
};

/** Data sources the app really uses today. Keep in sync with the fetchers. */
const SOURCES: readonly { readonly name: string; readonly url: string; readonly use: string }[] = [
  { name: "Open-Meteo Forecast API", url: "https://open-meteo.com/en/docs", use: "Цэгийн урьдчилсан төлөв (Best Match загвар), тариалангийн 7 хоног" },
  { name: "Open-Meteo GFS", url: "https://open-meteo.com/en/docs/gfs-api", use: "Газрын зургийн давхаргууд ба цагийн шугам" },
  { name: "Open-Meteo Air Quality", url: "https://open-meteo.com/en/docs/air-quality-api", use: "Шороон шуурга, тоосны анхааруулга" },
  { name: "NASA FIRMS", url: "https://firms.modaps.eosdis.nasa.gov/", use: "Хиймэл дагуулын дулааны цэг (гал түймэр)" },
  { name: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright", use: "Суурь газрын зураг, газрын нэр" },
];

/**
 * Researcher mode does not exist yet. This page says so plainly and lists
 * what the app actually uses, so nothing here looks like a working tool.
 */
export default function ResearcherPage() {
  return (
    <div className="ds" data-mode="researcher">
      <AppBar mode="researcher" />
      <main className="state-page state-page--top" id="researcher-main">
        <div className="state-page__body">
          <span className="badge" data-kind="demo">Удахгүй</span>
          <h1>Судлаачийн горим хөгжүүлэгдэж байна</h1>
          <p>
            Өгөгдөл татах (CSV), загваруудыг харьцуулах, түүхэн мэдээ харах хэрэгслүүд одоогоор байхгүй.
            Бэлэн болох хүртэл энд ажиллаж буй мэт харагдах зүйл тавихгүй.
          </p>
          <h2>Одоо ашиглаж буй эх сурвалж</h2>
          <ul className="source-list">
            {SOURCES.map((source) => (
              <li key={source.name}>
                <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>
                <span>{source.use}</span>
              </li>
            ))}
          </ul>
          <p>
            Бүх утга загварын тооцоо бөгөөд албан ёсны сэрэмжлүүлэг биш. Албан ёсны мэдээг{" "}
            <a href="https://tsag-agaar.gov.mn" target="_blank" rel="noreferrer">tsag-agaar.gov.mn</a>-ээс үзнэ үү.
          </p>
          <div className="state-page__actions">
            <Link className="btn btn--primary" href="/" prefetch={false}>Газрын зураг руу буцах</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
