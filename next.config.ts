import type { NextConfig } from "next";

/**
 * Production builds are a static export (./out), served by Cloudflare
 * Workers Static Assets; the API is the Worker in ./worker (see
 * wrangler.jsonc). Security and cache headers for static files are written
 * to out/_headers by scripts/write-asset-headers.ts, and the Worker sets
 * the same headers on its own responses (worker/security.ts).
 *
 * `next dev` keeps hot reload and forwards /api/* to `wrangler dev` on
 * port 8787 (WORKER_DEV_URL to change it).
 */
const isDev = process.env.NODE_ENV === "development";
const workerDevUrl = process.env.WORKER_DEV_URL ?? "http://127.0.0.1:8787";

const nextConfig: NextConfig = {
  output: isDev ? undefined : "export",
  // No server rendering at request time: every page is prerendered once
  // (Cache Components / PPR need a Next.js server and cannot be exported).
  poweredByHeader: false,
  ...(isDev
    ? {
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${workerDevUrl}/api/:path*` }];
      },
    }
    : {}),
};

export default nextConfig;
