import type { Metadata } from "next";
import Link from "next/link";

import { WeatherIcon } from "@/components/weather-icon";

export const metadata: Metadata = {
  title: "Сүлжээгүй",
  description: "Tsag-uur сүлжээгүй үед харагдах хуудас.",
};

export default function OfflinePage() {
  return (
    <main className="state-page ds">
      <div className="state-page__body">
        <WeatherIcon name="cloudy" size={72} />
        <h1>Сүлжээ холбогдоогүй байна</h1>
        <p>
          Цаг агаарын мэдээг шинэчилж чадсангүй. Өмнө нь нээсэн хуудас энэ утсанд
          хадгалагдсан бол «Буцах» товчоор харж болно. Хадгалсан мэдээ хуучирсан
          байж болох тул огноо, хүчинтэй цагийг нь заавал шалгаарай.
        </p>
        <p>Яаралтай дуудлага (105, 103, 102, 101) сүлжээгүй үед ч утсаар шууд ажиллана.</p>
        <div className="state-page__actions">
          <Link className="btn btn--primary" href="/">Дахин оролдох</Link>
          <Link className="btn btn--secondary" href="/herder">Малчин горим</Link>
        </div>
      </div>
    </main>
  );
}
