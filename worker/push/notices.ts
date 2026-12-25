// Relative imports (not "@/") so Node's test runner can load this file.
import { NOTICE_TTL_MS, noticeBox, outerRing } from "../../src/features/herder-mode/livestock-notice.ts";
import type { NoticeDetails, NoticeProgress, NoticeView } from "../../src/features/herder-mode/livestock-notice.ts";

const DAY_MS = 24 * 60 * 60 * 1_000;
/** One phone number may send this many notices a day (new zone = new notice). */
export const MAX_NOTICES_PER_PHONE = 3;
/** All herders together; keeps the Free plan's limits safe from abuse. */
export const MAX_NOTICES_PER_DAY = 60;
/** One person gets at most this many of these a day, beside weather alerts. */
export const MAX_NOTICES_PER_PERSON = 3;

export interface NoticeRow {
  readonly id: string;
  readonly token_hash: string;
  readonly exclude_id: string;
  readonly details: string;
  readonly created_at: number;
  readonly closed_at: number | null;
  readonly outcome: "found" | "replaced" | null;
  readonly done_at: number | null;
}

export interface Recipient {
  readonly id: string;
  readonly subscription: { readonly endpoint: string; readonly keys: { readonly p256dh: string; readonly auth: string } };
  readonly points: readonly { readonly latitude: number; readonly longitude: number }[];
}

interface RecipientRow {
  readonly id: string;
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly points: string;
}

/** Stores a notice unless a daily limit is reached; the check and insert are one statement. */
export async function createNotice(db: D1Database, notice: {
  readonly id: string;
  readonly tokenHash: string;
  readonly phoneHash: string;
  readonly excludeId: string;
  readonly details: NoticeDetails;
}, now: number): Promise<"ok" | "phone-limit" | "day-limit"> {
  const row = await db.prepare(
    `INSERT INTO livestock_notices (id, token_hash, phone_hash, exclude_id, details, created_at, expires_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
      WHERE (SELECT count(*) FROM livestock_notices WHERE phone_hash = ?3 AND created_at > ?8) < ?9
        AND (SELECT count(*) FROM livestock_notices WHERE created_at > ?8) < ?10
     RETURNING id`,
  ).bind(notice.id, notice.tokenHash, notice.phoneHash, notice.excludeId, JSON.stringify(notice.details), now,
    now + NOTICE_TTL_MS, now - DAY_MS, MAX_NOTICES_PER_PHONE, MAX_NOTICES_PER_DAY).first();
  if (row) return "ok";
  const mine = await db.prepare("SELECT count(*) AS count FROM livestock_notices WHERE phone_hash = ?1 AND created_at > ?2")
    .bind(notice.phoneHash, now - DAY_MS).first<{ count: number }>();
  return (mine?.count ?? 0) >= MAX_NOTICES_PER_PHONE ? "phone-limit" : "day-limit";
}

export async function readNotice(db: D1Database, id: string, now: number): Promise<NoticeRow | null> {
  return db.prepare("SELECT * FROM livestock_notices WHERE id = ?1 AND expires_at > ?2").bind(id, now).first<NoticeRow>();
}

export function noticeView(row: NoticeRow | null): NoticeView {
  if (!row) return { status: "gone" };
  if (row.closed_at !== null) return { status: row.outcome === "found" ? "found" : "gone" };
  return { status: "open", details: JSON.parse(row.details) as NoticeDetails, createdAt: new Date(row.created_at).toISOString() };
}

export async function noticeProgress(db: D1Database, row: NoticeRow): Promise<NoticeProgress> {
  const sent = await db.prepare("SELECT count(*) AS count FROM livestock_notice_sent WHERE notice_id = ?1")
    .bind(row.id).first<{ count: number }>();
  const open = row.done_at === null ? "sending" as const : "done" as const;
  const status = row.closed_at === null ? open : row.outcome === "found" ? "found" : "gone";
  return { status, sent: sent?.count ?? 0 };
}

/** Closes a notice and wipes the phone and everything else it held. */
export async function closeNotice(db: D1Database, id: string, tokenHash: string, outcome: "found" | "replaced", now: number): Promise<boolean> {
  const row = await db.prepare(
    `UPDATE livestock_notices SET closed_at = ?3, outcome = ?4, details = '{}'
      WHERE id = ?1 AND token_hash = ?2 AND closed_at IS NULL RETURNING id`,
  ).bind(id, tokenHash, now, outcome).first();
  return row !== null;
}

export async function markNoticeDone(db: D1Database, id: string, now: number): Promise<void> {
  await db.prepare("UPDATE livestock_notices SET done_at = ?2 WHERE id = ?1 AND done_at IS NULL").bind(id, now).run();
}

export async function pruneNotices(db: D1Database, now: number): Promise<void> {
  await db.prepare("DELETE FROM livestock_notices WHERE expires_at <= ?1").bind(now).run();
}

const toRecipient = (row: RecipientRow): Recipient => ({
  id: row.id,
  subscription: { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
  points: JSON.parse(row.points) as Recipient["points"],
});

/**
 * Subscribers who want these notices and have a saved place in the box around
 * the zone, after `afterId`. Leaves out the owner, people already told, and
 * people at their daily limit. The caller checks the exact zone.
 */
export async function noticeCandidates(
  db: D1Database,
  row: NoticeRow,
  details: NoticeDetails,
  afterId: string,
  limit: number,
  now: number,
): Promise<Recipient[]> {
  const box = noticeBox(outerRing(details));
  const { results } = await db.prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth,
            (SELECT json_group_array(json_object('latitude', p.latitude, 'longitude', p.longitude))
               FROM push_points p WHERE p.subscription_id = s.id) AS points
       FROM push_subscriptions s
      WHERE s.id > ?1 AND s.expires_at > ?2 AND s.id <> ?3
        AND s.id IN (SELECT subscription_id FROM push_points
                      WHERE latitude BETWEEN ?4 AND ?5 AND longitude BETWEEN ?6 AND ?7)
        AND EXISTS (SELECT 1 FROM json_each(s.types) WHERE value = 'herder-lost-livestock')
        AND NOT EXISTS (SELECT 1 FROM livestock_notice_sent n WHERE n.notice_id = ?8 AND n.subscription_id = s.id)
        AND (SELECT count(*) FROM livestock_notice_sent n WHERE n.subscription_id = s.id AND n.sent_at > ?9) < ?10
      ORDER BY s.id LIMIT ?11`,
  ).bind(afterId, now, row.exclude_id, box.south, box.north, box.west, box.east, row.id, now - DAY_MS, MAX_NOTICES_PER_PERSON, limit)
    .all<RecipientRow>();
  return results.map(toRecipient);
}

/** People already told about this notice, for the "found" message. */
export async function noticeAudience(db: D1Database, id: string, afterId: string, limit: number): Promise<Recipient[]> {
  const { results } = await db.prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth, '[]' AS points
       FROM livestock_notice_sent n JOIN push_subscriptions s ON s.id = n.subscription_id
      WHERE n.notice_id = ?1 AND s.id > ?2 ORDER BY s.id LIMIT ?3`,
  ).bind(id, afterId, limit).all<RecipientRow>();
  return results.map(toRecipient);
}

/** False when this person was already told (a repeated job step). */
export async function claimNotice(db: D1Database, noticeId: string, subscriptionId: string, now: number): Promise<boolean> {
  const row = await db.prepare(
    `INSERT INTO livestock_notice_sent (notice_id, subscription_id, sent_at) VALUES (?1, ?2, ?3)
     ON CONFLICT (notice_id, subscription_id) DO NOTHING RETURNING notice_id`,
  ).bind(noticeId, subscriptionId, now).first();
  return row !== null;
}

export async function releaseNotice(db: D1Database, noticeId: string, subscriptionId: string): Promise<void> {
  await db.prepare("DELETE FROM livestock_notice_sent WHERE notice_id = ?1 AND subscription_id = ?2")
    .bind(noticeId, subscriptionId).run();
}

/** One subscriber who wants these notices, or null. */
export async function noticeRecipient(db: D1Database, id: string, now: number): Promise<Recipient | null> {
  const row = await db.prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth,
            (SELECT json_group_array(json_object('latitude', p.latitude, 'longitude', p.longitude))
               FROM push_points p WHERE p.subscription_id = s.id) AS points
       FROM push_subscriptions s
      WHERE s.id = ?1 AND s.expires_at > ?2
        AND EXISTS (SELECT 1 FROM json_each(s.types) WHERE value = 'herder-lost-livestock')`,
  ).bind(id, now).first<RecipientRow>();
  return row ? toRecipient(row) : null;
}

/** How many notices this person got in the last 24 h. */
export async function noticesToday(db: D1Database, subscriptionId: string, now: number): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS count FROM livestock_notice_sent WHERE subscription_id = ?1 AND sent_at > ?2")
    .bind(subscriptionId, now - DAY_MS).first<{ count: number }>();
  return row?.count ?? 0;
}

/**
 * Searches still going on that this person has not been told about, newest
 * first; not their own. The caller checks the zone.
 */
export async function openNoticesNotSent(db: D1Database, subscriptionId: string, now: number, limit: number): Promise<NoticeRow[]> {
  const { results } = await db.prepare(
    `SELECT * FROM livestock_notices l
      WHERE l.closed_at IS NULL AND l.expires_at > ?2 AND l.exclude_id <> ?1
        AND NOT EXISTS (SELECT 1 FROM livestock_notice_sent n WHERE n.notice_id = l.id AND n.subscription_id = ?1)
      ORDER BY l.created_at DESC LIMIT ?3`,
  ).bind(subscriptionId, now, limit).all<NoticeRow>();
  return results;
}

/** Searches still going on that this person was told about, newest first. */
export async function openNoticesSentTo(db: D1Database, subscriptionId: string, now: number, limit: number): Promise<{ id: string; createdAt: string }[]> {
  const { results } = await db.prepare(
    `SELECT l.id, l.created_at FROM livestock_notice_sent n JOIN livestock_notices l ON l.id = n.notice_id
      WHERE n.subscription_id = ?1 AND l.closed_at IS NULL AND l.expires_at > ?2
      ORDER BY l.created_at DESC LIMIT ?3`,
  ).bind(subscriptionId, now, limit).all<{ id: string; created_at: number }>();
  return results.map((row) => ({ id: row.id, createdAt: new Date(row.created_at).toISOString() }));
}
