"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

import { SpriteIcon } from "@/components/sprite-icon";
import { useSavedLocation } from "@/features/location/saved-location";
import { relativeDayTimeMn } from "@/lib/format-mn";

import { ScreenHeading } from "./herder-ui";
import { animalsMn, outerRing, whereFromMn } from "./livestock-notice";
import type { NoticeView } from "./livestock-notice";
import { fetchNotice } from "./livestock-notice-client";

const AreaMap = dynamic(() => import("./livestock-area-map"), {
  ssr: false,
  loading: () => <div className="livestock-area-map livestock-area-map--loading" role="status">Газрын зураг ачаалж байна…</div>,
});

type State = { readonly id: string; readonly view?: NoticeView; readonly error?: string; readonly at: number };

/** What a neighbour sees after tapping "Алга болсон мал" on their phone. */
export function LostView({ id, onBack }: { readonly id: string; readonly onBack: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [mapFailed, setMapFailed] = useState(false);
  const saved = useSavedLocation();

  useEffect(() => {
    const controller = new AbortController();
    fetchNotice(id, controller.signal)
      .then((view) => setState({ id, view, at: Date.now() }))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setState({ id, error: reason instanceof Error ? reason.message : "Татаж чадсангүй.", at: Date.now() });
      });
    return () => controller.abort();
  }, [id, attempt]);

  const current = state?.id === id ? state : null;
  const details = current?.view?.status === "open" ? current.view.details : null;
  const overlay = useMemo(() => details && {
    key: id,
    rings: details.rings,
    limit: outerRing(details),
    path: [[details.origin.longitude, details.origin.latitude], [details.centre.longitude, details.centre.latitude]] as const,
    origin: [details.origin.longitude, details.origin.latitude] as const,
    previous: [],
  }, [details, id]);

  return <>
    <ScreenHeading title="Алга болсон мал" description="Ойр хавийн малчин тусламж хүсэж байна" onBack={onBack} />
    {!current ? <p className="loading-row" role="status">Татаж байна…</p> : null}
    {current?.error ? <div className="action-status" role="alert">{current.error} <button type="button" className="link-button" onClick={() => { setState(null); setAttempt((value) => value + 1); }}>Дахин оролдох</button></div> : null}
    {current?.view?.status === "found" ? <section className="empty-state"><SpriteIcon name="check" /><h2>Мал олдсон</h2><p>Тусалсанд баярлалаа.</p></section> : null}
    {current?.view?.status === "gone" ? <section className="empty-state"><SpriteIcon name="info" /><h2>Энэ мэдэгдэл дууссан</h2><p>Мэдэгдэл 7 хоног хадгалагддаг.</p></section> : null}
    {details && current ? <>
      <section className="post">
        <header className="post__head"><span className="round-icon tone-ochre"><SpriteIcon name="livestock" /></span><div>
          <h2>{animalsMn(details)}</h2>
          <p>Сүүлд харсан: {relativeDayTimeMn(details.lastSeen, current.at)}</p>
        </div></header>
        <div className="post__body lost-facts">
          {saved ? <p><SpriteIcon name="location" /><strong>{whereFromMn(saved, details.centre)} байж магадгүй</strong></p> : null}
          {details.place ? <p><SpriteIcon name="map" />Алга болсон газар: {details.place}</p> : null}
          {details.marks ? <p><SpriteIcon name="search" />{details.marks}</p> : null}
        </div>
        <div className="post__body"><a className="primary-button lost-call" href={`tel:${details.phone}`}><SpriteIcon name="phone" />Харсан: {details.phone} руу залгах</a></div>
      </section>
      {overlay && !mapFailed ? <section className="data-card">
        <AreaMap overlay={overlay} onFail={() => setMapFailed(true)} />
        <p className="lost-legend">Улаан хэсэг: байх магадлал өндөр. Ногоон цэг: сүүлд харсан газар. Салхи, газрын байдлаас тооцсон таамаг, яг байршил биш.</p>
      </section> : null}
      <p className="muted-note">Хэнд ч мөнгө бүү шилжүүл. Tsag-uur илгээгчийн дугаарыг шалгадаггүй.</p>
    </> : null}
  </>;
}
