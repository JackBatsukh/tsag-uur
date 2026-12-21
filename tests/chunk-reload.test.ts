import assert from "node:assert/strict";
import test from "node:test";

import { isChunkLoadError, mayReload } from "../src/lib/chunk-reload.ts";

test("a missing script file is told apart from other errors", () => {
  const missing = new Error("Failed to load chunk /_next/static/chunks/a.js from module 1");
  assert.equal(isChunkLoadError(missing), true);
  assert.equal(isChunkLoadError(Object.assign(new Error("x"), { name: "ChunkLoadError" })), true);
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of null")), false);
  assert.equal(isChunkLoadError("Failed to load chunk"), false);
});

test("the page reloads once, not in a loop", () => {
  assert.equal(mayReload(null, 1_000_000), true);
  assert.equal(mayReload(1_000_000, 1_005_000), false);
  assert.equal(mayReload(1_000_000, 1_061_000), true);
  assert.equal(mayReload(Number.NaN, 1_000_000), true);
});
