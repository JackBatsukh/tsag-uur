"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { SpriteIcon } from "@/components/sprite-icon";

import type { LivestockEstimate } from "./livestock-estimate";
import { NOTICE_MARGIN_KM, normalizePhone, thinRing } from "./livestock-notice";
import type { NoticeProgress } from "./livestock-notice";
import { closeOwnNotice, fetchProgress, saveOwnNotice, sendNotice, useOwnNotice } from "./livestock-notice-client";
import type { MissingLivestockDraft } from "./types";

const POLL_MS = 4_000;
/** Sending takes seconds; after this the count is simply shown as it is. */
const MAX_POLLS = 15;

function progressText(progress: NoticeProgress | null): string {
  if (!progress) return "Шалгаж байна…";
  if (progress.status === "sending") return progress.sent ? `Илгээж байна… ${progress.sent} утас` : "Илгээж байна…";
  if (progress.sent > 0) return `${progress.sent} утсанд илгээлээ`;
  return "Энэ хавьд мэдэгдэл асаасан айл одоогоор алга. «Мессеж бэлдэх»-ээр таньдаг хүмүүстээ явуулаарай.";
}

/** The owner's side: tell people near the zone, see how many, mark as found. */
export function LivestockNoticeCard({ estimate, draft, zoneKey }: {
  readonly estimate: LivestockEstimate;
  readonly draft: MissingLivestockDraft;
  /** Changes with the sighting, species or radius the zone was computed for. */
  readonly zoneKey: string;
}) {
  const stored = useOwnNotice();
  const active = stored && !stored.closed ? stored : null;
  const [phone, setPhone] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<{ readonly id: string; readonly value: NoticeProgress } | null>(null);
  const phoneValue = phone ?? stored?.phone ?? "";
  const zoneChanged = active !== null && active.zoneKey !== zoneKey;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer = 0;
    let polls = 0;
    const poll = () => {
      polls += 1;
      fetchProgress(active, controller.signal)
        .then((value) => {
          setProgress({ id: active.id, value });
          // Ended elsewhere, or older than 7 days.
          if (value.status === "gone" || value.status === "found") saveOwnNotice({ ...active, closed: true });
          else if (value.status === "sending" && polls < MAX_POLLS) timer = window.setTimeout(poll, POLL_MS);
        })
        .catch(() => undefined);
    };
    poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // Only another notice restarts the check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const digits = normalizePhone(phoneValue);
    if (!digits) { setStatus("Утасны 8 оронтой дугаараа оруулна уу."); return; }
    if (!(Number(draft.count) >= 1)) { setStatus("Дээр малын тоогоо оруулна уу."); return; }
    if (!consent) { setStatus("Доорх зөвшөөрлийг тэмдэглэнэ үү."); return; }
    setBusy(true);
    setStatus("");
    try {
      const { id, token } = await sendNotice({
        consent,
        phone: digits,
        species: draft.species,
        count: Number(draft.count),
        marks: draft.directionNote,
        place: draft.lastSeenPlace.trim() || draft.lastSeenPlaceLabel || "",
        lastSeen: new Date(draft.lastSeenTime).toISOString(),
        origin: estimate.origin,
        centre: { latitude: estimate.centre.latitude, longitude: estimate.centre.longitude },
        rings: estimate.rings.map((ring) => ({ probability: ring.probability, polygon: thinRing(ring.polygon) })),
        replaces: active ? { id: active.id, token: active.token } : undefined,
      });
      saveOwnNotice({ id, token, zoneKey, phone: digits, closed: false });
      setConsent(false);
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Илгээж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };

  const found = async () => {
    if (!active) return;
    setBusy(true);
    setStatus("");
    try {
      await closeOwnNotice(active);
      saveOwnNotice({ ...active, closed: true });
      setStatus("Баярлалаа! Дугаарыг тань устгаж, мэдэгдэл авсан хүмүүст олдсоныг хэллээ.");
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : "Одоо чадсангүй. Дахин оролдоно уу.");
    } finally {
      setBusy(false);
    }
  };

  return <section className="form-card notice-card" aria-labelledby="notice-title">
    <div className="section-title"><span><SpriteIcon name="bell" /></span><div>
      <h2 id="notice-title">Ойролцоох айлуудад мэдэгдэх</h2>
      <p>Энэ бүс, {NOTICE_MARGIN_KM} км хавийн хүмүүсийн утсанд очно</p>
    </div></div>
    {active ? <>
      <p className="notice-card__sent" role="status"><SpriteIcon name="check" />{progressText(progress?.id === active.id ? progress.value : null)}</p>
      <button className="primary-button" type="button" onClick={() => void found()} disabled={busy}><SpriteIcon name="check" />Мал олдсон</button>
    </> : null}
    {!active || zoneChanged ? <form onSubmit={(event) => void send(event)}>
      {zoneChanged ? <p className="notice-card__changed">Хайх бүс өөрчлөгдсөн байна. Шинэ бүсийн айлуудад дахин мэдэгдэж болно.</p> : null}
      <label><span>Таны утас</span><input type="tel" inputMode="tel" autoComplete="tel-national" value={phoneValue} onChange={(event) => { setPhone(event.target.value); setStatus(""); }} placeholder="9911 2233" /></label>
      <label className="check-field"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>Миний дугаар, малын мэдээлэл, хайх бүсийг эдгээр хүнд харуулахыг зөвшөөрч байна</span></label>
      <button className={zoneChanged ? "secondary-button" : "primary-button"} type="submit" disabled={busy}><SpriteIcon name="bell" />{busy ? "Илгээж байна…" : zoneChanged ? "Шинэ бүсээр мэдэгдэх" : "Мэдэгдэл илгээх"}</button>
    </form> : null}
    {status ? <p className="notice-card__status" role="alert">{status}</p> : null}
    <details className="more-info">
      <summary>Хэнд очих, юу хадгалах вэ?</summary>
      <p>Tsag-uur дээр «Ойр хавьд мал алга болсон» мэдэгдлийг асаасан, хадгалсан байршил нь хайх бүс эсвэл түүнээс {NOTICE_MARGIN_KM} км дотор байгаа хүнд очно. Одоо хаана яваа нь хамаагүй, бид хэнийг ч дагаж хянадаггүй. Дугаар, малын мэдээлэл, сүүлд харсан газар, хайх бүс серверт 7 хоног хадгалагдана. «Мал олдсон» дарвал шууд устна. Нэг дугаараас өдөрт 3 удаа илгээж болно.</p>
    </details>
  </section>;
}
