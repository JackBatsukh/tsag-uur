// Renders public/wx/*.svg to 128 px WebP with transparency, using the local
// Chrome over the DevTools protocol (no npm dependency).
//
// Why raster: every SVG <img> is its own SVG document that Chrome lays out
// and paints on the main thread; with 60 icons on the home page that was a
// ~250 ms task on a mid-range phone. WebP decodes off the main thread.
//
// Run: node scripts/rasterize-weather-icons.mjs [path-to-chrome]
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SIZE = 128;
const chrome = process.argv[2]
  ?? process.env.CHROME_PATH
  ?? (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : "/usr/bin/google-chrome");
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "wx");
const port = 9400 + Math.floor(Math.random() * 100);
const proc = spawn(chrome, [
  "--headless=new",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), "wx-"))}`,
  "--no-first-run",
  "about:blank",
], { stdio: "ignore" });

let targets;
for (let attempt = 0; attempt < 50 && !targets; attempt += 1) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
const socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
let nextId = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message.result);
    pending.delete(message.id);
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++nextId;
  pending.set(id, resolve);
  socket.send(JSON.stringify({ id, method, params }));
});

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: SIZE, height: SIZE, deviceScaleFactor: 1, mobile: false });
await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });

let total = 0;
for (const file of readdirSync(dir).filter((name) => name.endsWith(".svg")).sort()) {
  const svg = readFileSync(path.join(dir, file), "utf8");
  const html = `<!doctype html><html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="${SIZE}" height="${SIZE}" style="display:block"></body></html>`;
  await send("Page.navigate", { url: `data:text/html;base64,${Buffer.from(html).toString("base64")}` });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const { data } = await send("Page.captureScreenshot", {
    format: "webp",
    quality: 90,
    clip: { x: 0, y: 0, width: SIZE, height: SIZE, scale: 1 },
  });
  const bytes = Buffer.from(data, "base64");
  total += bytes.length;
  writeFileSync(path.join(dir, file.replace(/\.svg$/, ".webp")), bytes);
  console.log(file.replace(/\.svg$/, ".webp"), bytes.length, "B");
}
console.log("total", total, "B");
socket.close();
proc.kill();
