/**
 * Security headers. The same list goes to static files (written into
 * out/_headers by scripts/write-asset-headers.ts) and to every response the
 * Worker builds itself, because Cloudflare applies _headers only to assets
 * served without Worker code.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  // Next.js inlines its bootstrap and RSC payload scripts.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org",
  // 'self' covers same-origin wss: for /api/live.
  // Open-Meteo: phones ask it directly when the Worker's shared address is over the limit.
  "connect-src 'self' https://tile.openstreetmap.org https://api.open-meteo.com https://air-quality-api.open-meteo.com",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "manifest-src 'self'",
].join("; ");

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "geolocation=(self), camera=(), microphone=()",
  "Strict-Transport-Security": "max-age=31536000",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** Long-lived caching for content-hashed and rarely changing static files. */
export const ASSET_CACHE_RULES: readonly { readonly path: string; readonly headers: Readonly<Record<string, string>> }[] = [
  { path: "/_next/static/*", headers: { "Cache-Control": "public, max-age=31536000, immutable" } },
  { path: "/wx/*", headers: { "Cache-Control": "public, max-age=604800, stale-while-revalidate=86400" } },
  { path: "/icons/*", headers: { "Cache-Control": "public, max-age=604800, stale-while-revalidate=86400" } },
  { path: "/icons.svg", headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } },
  { path: "/data/*", headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } },
  {
    path: "/sw.js",
    headers: { "Cache-Control": "no-cache, no-store, must-revalidate", "Service-Worker-Allowed": "/" },
  },
];
