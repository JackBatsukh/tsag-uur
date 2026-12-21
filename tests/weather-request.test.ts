import assert from "node:assert/strict";
import test from "node:test";

import { requestWeather, roundedKm } from "../src/lib/weather-request.ts";

async function ask(status: number, body: unknown, direct: () => Promise<{ from: string }>) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
  try {
    return await requestWeather<{ from: string }>("/api/x", direct, "Чадсангүй.");
  } finally {
    globalThis.fetch = original;
  }
}

test("the phone asks the provider only when the server could not", async () => {
  let direct = 0;
  const fallback = async () => { direct += 1; return { from: "phone" }; };
  assert.deepEqual(await ask(200, { from: "server" }, fallback), { from: "server" });
  // A refused request (bad input, too many) is not worked around.
  await assert.rejects(ask(400, { error: "Буруу байршил." }, fallback), /Буруу байршил/);
  await assert.rejects(ask(429, { error: "Хэт олон." }, fallback), /Хэт олон/);
  assert.equal(direct, 0);
  assert.deepEqual(await ask(502, { error: "Завгүй." }, fallback), { from: "phone" });
  assert.equal(direct, 1);
});

test("when both fail the server's message is shown", async () => {
  const fail = async () => { throw new Error("Open-Meteo 429"); };
  await assert.rejects(ask(502, { error: "Завгүй." }, fail), /^Error: Завгүй\.$/);
  await assert.rejects(ask(502, "", fail), /Чадсангүй/);
});

test("coordinates sent from the phone are rounded to about 1 km", () => {
  assert.equal(roundedKm(47.918734), 47.92);
});
