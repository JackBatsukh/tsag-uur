import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Хуудас олдсонгүй",
};

export default function NotFound() {
  return (
    <main className="state-page ds">
      <div className="state-page__body">
        <span className="badge" data-kind="stale">404</span>
        <h1>Хуудас олдсонгүй</h1>
        <p>Хаяг буруу эсвэл хуудас шилжсэн байж магадгүй.</p>
        <div className="state-page__actions">
          <Link className="btn btn--primary" href="/" prefetch={false}>Газрын зураг</Link>
          <Link className="btn btn--secondary" href="/herder" prefetch={false}>Малчин горим</Link>
        </div>
      </div>
    </main>
  );
}
