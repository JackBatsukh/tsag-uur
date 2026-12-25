import { DurableObject } from "cloudflare:workers";

import { errorMessage, log } from "../http";
import { FIRMS_KV_KEY, FIRMS_PRODUCTS, fetchFirmsPart, mergeFirms } from "../jobs/firms";
import type { FirmsPart, FirmsSnapshot } from "../jobs/firms";
import { assembleGrid, fetchGridPart, GRID_BATCHES, GRID_OBJECT_KEY, UpstreamBusy } from "../jobs/grid";
import type { GridPart } from "../jobs/grid";
import { gridRefreshDue } from "../jobs/grid-schedule";
import { buildHeroSnapshot, HERO_KV_KEY } from "../jobs/hero";
import { runCatchUp, runNoticeStep } from "../jobs/notices";
import type { NoticeStep } from "../jobs/notices";
import { pruneNotices } from "../push/notices";
import { sendWebPush } from "../push/webpush";
import { pruneExpired, vapidKeys } from "../push/store";
import { liveHub } from "./live-hub";

/**
 * Background work for the whole app, one instance ("main"). The cron
 * trigger only enqueues a cycle; each task then runs in its own alarm
 * invocation, so every step stays small (Free plan: 10 ms CPU and 50
 * external subrequests per invocation). Tasks are persisted in this
 * object's SQLite storage, so a cycle survives restarts and evictions.
 *
 *   hero                 Ulaanbaatar forecast + rendered hero -> KV
 *   grid:0..N, assemble  GFS grid batches -> one payload -> R2, live hint
 *   firms:0..2, merge    NASA FIRMS products -> KV (when a key is set)
 *   push:prune           drop expired subscriptions and finished notices (D1)
 *   notice:*             a missing-livestock notice -> Web Push, 5 people per step
 *   catchup:<sub>        someone just turned notices on -> searches already going on near them
 */
export type Pipeline = "hero" | "grid" | "firms" | "push";

/** The sent log of the removed weather alerts; old rows are dropped with it. */
const SENT_LOG_MS = 36 * 60 * 60 * 1_000;

const MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 30_000;
/** A pipeline asked for by a request (data missing) runs at most this often. */
const KICK_INTERVAL_MS = 5 * 60 * 1_000;

type TaskRow = {
  readonly id: number;
  readonly name: string;
  readonly payload: string;
  readonly attempts: number;
};

export interface TaskStatus {
  readonly task: string;
  readonly lastOk: number | null;
  readonly lastError: string | null;
  readonly lastErrorAt: number | null;
  readonly runs: number;
  readonly failures: number;
}

/** Steps of one kind share a status row: grid:3 -> grid:batch. */
function statusNameOf(task: string): string {
  if (/^grid:\d+$/.test(task)) return "grid:batch";
  if (/^firms:\d+$/.test(task)) return "firms:product";
  if (task.startsWith("notice:")) return "notice:send";
  if (task.startsWith("catchup:")) return "notice:catchup";
  return task;
}

export class JobRunner extends DurableObject<Env> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        payload TEXT NOT NULL DEFAULT '{}',
        attempts INTEGER NOT NULL DEFAULT 0,
        run_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS blobs (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS status (
        task TEXT PRIMARY KEY,
        last_ok INTEGER,
        last_error TEXT,
        last_error_at INTEGER,
        runs INTEGER NOT NULL DEFAULT 0,
        failures INTEGER NOT NULL DEFAULT 0
      );
    `);
    // Weather alert pushes were removed; forget their queued steps and status.
    this.sql.exec("DELETE FROM tasks WHERE name LIKE 'alerts:%'");
    this.sql.exec("DELETE FROM status WHERE task LIKE 'alerts:%'");
    this.sql.exec("DELETE FROM blobs WHERE key LIKE 'alerts:%'");
  }

  /* ---------------- queue ---------------- */

  private enqueue(name: string, payload: unknown = {}, runAt = Date.now()): void {
    this.sql.exec("INSERT OR IGNORE INTO tasks (name, payload, run_at) VALUES (?, ?, ?)", name, JSON.stringify(payload), runAt);
  }

  private enqueuePipeline(pipeline: Pipeline): void {
    if (pipeline === "hero") this.enqueue("hero");
    if (pipeline === "grid") {
      // Cron ticks and page-view kicks both pass here, so neither can spend
      // Open-Meteo's daily allowance faster than the schedule permits.
      const now = Date.now();
      if (!gridRefreshDue(now, this.lastOk("grid:assemble"), Number(this.getBlob("grid:lastAttempt")) || null)) return;
      this.setBlob("grid:lastAttempt", String(now));
      for (let batch = 0; batch < GRID_BATCHES; batch += 1) this.enqueue(`grid:${batch}`, { batch });
      this.enqueue("grid:assemble");
    }
    if (pipeline === "firms" && this.env.NASA_FIRMS_MAP_KEY?.trim()) {
      FIRMS_PRODUCTS.forEach((product, index) => this.enqueue(`firms:${index}`, { index, product }));
      this.enqueue("firms:merge");
    }
    if (pipeline === "push" && vapidKeys(this.env)) this.enqueue("push:prune");
  }

  private async wake(): Promise<void> {
    const next = this.sql.exec<{ run_at: number }>("SELECT run_at FROM tasks ORDER BY run_at, id LIMIT 1").toArray()[0];
    if (!next) return;
    const current = await this.ctx.storage.getAlarm();
    const at = Math.max(next.run_at, Date.now());
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  /** Called by the cron trigger every 15 minutes; the grid runs only when due (3 h). */
  async runCycle(): Promise<void> {
    for (const pipeline of ["hero", "grid", "firms", "push"] as const) this.enqueuePipeline(pipeline);
    await this.wake();
  }

  /** A request found data missing or old; refresh soon, but not repeatedly. */
  async kick(pipeline: Pipeline): Promise<void> {
    const key = `kick:${pipeline}`;
    const last = Number(this.getBlob(key) ?? 0);
    if (Date.now() - last < KICK_INTERVAL_MS) return;
    this.setBlob(key, String(Date.now()));
    this.enqueuePipeline(pipeline);
    await this.wake();
  }

  /** Tells people near a missing-livestock zone, or that the animals were found. */
  async sendNotice(id: string, kind: NoticeStep["kind"]): Promise<void> {
    this.enqueueNotice({ id, kind, after: "", pass: 1, failed: 0 }, 0);
    await this.wake();
  }

  /** Searches already going on near someone who just turned notices on. */
  async catchUp(subscriptionId: string): Promise<void> {
    this.enqueue(`catchup:${subscriptionId}`, { subscriptionId });
    await this.wake();
  }

  private enqueueNotice(step: NoticeStep, delayMs: number): void {
    this.enqueue(`notice:${step.kind}:${step.id}:${step.pass}:${step.after}`, step, Date.now() + delayMs);
  }

  async status(): Promise<{ readonly pending: number; readonly tasks: readonly TaskStatus[] }> {
    const pending = this.sql.exec<{ count: number }>("SELECT count(*) AS count FROM tasks").one().count;
    const tasks = this.sql.exec<{ task: string; last_ok: number | null; last_error: string | null; last_error_at: number | null; runs: number; failures: number }>(
      "SELECT * FROM status ORDER BY task",
    ).toArray().map((row) => ({
      task: row.task,
      lastOk: row.last_ok,
      lastError: row.last_error,
      lastErrorAt: row.last_error_at,
      runs: row.runs,
      failures: row.failures,
    }));
    return { pending, tasks };
  }

  async alarm(): Promise<void> {
    const task = this.sql.exec<TaskRow>(
      "SELECT id, name, payload, attempts FROM tasks WHERE run_at <= ? ORDER BY run_at, id LIMIT 1",
      Date.now(),
    ).toArray()[0];
    if (task) await this.runTask(task);
    await this.wake();
  }

  private async runTask(task: TaskRow): Promise<void> {
    const started = Date.now();
    const statusName = statusNameOf(task.name);
    try {
      const detail = await this.execute(task.name, JSON.parse(task.payload) as Record<string, unknown>);
      this.sql.exec("DELETE FROM tasks WHERE id = ?", task.id);
      this.sql.exec(
        `INSERT INTO status (task, last_ok, runs) VALUES (?, ?, 1)
         ON CONFLICT (task) DO UPDATE SET last_ok = excluded.last_ok, runs = status.runs + 1`,
        statusName, Date.now(),
      );
      log("info", "job.ok", { task: task.name, ms: Date.now() - started, ...detail });
    } catch (error) {
      const message = errorMessage(error);
      const attempts = task.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        this.sql.exec("DELETE FROM tasks WHERE id = ?", task.id);
      } else {
        const delay = error instanceof UpstreamBusy ? 2 * RETRY_BASE_MS : RETRY_BASE_MS * 2 ** task.attempts;
        this.sql.exec("UPDATE tasks SET attempts = ?, run_at = ? WHERE id = ?", attempts, Date.now() + delay, task.id);
      }
      this.sql.exec(
        `INSERT INTO status (task, last_error, last_error_at, runs, failures) VALUES (?, ?, ?, 1, 1)
         ON CONFLICT (task) DO UPDATE SET last_error = excluded.last_error, last_error_at = excluded.last_error_at,
           runs = status.runs + 1, failures = status.failures + 1`,
        statusName, message.slice(0, 300), Date.now(),
      );
      log(attempts >= MAX_ATTEMPTS ? "error" : "warn", "job.failed", { task: task.name, attempts, error: message });
    }
  }

  /* ---------------- tasks ---------------- */

  private lastOk(task: string): number | null {
    return this.sql.exec<{ last_ok: number | null }>("SELECT last_ok FROM status WHERE task = ?", task).toArray()[0]?.last_ok ?? null;
  }

  private getBlob(key: string): string | null {
    return this.sql.exec<{ value: string }>("SELECT value FROM blobs WHERE key = ?", key).toArray()[0]?.value ?? null;
  }

  private setBlob(key: string, value: string): void {
    this.sql.exec("INSERT INTO blobs (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }

  private deleteBlobs(prefix: string): void {
    this.sql.exec("DELETE FROM blobs WHERE key >= ? AND key < ?", prefix, `${prefix}￿`);
  }

  private blobsWithPrefix(prefix: string): string[] {
    return this.sql.exec<{ value: string }>(
      "SELECT value FROM blobs WHERE key >= ? AND key < ? ORDER BY key", prefix, `${prefix}￿`,
    ).toArray().map((row) => row.value);
  }

  private async execute(name: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const now = Date.now();

    if (name === "hero") {
      const snapshot = await buildHeroSnapshot();
      await this.env.WEATHER_KV.put(HERO_KV_KEY, JSON.stringify(snapshot));
      return {};
    }

    if (name.startsWith("grid:") && name !== "grid:assemble") {
      const part = await fetchGridPart(Number(payload.batch), now);
      this.setBlob(`grid:part:${String(part.batch).padStart(2, "0")}`, JSON.stringify(part));
      return { batch: part.batch };
    }

    if (name === "grid:assemble") {
      const parts = this.blobsWithPrefix("grid:part:").map((value) => JSON.parse(value) as GridPart);
      const payloadJson = assembleGrid(parts, new Date(now).toISOString());
      const body = JSON.stringify(payloadJson);
      const datasetId = payloadJson.metadata.datasetId;
      await this.env.PRODUCTS.put(GRID_OBJECT_KEY, body, {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
        customMetadata: { generatedAt: payloadJson.metadata.generatedAt, datasetId },
      });
      this.deleteBlobs("grid:part:");
      const changed = this.getBlob("grid:datasetId") !== datasetId;
      this.setBlob("grid:datasetId", datasetId);
      let notified = 0;
      if (changed) {
        try {
          notified = await liveHub(this.env).broadcast({ type: "grid-updated", datasetId });
        } catch (error) {
          // The grid is published; the live hint is best effort.
          log("warn", "live.broadcast_failed", { error: errorMessage(error) });
        }
      }
      return { bytes: body.length, datasetId, notified };
    }

    if (name.startsWith("firms:") && name !== "firms:merge") {
      const mapKey = this.env.NASA_FIRMS_MAP_KEY?.trim();
      if (!mapKey) return { skipped: true };
      const part = await fetchFirmsPart(mapKey, String(payload.product));
      this.setBlob(`firms:part:${String(payload.index)}`, JSON.stringify(part));
      return { ok: part.ok };
    }

    if (name === "firms:merge") {
      const parts = this.blobsWithPrefix("firms:part:").map((value) => JSON.parse(value) as FirmsPart);
      this.deleteBlobs("firms:part:");
      const merged = mergeFirms(parts);
      const keyProblem = parts.some((part) => !part.ok && part.keyProblem);
      if (merged) {
        await this.env.WEATHER_KV.put(FIRMS_KV_KEY, JSON.stringify({ payload: merged, storedAt: now } satisfies FirmsSnapshot));
        return { hotspots: merged.hotspots.length };
      }
      // Every product failed: keep the last good copy (served as stale), but
      // record a refused key so the API can say so.
      const previous = await this.env.WEATHER_KV.get<FirmsSnapshot>(FIRMS_KV_KEY, "json");
      if (previous && Boolean(previous.keyProblem) !== keyProblem) {
        await this.env.WEATHER_KV.put(FIRMS_KV_KEY, JSON.stringify({ ...previous, keyProblem }));
      } else if (!previous && keyProblem) {
        await this.env.WEATHER_KV.put(FIRMS_KV_KEY, JSON.stringify({ payload: null, storedAt: 0, keyProblem: true }));
      }
      throw new Error(keyProblem ? "NASA FIRMS key refused" : "NASA FIRMS: every product failed");
    }

    if (name === "push:prune") {
      if (!vapidKeys(this.env)) return { skipped: true };
      await pruneExpired(this.env.DB, now, SENT_LOG_MS);
      await pruneNotices(this.env.DB, now);
      return { pruned: true };
    }

    if (name.startsWith("notice:")) {
      const keys = vapidKeys(this.env);
      if (!keys) return { skipped: true };
      const { sent, next } = await runNoticeStep(
        this.env.DB,
        payload as unknown as NoticeStep,
        (recipient, message) => sendWebPush(recipient.subscription, JSON.stringify(message), keys, { ttl: 24 * 60 * 60, urgency: "high" }),
        now,
      );
      if (next) this.enqueueNotice(next, next.delayMs);
      return { sent };
    }

    if (name.startsWith("catchup:")) {
      const keys = vapidKeys(this.env);
      if (!keys) return { skipped: true };
      const sent = await runCatchUp(
        this.env.DB,
        String(payload.subscriptionId),
        (recipient, message) => sendWebPush(recipient.subscription, JSON.stringify(message), keys, { ttl: 24 * 60 * 60, urgency: "high" }),
        now,
      );
      return { sent };
    }

    throw new Error(`Unknown task ${name}`);
  }
}

export function jobRunner(env: Env): DurableObjectStub<JobRunner> {
  return env.JOBS.get(env.JOBS.idFromName("main"));
}

