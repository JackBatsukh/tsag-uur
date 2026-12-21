/* Tsag-uur bounded offline shell. No API, map tile, or user-location caching.
   The public place-name list (/data/places-mn.json) is cached so place search
   works offline. */
const VERSION = "tsag-uur-v10";
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const OFFLINE_URL = "/offline";
const MAX_STATIC_ENTRIES = 80;
const MAX_PAGE_ENTRIES = 8;
const PUBLIC_SHELL_PAGES = ["/offline", "/herder"];
const PLACES_URL = "/data/places-mn.json";

async function trim(cacheName, maximum) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - maximum)).map((key) => cache.delete(key)));
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const pageCache = await caches.open(PAGE_CACHE);
    const responses = await Promise.all(PUBLIC_SHELL_PAGES.map(async (path) => {
      const request = new Request(path, { cache: "reload" });
      const response = await fetch(request);
      await pageCache.put(request, response.clone());
      return response.text();
    }));
    const assets = [PLACES_URL, "/wx/cloudy.webp", ...responses.flatMap((html) => [...html.matchAll(/["'](\/_next\/static\/[^"'\\]+)\\?["']/g)]
      .map((match) => match[1]).filter(Boolean))];
    if (assets.length) {
      const staticCache = await caches.open(STATIC_CACHE);
      // One missing file must not stop the install: push needs this worker.
      await Promise.allSettled([...new Set(assets)].map((asset) => staticCache.add(asset)));
      await trim(STATIC_CACHE, MAX_STATIC_ENTRIES);
    }
  })());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("tsag-uur-") && ![STATIC_CACHE, PAGE_CACHE].includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirstStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    await trim(STATIC_CACHE, MAX_STATIC_ENTRIES);
  }
  return response;
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      await trim(PAGE_CACHE, MAX_PAGE_ENTRIES);
    }
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match(OFFLINE_URL)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }

  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/_next/image") ||
    url.pathname === "/icons.svg" ||
    url.pathname.startsWith("/wx/") ||
    url.pathname === PLACES_URL
  ) {
    event.respondWith(cacheFirstStatic(request));
  }
});

/* Weather alerts (Web Push). The payload is { title, body, tag, url }. */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(self.registration.showNotification(data.title || "Tsag-uur: цаг агаарын анхааруулга", {
    body: data.body || "",
    tag: data.tag || "tsag-uur-alert",
    renotify: true,
    lang: "mn",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
    const open = windows.find((client) => client.url === target);
    return open ? open.focus() : self.clients.openWindow(target);
  }));
});
