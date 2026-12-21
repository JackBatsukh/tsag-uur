import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const SOURCE = readFileSync(path.join(import.meta.dirname, "..", "public", "sw.js"), "utf8");

/** Runs the install handler; push notifications work only if it succeeds. */
async function install(html: string, missing: readonly string[] = []): Promise<string[]> {
  const handlers = new Map<string, (event: { waitUntil: (work: Promise<unknown>) => void }) => void>();
  const added: string[] = [];
  const add = async (asset: string) => {
    if (missing.includes(asset)) throw new TypeError("404");
    added.push(asset);
  };
  const cache = { put: async () => undefined, keys: async () => [], add, addAll: (assets: string[]) => Promise.all(assets.map(add)) };
  vm.runInNewContext(SOURCE, {
    self: { addEventListener: (name: string, handler: never) => handlers.set(name, handler), skipWaiting: () => undefined, location: { origin: "https://x.test" } },
    caches: { open: async () => cache },
    Request: class { readonly url: string; constructor(url: string) { this.url = url; } },
    URL,
    fetch: async () => new Response(html),
  });
  let work: Promise<unknown> = Promise.reject(new Error("no install handler"));
  work.catch(() => undefined);
  handlers.get("install")!({ waitUntil: (value) => { work = value; } });
  await work;
  return added;
}

const HTML = String.raw`<script src="/_next/static/chunks/a.js"></script><script>push([1,"[\"/_next/static/chunks/b.js\",\"/_next/static/chunks/a.js\"]"])</script>`;

test("file names inside the page's escaped data are read without the backslash", async () => {
  const added = await install(HTML);
  assert.deepEqual(added.filter((asset) => asset.startsWith("/_next/")).sort(), ["/_next/static/chunks/a.js", "/_next/static/chunks/b.js"]);
});

test("one missing file does not stop the install", async () => {
  assert.ok((await install(HTML, ["/_next/static/chunks/b.js"])).includes("/_next/static/chunks/a.js"));
});

test("a push shows its title, text and link", async () => {
  type PushEvent = { data: { json: () => unknown }; waitUntil: (work: Promise<unknown>) => void };
  const handlers = new Map<string, (event: PushEvent) => void>();
  const shown: { title: string; body: string; tag: string; url: string }[] = [];
  const showNotification = async (title: string, options: { body: string; tag: string; data: { url: string } }) => {
    shown.push({ title, body: options.body, tag: options.tag, url: options.data.url });
  };
  vm.runInNewContext(SOURCE, { self: { addEventListener: (name: string, handler: never) => handlers.set(name, handler), registration: { showNotification } } });
  const payload = { title: "Алга болсон мал: 12 адуу", body: "Танаас ~9 км зүүн зүгт", tag: "lost-1", url: "/herder#lost=1" };
  handlers.get("push")!({ data: { json: () => payload }, waitUntil: () => undefined });
  assert.deepEqual(shown, [payload]);
});
