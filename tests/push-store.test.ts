import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { parseSubscribeRequest } from "../src/features/alerts/push-subscription.ts";
import type { PushRecord } from "../src/features/alerts/push-subscription.ts";
import {
  activePoints,
  claimAlerts,
  countSend,
  deleteSubscription,
  pruneExpired,
  releaseAlerts,
  saveSubscription,
  subscriptionPage,
} from "../worker/push/store.ts";

/**
 * The D1 calls in worker/push/store.ts, run against the real migration on
 * Node's built-in SQLite (D1 is SQLite) through a minimal D1-shaped adapter.
 */
type Value = string | number | null;

class Statement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: Value[];
  constructor(db: DatabaseSync, sql: string, params: Value[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params: Value[]) {
    return new Statement(this.db, this.sql, params);
  }
  async all<Row>() {
    return { results: this.rows() as Row[] };
  }
  async first<Row>() {
    return (this.rows()[0] ?? null) as Row | null;
  }
  async run() {
    this.rows();
    return { success: true };
  }
  rows(): unknown[] {
    // D1 binds numbered "?N" positionally; node:sqlite treats them as names.
    const ordered: Value[] = [];
    const sql = this.sql.replace(/\?(\d+)/g, (_, index: string) => {
      ordered.push(this.params[Number(index) - 1] ?? null);
      return "?";
    });
    return this.db.prepare(sql).all(...(ordered.length ? ordered : this.params)).map((row) => ({ ...row }));
  }
}

function d1(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(path.join(import.meta.dirname, "..", "migrations", "0001_push.sql"), "utf8"));
  return {
    prepare: (sql: string) => new Statement(db, sql),
    batch: async (statements: Statement[]) => {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => ({ results: statement.rows() }));
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

const KEYS = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const HOUR = 60 * 60 * 1_000;

function record(endpoint: string, points: { latitude: number; longitude: number; label?: string }[], types = ["road-snow"]): PushRecord {
  const parsed = parseSubscribeRequest({ subscription: { endpoint, keys: KEYS }, points, types });
  assert.ok(!("error" in parsed));
  return parsed;
}

test("a saved subscription reads back with its ordered points; renewing replaces the points", async () => {
  const db = d1();
  const first = record("https://push.test/a", [{ latitude: 47.9, longitude: 106.9, label: "Улаанбаатар" }, { latitude: 46, longitude: 100 }]);
  await saveSubscription(db, first, 1_000);
  let [stored] = await subscriptionPage(db, "", 10, 2_000);
  assert.deepEqual(stored!.points, first.points);
  assert.deepEqual(stored!.types, ["road-snow"]);
  assert.equal(stored!.subscription.endpoint, "https://push.test/a");

  await saveSubscription(db, record("https://push.test/a", [{ latitude: 49, longitude: 105 }], ["herder-cold"]), 3_000);
  [stored] = await subscriptionPage(db, "", 10, 4_000);
  assert.deepEqual(stored!.points, [{ latitude: 49, longitude: 105, label: "" }]);
  assert.deepEqual(stored!.types, ["herder-cold"]);
});

test("pages follow id order; expired subscriptions are skipped and pruned with everything they own", async () => {
  const db = d1();
  const records = ["a", "b", "c"].map((name) => record(`https://push.test/${name}`, [{ latitude: 47.9, longitude: 106.9 }]));
  for (const item of records) await saveSubscription(db, item, 0);
  const ids = records.map((item) => item.id).sort();
  const firstPage = await subscriptionPage(db, "", 2, 1_000);
  assert.deepEqual(firstPage.map((item) => item.id), ids.slice(0, 2));
  assert.deepEqual((await subscriptionPage(db, ids[1]!, 2, 1_000)).map((item) => item.id), ids.slice(2));
  assert.deepEqual(await activePoints(db, 1_000), [{ latitude: 47.9, longitude: 106.9 }]);

  await claimAlerts(db, ids[0]!, ["k"], 1_000, 36 * HOUR);
  const afterExpiry = 91 * 24 * HOUR;
  assert.deepEqual(await subscriptionPage(db, "", 10, afterExpiry), []);
  await pruneExpired(db, afterExpiry, 36 * HOUR);
  assert.deepEqual(await activePoints(db, 0), []);
});

test("an alert is claimed once per 36 h; a released claim can be taken again", async () => {
  const db = d1();
  const item = record("https://push.test/a", [{ latitude: 47.9, longitude: 106.9 }]);
  await saveSubscription(db, item, 0);
  const window = 36 * HOUR;
  assert.deepEqual([...await claimAlerts(db, item.id, ["x", "y"], 0, window)].sort(), ["x", "y"]);
  assert.deepEqual([...await claimAlerts(db, item.id, ["x", "z"], HOUR, window)], ["z"]);
  await releaseAlerts(db, item.id, ["x"]);
  assert.deepEqual([...await claimAlerts(db, item.id, ["x"], 2 * HOUR, window)], ["x"]);
  assert.deepEqual([...await claimAlerts(db, item.id, ["y"], 37 * HOUR, window)], ["y"]);
});

test("the daily counter counts within 24 h and restarts after; delete cascades", async () => {
  const db = d1();
  const item = record("https://push.test/a", [{ latitude: 47.9, longitude: 106.9 }]);
  await saveSubscription(db, item, 0);
  const counts = [];
  for (const at of [0, HOUR, 2 * HOUR, 3 * HOUR, 4 * HOUR, 24 * HOUR]) counts.push(await countSend(db, item.id, at));
  assert.deepEqual(counts, [1, 2, 3, 4, 5, 1]);
  await claimAlerts(db, item.id, ["x"], 0, HOUR);
  await deleteSubscription(db, item.id);
  assert.deepEqual(await subscriptionPage(db, "", 10, 0), []);
  assert.deepEqual([...await claimAlerts(db, item.id, ["x"], 0, HOUR).catch(() => new Set(["fk-refused"]))], ["fk-refused"]);
});
