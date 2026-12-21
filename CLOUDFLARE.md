# CLOUDFLARE.md — deploying Tsag-uur

The whole app runs on one Cloudflare Worker on the **Workers Free plan**. No other host is involved.
How the pieces fit is in [`PROJECT_ARCHITECTURE.md`](./PROJECT_ARCHITECTURE.md) §2.1.

| Binding | Service | Holds |
| --- | --- | --- |
| `ASSETS` | Static Assets | the Next.js static export (`out/`) |
| `DB` | D1 `tsag-uur-db` | push subscriptions, their points, sent-alert and daily counters; missing-livestock notices (migration 0002, needed by `/api/livestock-notice`) |
| `WEATHER_KV` | KV | the home-hero snapshot and the NASA FIRMS snapshot |
| `PRODUCTS` | R2 `tsag-uur-products` | `weather-grid/latest.json` |
| `JOBS` | Durable Object `JobRunner` | the background task queue (one task per alarm) |
| `LIMITER` | Durable Object `RateLimiter` | per-IP fixed windows, 16 shards |
| `LIVE` | Durable Object `LiveHub` | WebSockets (hibernating) that hear "new grid" |

## Requirements

- Node.js 24. Wrangler 4 does not run on Node 23. With another Node installed, call it as
  `npx -y node@24 node_modules/wrangler/bin/wrangler.js …`.
- A Cloudflare account and `npx wrangler login`.

## First deploy

1. Create the resources and paste each printed id into `wrangler.jsonc`. The ids are not secret.
   ```bash
   npx wrangler d1 create tsag-uur-db           # -> d1_databases[0].database_id
   npx wrangler kv namespace create WEATHER_KV  # -> kv_namespaces[0].id
   npx wrangler r2 bucket create tsag-uur-products
   ```
2. Apply the schema: `npm run db:migrate:remote`.
3. Web Push keys. Generate them once, for example with `npx web-push generate-vapid-keys`.
   This is a one-off tool, not a dependency.
   - Put `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` (`mailto:` or `https:`) in `wrangler.jsonc` → `vars`.
   - Put the private key in a secret: `npx wrangler secret put VAPID_PRIVATE_KEY`.
4. Optional: `npx wrangler secret put NASA_FIRMS_MAP_KEY` (the key is free). Without it, the fire view says "not configured".
5. Deploy: `npm run deploy`. This runs `next build`, writes `out/_headers` and runs `wrangler deploy`.
6. Check `GET /api/health`. Within 15 minutes the cron fills R2 and KV.
   Until then `/api/weather-grid` answers 502 and starts a refresh. The page shows its retry state.

A missing secret never produces fake data. Its feature reports `configured: false` (FIRMS, push), and the rest keeps working.

## Custom domain

Use a custom domain or route rather than `*.workers.dev`. The Cache API (`caches.default`) is a no-op on `workers.dev`.
There, point and farm forecasts are cached only per isolate in memory, so more requests reach Open-Meteo.

## Local development

```bash
cp .dev.vars.example .dev.vars        # fill in keys if you need push/FIRMS
npm run db:migrate:local
npm run preview                       # next build + wrangler dev on :8787
```

- `npm run dev` runs Next with HMR on :3000 and forwards `/api/*` to a running `wrangler dev` (`WORKER_DEV_URL`, default `http://127.0.0.1:8787`).
- To run the cron locally, start `wrangler dev --test-scheduled`, then:
  `curl -X POST "http://127.0.0.1:8787/cdn-cgi/local/explorer/api/local/scheduled?worker=tsag-uur" -H "content-type: application/json" -d '{"cron":"*/15 * * * *"}'`.
  `/__scheduled` does not work, because `run_worker_first` sends it to the static 404 page.

## Free-plan limits and how the code stays inside them

| Limit | Design |
| --- | --- |
| 10 ms CPU per request / alarm | The JobRunner does one small task per alarm. Measured on real data: a grid batch takes 1.1–1.8 ms, assembling the grid ~4.3 ms, the hero render ~0.2 ms, one push encryption ~0.9 ms (× 5 per step). |
| 50 subrequests per invocation | At most 1 upstream request per task, and 5 pushes per send step. |
| 1,000 KV writes per day | KV is written only by the hero and FIRMS jobs: ≤ 2 × 96 per day. |
| 100,000 requests per day | Static assets are served without running the Worker. `/` and `/api/*` count. |
| 5 cron triggers | One: `*/15 * * * *`. |

Open-Meteo's free API is for non-commercial use and allows about 10,000 calls per day. The Worker shares its address with other sites, so it can get 429 much earlier; browsers then ask Open-Meteo directly (ADR-034). The map grid and push weather alerts wait until the Worker can fetch again.
The map grid asks for 231 locations per refresh, and each location appears to count as a call: refreshing every 15 minutes
ran into 429 every evening. It now refreshes every 3 hours (about 1,850 locations per day), retries at most hourly after a
failure, and a grid up to 18 hours old is still served, marked as stale. `/api/health` shows `lastOk` and the last error per task. Point and farm calls are cached for 30 min per ~5 km cell.

## Rollback

`npx wrangler rollback` restores the previous Worker version. D1 migrations only add tables. Back up first with `npx wrangler d1 export tsag-uur-db --remote --output backup.sql`.
