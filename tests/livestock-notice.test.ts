import assert from "node:assert/strict";
import test from "node:test";

import { parseSubscribeRequest } from "../src/features/alerts/push-subscription.ts";
import {
  distanceToZoneKm,
  lostPushMessage,
  nearestPoint,
  normalizePhone,
  parseNoticeDetails,
  thinRing,
  whereFromMn,
} from "../src/features/herder-mode/livestock-notice.ts";
import type { NoticeDetails } from "../src/features/herder-mode/livestock-notice.ts";
import { runCatchUp, runNoticeStep } from "../worker/jobs/notices.ts";
import type { NoticeStep, SendPush } from "../worker/jobs/notices.ts";
import { closeNotice, createNotice, noticeProgress, noticeView, openNoticesSentTo, pruneNotices, readNotice } from "../worker/push/notices.ts";
import { saveSubscription } from "../worker/push/store.ts";

import { memoryD1 } from "./memory-d1.ts";

const NOW = Date.parse("2026-12-21T12:00:00Z");
const DAY = 24 * 60 * 60 * 1_000;
const KEYS = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };

// About 15 km east-west by 11 km north-south, east of the sighting.
const ZONE = [[102.0, 47.75], [102.2, 47.75], [102.2, 47.85], [102.0, 47.85]] as const;
const REQUEST = {
  consent: true, phone: "+976 9911-2233", species: "Адуу", count: 12, marks: "Зүүн гуянд тамгатай", place: "Туулын хөвөө",
  lastSeen: "2026-12-20T06:00:00Z",
  origin: { latitude: 47.8, longitude: 102.0 }, centre: { latitude: 47.8, longitude: 102.1 },
  rings: [{ probability: 0.95, polygon: ZONE }],
};

function details(change: Record<string, unknown> = {}): NoticeDetails {
  const parsed = parseNoticeDetails({ ...REQUEST, ...change }, NOW);
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  return parsed;
}

test("distance to the zone is 0 inside and in km outside", () => {
  assert.equal(distanceToZoneKm({ latitude: 47.8, longitude: 102.1 }, ZONE), 0);
  assert.ok(Math.abs(distanceToZoneKm({ latitude: 47.9, longitude: 102.1 }, ZONE) - 5.57) < 0.05);
  assert.ok(Math.abs(distanceToZoneKm({ latitude: 47.8, longitude: 102.3 }, ZONE) - 7.48) < 0.05);
  // Any starting corner and either direction give the same answer.
  assert.equal(distanceToZoneKm({ latitude: 47.8, longitude: 102.1 }, [...ZONE].reverse()), 0);
});

test("people within 5 km of the zone are near; the nearest saved place counts", () => {
  const near = { latitude: 47.88, longitude: 102.1 };
  assert.equal(nearestPoint([{ latitude: 49, longitude: 106 }, near], ZONE), near);
  assert.equal(nearestPoint([{ latitude: 47.9, longitude: 102.1 }], ZONE), null);
});

test("the message says where to look from the reader's own place", () => {
  assert.equal(whereFromMn({ latitude: 47.8, longitude: 101.97 }, REQUEST.centre), "Танаас ~10 км зүүн зүгт");
  assert.equal(whereFromMn({ latitude: 47.8, longitude: 102.11 }, REQUEST.centre), "Танай хавьд");
  const message = lostPushMessage("a".repeat(32), details(), { latitude: 47.8, longitude: 101.97 });
  assert.equal(message.title, "Алга болсон мал: 12 адуу");
  assert.match(message.body, /зүүн зүгт байж магадгүй \(тооцоо\)/);
  assert.match(message.body, /99112233/);
  assert.equal(message.url, `/herder#lost=${"a".repeat(32)}`);
});

test("only valid requests are accepted", () => {
  assert.equal(normalizePhone("976 88112233"), "88112233");
  assert.equal(normalizePhone("12345678"), null);
  assert.equal(normalizePhone("9911223"), null);
  const refused = (change: Record<string, unknown>) => "error" in parseNoticeDetails({ ...REQUEST, ...change }, NOW);
  assert.ok(refused({ consent: false }));
  assert.ok(refused({ phone: "abc" }));
  assert.ok(refused({ species: "Луу" }));
  assert.ok(refused({ count: 0 }));
  assert.ok(refused({ lastSeen: "2026-12-10T06:00:00Z" }));
  assert.ok(refused({ marks: "https://example.com ор" }));
  assert.ok(refused({ rings: [] }));
  assert.ok(refused({ origin: { latitude: 35, longitude: 102 } }));
  // A zone that covers the country would notify everyone.
  assert.ok(refused({ rings: [{ probability: 0.95, polygon: [[88, 42], [120, 42], [120, 52], [88, 52]] }] }));
  assert.equal(details({ marks: "хар\n\n105 руу залга" }).marks, "хар 105 руу залга");
  const long = Array.from({ length: 500 }, (_, index) => [102 + Math.cos(index / 80) / 10, 47.8 + Math.sin(index / 80) / 10] as const);
  assert.equal(thinRing(long).length, 40);
});

async function subscribe(db: D1Database, name: string, latitude: number, longitude: number, types = ["herder-lost-livestock"]): Promise<string> {
  const record = parseSubscribeRequest({ subscription: { endpoint: `https://push.test/${name}`, keys: KEYS }, points: [{ latitude, longitude }], types });
  assert.ok(!("error" in record));
  await saveSubscription(db, record, NOW);
  return record.id;
}

const ID = "1".repeat(32);
const create = (db: D1Database, id = ID, excludeId = "", phoneHash = "p", now = NOW) =>
  createNotice(db, { id, tokenHash: "t", phoneHash, excludeId, details: details() }, now);

/** Runs every step at once and returns who was sent what. */
async function deliver(db: D1Database, kind: NoticeStep["kind"] = "lost", id = ID, send?: SendPush, now = NOW) {
  const told: { endpoint: string; title: string }[] = [];
  let step: NoticeStep | null = { id, kind, after: "", pass: 1, failed: 0 };
  let steps = 0;
  while (step) {
    const { next }: Awaited<ReturnType<typeof runNoticeStep>> = await runNoticeStep(db, step, async (person, message) => {
      const result = send ? await send(person, message) : { ok: true as const, status: 201 };
      if (result.ok) told.push({ endpoint: person.subscription.endpoint, title: (message as { title: string }).title });
      return result;
    }, now);
    step = next;
    steps += 1;
    assert.ok(steps < 50, "steps end");
  }
  return { told, steps, names: told.map(({ endpoint }) => endpoint.split("/").at(-1)).sort() };
}

test("only subscribers near the zone who asked for it are told, once, and not the owner", async () => {
  const db = memoryD1();
  await subscribe(db, "inside", 47.8, 102.1);
  await subscribe(db, "margin", 47.8, 102.25);
  await subscribe(db, "far", 47.8, 102.5);
  await subscribe(db, "weather-only", 47.8, 102.1, ["herder-cold"]);
  const owner = await subscribe(db, "owner", 47.8, 102.0);
  assert.equal(await create(db, ID, owner), "ok");
  assert.deepEqual((await deliver(db)).names, ["inside", "margin"]);
  assert.deepEqual((await deliver(db)).names, []);
  assert.deepEqual(await noticeProgress(db, (await readNotice(db, ID, NOW))!), { status: "done", sent: 2 });
});

test("many people are told in small steps", async () => {
  const db = memoryD1();
  for (let index = 0; index < 57; index += 1) await subscribe(db, `n${index}`, 47.8, 102.1);
  await create(db);
  const { told, steps } = await deliver(db);
  assert.equal(told.length, 57);
  assert.equal(new Set(told.map(({ endpoint }) => endpoint)).size, 57);
  assert.ok(steps >= 12, "at most 5 pushes per step");
});

test("a temporary failure is retried later; a dead subscription is removed", async () => {
  const db = memoryD1();
  await subscribe(db, "slow", 47.8, 102.1);
  await subscribe(db, "gone", 47.8, 102.1);
  await create(db);
  let slowTries = 0;
  const { names } = await deliver(db, "lost", ID, async (person) => {
    if (person.subscription.endpoint.endsWith("gone")) return { ok: false, status: 410, gone: true };
    slowTries += 1;
    return slowTries === 1 ? { ok: false, status: 503, gone: false } : { ok: true, status: 201 };
  });
  assert.deepEqual(names, ["slow"]);
  assert.equal(slowTries, 2);
  assert.equal((await noticeProgress(db, (await readNotice(db, ID, NOW))!)).sent, 1);
});

test("found: details are wiped and the same people hear it; only the owner can do it", async () => {
  const db = memoryD1();
  await subscribe(db, "inside", 47.8, 102.1);
  await create(db);
  await deliver(db);
  await subscribe(db, "later", 47.8, 102.1);
  assert.equal(await closeNotice(db, ID, "wrong", "found", NOW), false);
  assert.equal(noticeView(await readNotice(db, ID, NOW)).status, "open");
  assert.equal(await closeNotice(db, ID, "t", "found", NOW), true);
  const row = await readNotice(db, ID, NOW);
  assert.equal(row!.details, "{}");
  assert.deepEqual(noticeView(row), { status: "found" });
  const { names, told } = await deliver(db, "found");
  assert.deepEqual(names, ["inside"]);
  assert.equal(told[0]!.title, "Мал олдлоо");
  assert.deepEqual((await deliver(db)).names, [], "a closed notice is not sent on");
});

test("daily limits hold per phone and per person; old notices are deleted", async () => {
  const db = memoryD1();
  await subscribe(db, "inside", 47.8, 102.1);
  const id = (digit: number) => String(digit).repeat(32);
  for (const digit of [1, 2, 3]) {
    assert.equal(await create(db, id(digit)), "ok");
    assert.deepEqual((await deliver(db, "lost", id(digit))).names, ["inside"]);
  }
  assert.equal(await create(db, id(4)), "phone-limit");
  assert.equal(await create(db, id(5), "", "other phone"), "ok");
  assert.deepEqual((await deliver(db, "lost", id(5))).names, [], "three a day per person");
  assert.equal(await create(db, id(6), "", "p", NOW + DAY + 1), "ok");
  assert.equal(await readNotice(db, id(1), NOW + 7 * DAY), null);
  await pruneNotices(db, NOW + 7 * DAY);
  assert.notEqual(await readNotice(db, id(6), NOW + 7 * DAY), null);
});

test("someone who turns notices on after a search started still hears about it, once", async () => {
  const db = memoryD1();
  const owner = await subscribe(db, "owner", 47.8, 102.0);
  assert.equal(await create(db, ID, owner), "ok");
  assert.deepEqual((await deliver(db)).names, []);
  // A neighbour and a far herder turn notices on afterwards.
  const late = await subscribe(db, "late", 47.8, 102.1);
  const far = await subscribe(db, "far", 47.8, 103.5);
  const told: string[] = [];
  const send: SendPush = async (person, message) => {
    told.push(`${person.subscription.endpoint.split("/").at(-1)}: ${(message as { title: string }).title}`);
    return { ok: true, status: 201 };
  };
  assert.equal(await runCatchUp(db, late, send, NOW + 60_000), 1);
  assert.equal(await runCatchUp(db, far, send, NOW + 60_000), 0);
  assert.equal(await runCatchUp(db, owner, send, NOW + 60_000), 0);
  assert.equal(await runCatchUp(db, late, send, NOW + 120_000), 0);
  assert.deepEqual(told, ["late: Алга болсон мал: 12 адуу"]);
  // The feed lists it until the animals are found.
  assert.deepEqual((await openNoticesSentTo(db, late, NOW + 120_000, 5)).map((item) => item.id), [ID]);
  assert.equal(await closeNotice(db, ID, "t", "found", NOW + 180_000), true);
  assert.deepEqual(await openNoticesSentTo(db, late, NOW + 180_000, 5), []);
  // A found search is never sent to someone new.
  const later = await subscribe(db, "later", 47.8, 102.1);
  assert.equal(await runCatchUp(db, later, send, NOW + 240_000), 0);
});

test("catch-up keeps the daily limit and retries a failed push next time", async () => {
  const db = memoryD1();
  for (const [index, id] of ["2", "3", "4", "5"].entries()) {
    assert.equal(await createNotice(db, { id: id.repeat(32), tokenHash: "t", phoneHash: `p${index}`, excludeId: "", details: details() }, NOW + index), "ok");
  }
  const late = await subscribe(db, "late", 47.8, 102.1);
  assert.equal(await runCatchUp(db, late, async () => ({ ok: false, status: 500, gone: false }), NOW + 10), 0);
  assert.equal(await runCatchUp(db, late, async () => ({ ok: true, status: 201 }), NOW + 20), 3);
  assert.equal(await runCatchUp(db, late, async () => ({ ok: true, status: 201 }), NOW + 30), 0);
});
