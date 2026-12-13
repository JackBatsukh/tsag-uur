"use client";

import { useEffect } from "react";

interface ErrorPageProps {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="state-page ds">
      <div className="state-page__body" role="alert">
        <span className="badge" data-kind="stale">Алдаа</span>
        <h1>Хуудсыг харуулахад алдаа гарлаа</h1>
        <p>Түр зуурын алдаа байж магадгүй. Дахин оролдох эсвэл хуудсаа шинээр ачаална уу.</p>
        <button type="button" className="btn btn--primary" onClick={reset}>
          Дахин оролдох
        </button>
      </div>
    </main>
  );
}
