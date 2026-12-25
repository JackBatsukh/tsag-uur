// Relative imports (not "@/") so Node's test runner can load this file.
import { foundPushMessage, lostPushMessage, nearestPoint, outerRing } from "../../src/features/herder-mode/livestock-notice.ts";
import type { NoticeDetails } from "../../src/features/herder-mode/livestock-notice.ts";
import {
  claimNotice,
  MAX_NOTICES_PER_PERSON,
  markNoticeDone,
  noticeAudience,
  noticeCandidates,
  noticeRecipient,
  noticesToday,
  openNoticesNotSent,
  readNotice,
  releaseNotice,
} from "../push/notices.ts";
import type { Recipient } from "../push/notices.ts";
import { deleteSubscription } from "../push/store.ts";
import type { PushResult } from "../push/webpush.ts";

/** Same budget as weather alerts: ~1 ms CPU per push, 10 ms per step. */
const PUSHES_PER_STEP = 5;
/** People read per step; the zone check itself is cheap. */
const CANDIDATES_PER_STEP = 40;
/** Later passes retry people whose push service failed for a moment. */
const MAX_PASSES = 3;
const NEXT_PASS_MS = 5 * 60 * 1_000;

export interface NoticeStep {
  readonly id: string;
  readonly kind: "lost" | "found";
  readonly after: string;
  readonly pass: number;
  /** Temporary failures in this pass so far. */
  readonly failed: number;
}

export type SendPush = (recipient: Recipient, message: unknown) => Promise<PushResult>;

export interface NoticeStepResult {
  readonly sent: number;
  readonly next: (NoticeStep & { readonly delayMs: number }) | null;
}

/** Tells the next few people; returns the following step, if any. */
export async function runNoticeStep(db: D1Database, step: NoticeStep, send: SendPush, now: number): Promise<NoticeStepResult> {
  const row = await readNotice(db, step.id, now);
  if (!row) return { sent: 0, next: null };
  const attempt = async (recipient: Recipient, message: unknown): Promise<PushResult> => {
    try {
      return await send(recipient, message);
    } catch {
      return { ok: false, status: 0, gone: false };
    }
  };

  if (step.kind === "found") {
    const people = await noticeAudience(db, step.id, step.after, PUSHES_PER_STEP);
    let sent = 0;
    for (const person of people) {
      const result = await attempt(person, foundPushMessage(step.id));
      if (result.ok) sent += 1;
      else if (result.gone) await deleteSubscription(db, person.id);
    }
    return { sent, next: people.length === PUSHES_PER_STEP ? { ...step, after: people.at(-1)!.id, delayMs: 0 } : null };
  }

  // Found or replaced meanwhile: stop at once.
  if (row.closed_at !== null) return { sent: 0, next: null };
  const details = JSON.parse(row.details) as NoticeDetails;
  const zone = outerRing(details);
  const people = await noticeCandidates(db, row, details, step.after, CANDIDATES_PER_STEP, now);
  let reachedEnd = people.length < CANDIDATES_PER_STEP;
  let { after, failed } = step;
  let sent = 0;
  let pushes = 0;
  for (const person of people) {
    if (pushes === PUSHES_PER_STEP) {
      reachedEnd = false;
      break;
    }
    after = person.id;
    const point = nearestPoint(person.points, zone);
    if (!point || !await claimNotice(db, step.id, person.id, now)) continue;
    pushes += 1;
    const result = await attempt(person, lostPushMessage(step.id, details, point));
    if (result.ok) {
      sent += 1;
    } else if (result.gone) {
      await deleteSubscription(db, person.id);
    } else {
      await releaseNotice(db, step.id, person.id);
      failed += 1;
    }
  }
  if (!reachedEnd) return { sent, next: { ...step, after, failed, delayMs: 0 } };
  if (failed > 0 && step.pass < MAX_PASSES) {
    return { sent, next: { ...step, after: "", failed: 0, pass: step.pass + 1, delayMs: NEXT_PASS_MS } };
  }
  // Only now: "sent to nobody" must not be shown while a retry is waiting.
  await markNoticeDone(db, step.id, now);
  return { sent, next: null };
}

/** Open searches read per catch-up; at most 60 start a day, most far away. */
const CATCH_UP_SCAN = 25;

/**
 * Someone turned notices on (or moved camp) after a search near them had
 * started: tell them about the searches still going on near their place, the
 * newest first, within the same daily limit. Repeating it sends nothing twice.
 */
export async function runCatchUp(db: D1Database, subscriptionId: string, send: SendPush, now: number): Promise<number> {
  const person = await noticeRecipient(db, subscriptionId, now);
  if (!person) return 0;
  let room = Math.min(PUSHES_PER_STEP, MAX_NOTICES_PER_PERSON - await noticesToday(db, subscriptionId, now));
  if (room <= 0) return 0;
  let sent = 0;
  for (const row of await openNoticesNotSent(db, subscriptionId, now, CATCH_UP_SCAN)) {
    if (room === 0) break;
    const details = JSON.parse(row.details) as NoticeDetails;
    const point = nearestPoint(person.points, outerRing(details));
    if (!point || !await claimNotice(db, row.id, person.id, now)) continue;
    room -= 1;
    let result: PushResult;
    try {
      result = await send(person, lostPushMessage(row.id, details, point));
    } catch {
      result = { ok: false, status: 0, gone: false };
    }
    if (result.ok) {
      sent += 1;
    } else if (result.gone) {
      await deleteSubscription(db, person.id);
      break;
    } else {
      // The next visit (subscription renewal) tries again.
      await releaseNotice(db, row.id, person.id);
    }
  }
  return sent;
}
