import assert from "node:assert/strict";
import test from "node:test";

import { GRID_MAX_AGE_MS, GRID_REFRESH_OVERDUE_MS, gridRefreshDue } from "../worker/jobs/grid-schedule.ts";

const TICK = 15 * 60 * 1_000;
const DAY_TICKS = 96;
const LOCATIONS = 21 * 11;
/** job-runner's MAX_ATTEMPTS. */
const ATTEMPTS = 3;

function attemptsPerDay(succeeds: boolean): number {
  let lastOk: number | null = null;
  let lastAttempt: number | null = null;
  let attempts = 0;
  for (let tick = 0; tick < DAY_TICKS; tick += 1) {
    const now = 1_000_000_000_000 + tick * TICK + (tick % 3) * 1_000;
    if (!gridRefreshDue(now, lastOk, lastAttempt)) continue;
    attempts += 1;
    lastAttempt = now;
    if (succeeds) lastOk = now + 5_000;
  }
  return attempts;
}

test("a healthy day refreshes 8 times and stays far below 10,000 locations", () => {
  assert.equal(attemptsPerDay(true), 8);
  assert.ok(attemptsPerDay(true) * LOCATIONS < 2_000);
});

test("a failing day retries once an hour, not every tick", () => {
  assert.equal(attemptsPerDay(false), 24);
  assert.ok(GRID_REFRESH_OVERDUE_MS < GRID_MAX_AGE_MS);
  assert.equal(ATTEMPTS * LOCATIONS, 693); // worst case per hourly attempt
});
