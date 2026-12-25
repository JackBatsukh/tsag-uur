# PROJECT_ARCHITECTURE.md — Tsag-uur

**Status:** Phase 1 map-first frontend with a temporary live NOAA GFS/Open-Meteo grid, live-forecast Herder Mode, and Farmer Mode on a live Open-Meteo field forecast implemented. University WRF ingestion and backend services are not implemented yet.
**Budget:** $0 incremental software/service spend for initial development.
**Audience:** Citizens, Mongolian herders, researchers.
**Purpose:** Turn meteorological model outputs into understandable forecasts, explainable risk context, and scientific exploration.

## 1. Differentiation
- **Citizen:** understandable local-grid forecast and hourly trend.
- **Herder:** practical context for wind, temperature, precipitation; risk rules only after domain validation.
- **Farmer:** explainable irrigation, harvest-weather, planting, frost, and fieldwork assessments with explicit missing inputs.
- **Researcher:** inspect layers, point series, provenance, and export where permitted.
- **Lite Mode:** low-bandwidth, text-first forecast and graceful degradation.
- **Trust:** always disclose forecast validity, model run, data source, grid resolution, limitations.

## 2. Architecture
```text
Browser (mobile-first)
   | HTTPS
CDN / edge caching (optional free tier)
   |---- Next.js App Router: server components and small client islands
   |---- WeatherDataProvider: cached Open-Meteo GFS grid, last good grid shown as stale on failure; processed WRF source later
   |---- /api/weather-grid: 21×11 Mongolia-area sample grid, 24 hourly steps, 30-minute upstream cache
   |---- /api/herder-forecast: validated coordinates -> Open-Meteo live forecast adapter
   |---- /api/livestock-search: last-seen point/time -> recent archived weather analysis
   |---- MapLibre GL JS (conditional dynamic import; omitted in Lite Mode)
   |---- Canvas weather raster + zoom-aware U/V wind and local condition particles
   |---- cached forecast raster/vector tiles (future)
   |
FastAPI (stateless; future)
   |---- Valkey cache (future)
   |---- PostgreSQL + PostGIS metadata (future)
   |---- versioned processed forecast products (local files / S3-compatible storage)
   |
Offline Python worker (future)
   WRF/NetCDF -> validate -> xarray/NumPy processing -> point series,
   derived variables, geospatial tiles, versioned publication
```
**Critical rule:** Never parse a complete NetCDF file inside a normal web request.

The current browser implementation is intentionally backend-independent. Its typed
`WeatherDataProvider` boundary keeps the UI, map, point sampling, and timeline stable
when the temporary GFS adapter is replaced by versioned processed WRF products.

### 2.1 Deployment today: one Cloudflare Worker (Free plan)

```text
Browser ── HTTPS ──> Cloudflare Worker "tsag-uur" (worker/index.ts)
  static files ──────> Static Assets (out/, Next.js static export; no Worker run)
  "/" ───────────────> assets index.html + KV hero snapshot, joined by HTMLRewriter
  /api/* ────────────> routes in worker/routes/*, each with security headers
       point, farm, alerts, herder, livestock ─> Open-Meteo (Cache API + isolate LRU,
                                                 single-flight, stale fallback)
       weather-grid ──> R2 weather-grid/latest.json (ETag / 304)
       fire-hotspots ─> KV FIRMS snapshot
       push/subscribe ─> D1 (same-origin, rate limited, 8 KB body cap)
       live ──────────> Durable Object LiveHub (hibernating WebSockets)
  rate limits ───────> Durable Object RateLimiter (16 shards, per hashed IP, fails open)
Cron */15 ─> Durable Object JobRunner: SQLite task queue, one task per alarm
       hero ─> KV · grid:0..3 ─> grid:assemble ─> R2 (+ LiveHub "grid-updated")
       firms:0..2 ─> firms:merge ─> KV · push:prune ─> D1 · notice:* ─> Web Push
```

Each storage keeps one kind of data: D1 holds records that are queried, R2 holds a large
product file, KV holds small snapshots that may be up to a minute stale, and Durable Objects
coordinate (jobs, rate limits, live clients). Deploy steps and Free-plan limits are in
[`CLOUDFLARE.md`](./CLOUDFLARE.md).

## 3. Technology decisions
| Layer | Choice | Timing |
|---|---|---|
| Frontend | Next.js App Router + TypeScript | Now |
| CSS | Tailwind CSS if scaffolded, plus CSS variables/native CSS | Now |
| Interactive maps | MapLibre GL JS, conditionally lazy loaded | Implemented in Phase 1 |
| Weather rendering | Native Canvas raster and U/V particle layer | Implemented in Phase 1 |
| Time-series | lightweight SVG/uPlot as justified | Later |
| API | Python FastAPI + Pydantic | Later |
| Weather ETL | Python xarray, NumPy; Dask only if needed | Later |
| Geospatial | GDAL/Rasterio as needed | Later |
| Database | PostgreSQL/PostGIS | Later |
| Cache | Valkey | Later |
| Background work | offline scripts first; queue only if needed | Later |
| Storage | local filesystem first; S3-compatible later | Later |
| Deployment | Docker Compose on existing hardware | Later |
| Testing | ESLint, TypeScript, Playwright, pytest, k6 as needed | Incremental |
| Observability | structured logs first; OpenTelemetry/Grafana later | Incremental |

No Kubernetes, Kafka, microservice sprawl, heavy 3D, or paid APIs at MVP stage.

## 4. Data and scientific integrity
Initial sample: WRF NetCDF supplied by the university. Confirm metadata and dimensions programmatically before coding assumptions. Treat sample as **historical/demo** unless validated as current.
- Units: `T2` K -> °C; `U10`,`V10` m/s -> wind magnitude/direction; `RAINC`,`RAINNC` cumulative mm -> interval differences after checking run resets.
- Inspect coordinates, projection, time steps, missing values, masks, and spatial resolution.
- Forecast output must carry `model`, `run_time`, `valid_time`, `source`, `units`, `grid_resolution`, and processing version.
- Do not imply a 27 km model grid produces street-level forecast accuracy.
- Scientific warning/decision thresholds require evidence and verification; do not invent official alerts.

## 5. Suggested repository structure (grow gradually)
```text
tsag-uur/
  AGENTS.md
  PROJECT_ARCHITECTURE.md
  public/
  src/
    app/                 # Next.js routes, layouts, server components
    components/          # shared UI and weather presentation
    features/
      herder-mode/       # live forecast comparison, pasture direction UI, local notes
      map/               # MapLibre adapter, base-map config, Canvas weather rendering
      weather-data/      # provider contract, interpolation
      weather-explorer/  # map-first UI, controls, timeline, Lite fallback
    lib/                 # typed utilities, API clients
    types/
  services/
    api/                 # future FastAPI service
    weather-worker/      # future offline NetCDF pipeline
  infra/                 # future compose/monitoring
```
Do not create empty directories solely to match this target tree.

## 6. Initial user flows
1. Open the explorer -> Mongolia map, selected GFS layer, source/validity disclosure. If retrieval fails, the last real grid is shown with its fetch time as stale; with none, an error and retry.
2. Select a known location or click a grid point -> interpolated point conditions and series.
3. Change forecast valid time -> deterministic layer, wind, and point values update together.
4. On a compact viewport's first visit or a data-saver connection, start in Lite Mode -> no MapLibre JavaScript or base-map tile requests; text/grid fallback remains useful and the user can explicitly enable the full map. A saved preference wins on later visits.
5. Citizen home (redesign, Phases 2–3): a bottom sheet over the map (peek/half/full on phones, a side panel on desktop) leads with a forecast hero for the chosen place, then 48 hours, 10 days and "now" tiles from `/api/point-forecast` (Open-Meteo Best Match, rounded to 0.05°, Mongolia only). The server renders Ulaanbaatar's forecast into the page (`"use cache"`, refreshed every 10 min); a saved place is fetched on the client. Load order on a first visit: hero at first paint, then hydration, then the lists chunk at idle, then the map grid.
6. Citizen, Herder, and Farmer modes are active. A Researcher entry exists only as an honest "coming later" page listing the real data sources. Herder Mode uses an attributable external forecast but does not claim official warnings or pasture-condition knowledge. Farmer Mode gives rule-based advice from a live Open-Meteo field forecast; the rules are not validated against Mongolian field trials and the UI says so.

### 6.3 Farmer Mode data flow

```text
/api/farm-forecast?lat&lon (location rounded to ~1 km, 30 min cache, 6 h stale copy)
  -> Open-Meteo forecast (Best Match): 7 past + 7 coming days, 72 h hourly,
     ET₀, 6 cm soil temperature, 9–27 cm soil moisture, gusts, weather codes
  -> normalizeOpenMeteoFarm (validates every series)
  -> farm-advisory rules (thresholds and sources in farm-rules.ts):
     frost, wind/hail, spray windows (GRDC Delta T), irrigation balance,
     planting (soil temperature per crop), harvest days; frozen soil = off-season
  -> cards with basis + unknowns, 7-day table; fields and notes stay local
```

Farmer Mode never claims field soil moisture, crop maturity, irrigation depth,
or official warnings. Every card lists the forecast values it used and what it
cannot see. Primary sources (FAO-56, GRDC spray guidance) are cited next to
each threshold in `farm-rules.ts`.

### 6.2 Herder Mode 2.0 data flow

```text
Task-first mobile home
  -> SOS: explicit call/copy/share/SMS actions; no automatic dispatch
  -> missing livestock: browser-local draft + trusted-contact gate + analytic search zone on the main map
       -> up to 168 hours of archived model weather
       -> explainable downwind influence + user-sized search sectors
       -> MapLibre search map loaded only after explicit request
  -> missing person: authorized browser-local planning draft only
  -> fire: server-held NASA FIRMS key -> normalized VIIRS hotspots
  -> weather: validated coordinates -> Open-Meteo current + 24 hours
  -> road: two endpoint forecasts; no routing or closure claim
  -> community report: local Draft state pending moderation backend
```

All sensitive person/livestock drafts remain on the current device. The application does not expose a public missing-person database, does not auto-send SOS or neighbor alerts, and does not claim delivery without a configured provider. The missing-livestock estimate (`livestock-estimate.ts`) is deterministic: each archived hourly wind, converted from its meteorological “from” direction to downwind flow, moves the centre by a per-species drift (`livestock-species.ts`), and a Gaussian spread that grows with √t gives 50/80/95% rings (semi-axes σ·√(−2 ln(1−p))). The herder’s search radius caps the centre and clips the rings. The result is drawn on the main map as an SVG layer above the weather field, or as a tile-free schematic in Lite Mode. It never applies to people.

NASA FIRMS credentials are server-only. Without `NASA_FIRMS_MAP_KEY`, the API returns an explicit unconfigured state and no synthetic hotspots. `/api/fire-hotspots` merges three VIIRS products (Suomi NPP, NOAA-20, NOAA-21) for the last 48 h, keeps detections inside Mongolia's outline (Natural Earth 1:50m, simplified) plus 25 km, and caches for 15 min (a stale copy up to 3 h if FIRMS fails). The herder screen sorts them by distance from the user, names the nearest soum and shows each detection's age. FIRMS points are always labeled satellite thermal detections, not confirmed wildfire boundaries. Neighbour SMS delivery is still manual (the user opens their SMS app).

### Hazards and phone notifications

- **Hazard rules (in the app only).** `src/features/alerts/alert-rules.ts` holds every threshold and checks the next 24 h of the Open-Meteo forecast; surface dust comes from the CAMS air-quality API. `/api/alerts` serves them for one point, rounded to about 5 km and cached for 30 min. Herder mode shows them as the "Аюулт үзэгдэл" card. Weather alerts are not pushed to phones any more (ADR-036).
- **The only push: missing livestock (ADR-033).** The herder home card «Айл хөршдөө туслах уу?» subscribes in one tap with the herder's own place and the type `herder-lost-livestock`. `/api/push/subscribe` stores the push endpoint and keys, the place rounded to about 5 km and the type in D1 (`migrations/0001_push.sql`). It expires after 90 days unless a visit renews it; «Унтраах» deletes it at once (foreign keys cascade).
- **Late helpers.** A phone that turns notices on after a search started still hears about it: the subscribe route queues `catchup:<subscription>`, which sends open notices whose zone (plus the margin) covers the phone's place, within the same daily limits. The herder feed also shows received open notices as «Ойр хавьд … алга болжээ» cards (`/api/livestock-notice/received`), with a call link and the map, until the owner marks them found.
- **Delivery.** Notices are sent by the JobRunner with WebCrypto only (VAPID ES256 JWT, RFC 8291 aes128gcm; `worker/push/webpush.ts`), 5 per step; the 15-minute cron runs `push:prune`, which drops expired subscriptions and finished notices.
- **Configuration.** Without `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` and the `VAPID_PRIVATE_KEY` secret, the subscribe API says "not configured".

Future provider adapters should expose:

- versioned historical observations and processed WRF products;
- official alerts as a distinct, attributable data type;
- optional DEM, hydrology, snow cover, vegetation and satellite layers;
- consented user observations, kept separate from public map products.

### 6.1 Current weather-layer pipeline

```text
Open-Meteo GFS point batches (temporary live source)
  -> server-side validation and 21×11 Mongolia-area sampling grid
  -> 24 hourly snapshots with temperature, U/V wind, precipitation,
     snowfall, humidity, pressure and weather code provenance
  -> synchronous in-memory WeatherDataProvider
  -> typed WeatherGrid: temperature, U/V wind, precipitation,
     snowfall, humidity, pressure, condition
  -> bilinear point sampling
  -> Canvas colour raster + vector-driven wind, rain, snow, and dust particles
  -> point panel + hourly timeline

The grid is built in the background (four Open-Meteo batches, then one assemble task) and
stored in R2; requests only read it. If a refresh fails, the Worker keeps serving the last
grid (up to 6 h) with a `Warning` header and the browser falls back to the last grid it stored in the Cache
API. Both are labelled stale with their fetch time. With no real grid the UI shows an
error and a retry button; it never substitutes synthetic values.

Processed WRF fields (future)
  -> versioned offline conversion and validation
  -> the same WeatherDataProvider contract
  -> pre-generated cacheable tiles/point series for production scale
```

Live GFS values are model forecasts, not observations or official warnings. The exact
GFS model initialization time is not exposed by this adapter, so the UI shows retrieval
and valid times without inventing a run time. Grids older than 3 h, or served from a
cache after a failed refresh, are labelled stale.

## 7. API sketch (future, not implemented)
```http
GET /api/v1/runs/latest
GET /api/v1/locations?search=...
GET /api/v1/forecast?location_id=...
GET /api/v1/layers
GET /tiles/{run}/{layer}/{valid_time}/{z}/{x}/{y}.webp
```
Use versioned, cacheable responses. Validate all inputs. No personal location collection without consent.

## 8. Performance, reliability, security
- Web Vitals goals: LCP <= 2.5s, INP <= 200ms, CLS <= 0.1 (p75); test on low-end Android/slow network.
- Map/chart JS is dynamically imported; avoid layout shifts; provide non-WebGL fallback.
- First-load budget on the home page (measured with Lighthouse's simulated slow 4G): one stylesheet per page plus `globals.css`, no prefetch of other modes, the forecast lists and the 65 KB map grid deferred until after the hero has painted. See DESIGN.md "Performance rules".
- Herder task views are route-local dynamic chunks. The root explorer link disables automatic prefetch so Herder home does not fetch map code until the user navigates.
- Cache immutable forecast products and tiles at CDN/object storage; invalidate by run/version.
- Load test realistic traffic; 1,000 concurrent users is a **test scenario**, not a promised capacity.
- Security: TLS, secure headers/CSP, OWASP controls, input validation, rate limits, secrets management, dependency scanning, backup/recovery.
- Accessibility: semantic HTML, keyboard support, focus indicators, sufficient contrast, reduced motion, WCAG 2.2 AA target.
- Monitoring: errors, latency p95/p99, cache hit rate, data freshness, failed processing runs.

### 8.1 Base-map policy and production migration

Phase 1 uses the public OpenStreetMap Standard raster endpoint directly, with visible
OpenStreetMap attribution. This is suitable only for development and modest interactive
demonstration traffic: the service is best-effort, has no SLA, can block abusive use,
and forbids bulk/offline scraping. The application does not prefetch tiles, proxy the
endpoint, or use it for headless bulk rendering.

Before public production load, generate Mongolia-focused vector tiles from OpenStreetMap
data (for example with Planetiler), host them on existing university infrastructure or
an explicitly budgeted provider, and point the isolated base-map configuration at that
source. Attribution and source-version records remain mandatory.

## 9. Cost boundaries
All chosen core frameworks/libraries are free/open source. Running infrastructure can incur electricity, domain, internet, storage, or hosting fees. Prefer localhost and existing university hardware. Free CDN/CI tiers have quotas and changing terms. Do not silently activate paid services.

## 10. Roadmap and acceptance criteria
**P0 — Bootstrap:** scaffold runs, lint/build pass, docs committed.
**P1 — Map-first UI foundation (implemented):** responsive explorer, real MapLibre base map, temporary live GFS layers with deterministic fallback, adaptive wind/rain/snow particles, time controls, point selection, provenance disclosure, and zero-map-JS Lite Mode.
**P2 — Data proof:** inspect real NetCDF; produce validated time series for one grid cell and document units/provenance.
**P3 — API integration:** FastAPI returns processed point forecast; Next.js displays it with loading/error/empty states.
**P4 — Validated explorer:** connect processed forecast products, validate layer semantics, complete audience-specific workflows, and add permitted export/research tools.
**P5 — Hardening:** repeatable load/security/accessibility tests, cache tuning, observability, scientific verification.

## 11. Decision record
- **ADR-001:** Next.js chosen by project owner over earlier SvelteKit proposal.
- **ADR-002:** Zero-cost-first, open-source core stack.
- **ADR-003:** Modular application + separate offline weather worker, not premature microservices.
- **ADR-004:** Scientific transparency and low-end mobile performance are product requirements.
- **ADR-005:** Keep map rendering behind a provider boundary; synthetic and future WRF sources must use the same typed UI contract.
- **ADR-006:** Lite Mode must remain useful without loading MapLibre or requesting third-party tiles. Compact-view first visits and data-saver connections default to Lite Mode; the browser-local user preference wins afterward.
- **ADR-007:** Public OpenStreetMap Standard tiles are a development/demo base map, not the production scaling strategy.
- **ADR-008:** Device location and missing-livestock notes remain browser-local until an explicit, reviewed sharing design exists; sensitive coordinates must not enter analytics or logs. Each browser/device restores only its own saved state.
- **ADR-009:** Herder direction guidance compares attributable forecast metrics at four points and never claims pasture quality, animal movement, route safety, or probability.
- **ADR-010:** Herder Mode shows no fabricated fallback weather. When the live provider is unavailable, it presents an explicit empty/error state.
- **ADR-011:** Farmer field coordinates, configuration, and notes remain browser-local until a reviewed privacy and consent design exists.
- **ADR-012:** Agricultural advisory results must separate weather-suitable windows from agronomic readiness; FAO-56 water-balance outputs remain unavailable until required inputs and validation exist.
- **ADR-013:** Open-Meteo is a temporary, zero-account Herder Mode forecast adapter. It is not an official Mongolian warning feed and can later be replaced behind the route boundary by validated university WRF products.
- **ADR-014:** Missing-livestock areas come from a transparent, deterministic model (no randomness), labelled as an estimate with the assumptions a herder must check. A fixed ensemble of hourly walks (heading and distance varied by set multiples of each species' spread) is outlined as a fan: narrow at the sighting, widening downwind. Up to 7 days of hourly model wind and snow since the sighting drive it; species behaviour (sheep drift hardest as a flock, cattle walk back to the saved camp, camels wait out storms, horses range farthest) comes from cited studies and herder knowledge in `livestock-species.ts`, not field validation. Terrain and major water bend the walks (ADR-028); fences and smaller barriers are not modelled. Wind is never used to guess where a missing person is.
- **ADR-015:** The public explorer temporarily samples NOAA GFS through the Open-Meteo GFS API into a coarse 21×11/24-hour grid. It is a cached, attributed forecast adapter—not an observation or official warning source—There is no synthetic fallback in the explorer.
- **ADR-016:** Herder Mode 2.0 is task-first. Emergency, search, fire, road, report, and profile views are dynamically loaded only after explicit user navigation.
- **ADR-017:** Sensitive Herder drafts remain browser-local until authenticated storage, moderation, retention, deletion, and abuse controls are implemented. Service Worker routes never cache `/api/*` responses.
- **ADR-018:** Manual share providers may report only `ready/opened/unknown`; `sent/delivered` require confirmation from a real delivery provider.
- **ADR-019:** NASA FIRMS VIIRS points are satellite thermal detections, never official wildfire boundaries. Missing credentials produce an empty unconfigured state, not a demo emergency.
- **ADR-020:** `/api/point-forecast` is an additive endpoint (no existing contract changed): Open-Meteo Best Match point forecast, coordinates rounded to 0.05° (~5 km) and limited to Mongolia, in-memory cache 30 min with a 6 h stale fallback, labelled as a forecast with source and fetch time.
- **ADR-021:** One design system (`DESIGN.md`) for every mode: tokens in `globals.css`, dark mode only on `.ds` roots, mode accent via `data-mode`, one shared `AppBar`, `BottomNav` and `BottomSheet`. No UI kit, chart or 3D dependency; charts are hand-written SVG.
- **ADR-022:** Decoration (hero gradient, glow, drifting clouds, web font) waits for `html.fx` after load and is off in Lite Mode and for reduced motion. WebGL/3D is deferred: it cannot meet the weak-phone budget today.
- **ADR-023:** The Researcher mode is not built. Its page must not show tools that do not work; it lists the sources in use until real export/comparison features exist.
- **ADR-024:** The backend runs entirely on Cloudflare Workers (Free plan): Static Assets for the Next.js static export, D1 for push records, R2 for the weather grid, KV for snapshots, and Durable Objects for jobs, rate limits and live updates. Vercel, Upstash and the GitHub Actions cron are removed. API paths and response shapes are unchanged.
- **ADR-025:** Work that does not fit the Free plan's 10 ms CPU or 50 subrequests per invocation runs as small tasks in the JobRunner Durable Object (one task per alarm, at most 3 attempts with backoff). Request handlers read the stored products and never build them.
- **ADR-026:** The home hero is rendered by the same `<ForecastHero>` in the JobRunner and injected at the edge. The client keeps that DOM while its inputs match and replaces it only when the place or forecast changes, so the LCP element is painted once.
- **ADR-027:** Herder mode has two main systems, "Мал хайх" and "Цаг агаарын аюулт үзэгдэл" (the push-alert rules for the next 24 h plus weather, fire and road views), with a 105 call always on the home screen. UI words are plain Mongolian (Яаралтай тусламж, тэмдэглэл, мессеж, хэмнэлттэй горим); data sources stay named where provenance is required.
- **ADR-028:** Livestock terrain comes from static files built offline, not from a live API. `scripts/data/build-dem-tiles.py` averages the AWS Terrain Tiles (SRTM and GMTED2010, public domain) to 0.02° (~2 km) and writes 504 one-degree tiles of 50×50 int16 metres (5 KB each, 4.1 MB in all) to `public/data/dem`; `scripts/data/clip-natural-earth-water.py` writes major rivers and lakes from Natural Earth 10m (public domain) to `public/data/mn-water.json` (25 KB gzip). The browser fetches only the 1–12 tiles a search needs, plus the water file, after an estimate is requested. A first version called the Open-Meteo Elevation API from the Worker; it returned 429 for one 625-point grid, so it was replaced: static files have no rate limit, no Worker CPU and are cached by the CDN. Herds do not climb steep slopes, shelter in the lee of ridges, horses drift downhill and goats uphill in calm hours, and rivers and lakes stop them from May to October (ice-free) only. The rules are model assumptions, not field-validated.
- **ADR-029:** Natural zones change the livestock estimate only where evidence supports it. A Mongolian GPS study of sheep (Lkhamaachin et al. 2026, Pastoralism 16:15693) found no real difference in daily walking distance between forest steppe, steppe and desert steppe, but ~4 km/day in winter–spring against ~6 km/day in summer–autumn. So the grazing spread is scaled by season (4/6 of the distance from November to April), not by zone or aimag. The zone at the sighting comes from RESOLVE Ecoregions 2017 (CC-BY 4.0) grouped into six zones on a 0.1° grid (`public/data/mn-zones.json`, 3 KB gzip, built by `scripts/data/build-natural-zones.py`) and is shown to the herder. The one zone rule, half the wind drift inside taiga and mountain forest, is labelled an assumption with no measured herd figure. Per-zone speeds were considered and rejected as unsupported.
- **ADR-030:** The search zone is always a fan from the sighting, not a circle, at the owner's request. In calm hours the herd grazes away in one direction: the heading the herder saw, else downwind of the speed-weighted wind since the sighting and over the past 7 days, else toward the camp. It covers the old 50% grazing reach. The fan's width is the species heading spread combined with the winds' circular standard deviation √(−2 ln R), capped at 60°, so steady wind gives a narrow fan and changeable wind a wide one. Only when the winds cancel out completely does the zone stay a circle. Grazing downwind in light wind is herders' knowledge, not a measurement; the UI says so and reminds the herder to check around the sighting first.
- **ADR-031:** The map grid refreshes every 3 hours, not every 15 minutes (`worker/jobs/grid-schedule.ts`). One refresh is 231 locations, so the old pace asked for ~22,000 a day against Open-Meteo's free limit of 10,000 and got 429 from the evening on; after 6 hours the API then served no grid at all. GFS has a new run every 6 hours. Failed refreshes retry at most hourly, and grids up to 18 hours old are served, marked as stale.
- **ADR-032:** Herder mode is a social-feed layout: composer, shortcuts, live cards, five tabs. The feed is a lazy chunk and uses the edge-cached `/api/alerts` and `/api/point-forecast` (one location, 30 min), not the uncached five-location `/api/herder-forecast`, so opening the home screen does not eat into the Open-Meteo limit. Each screen has its own address (`/herder#weather`) written with `history.pushState`, so the phone's back button moves between screens. The alert strip is hidden on the feed and the hazards screen, which show the same alerts.
- **ADR-033:** Missing-livestock notices go to push subscribers whose saved place is inside the outer search zone or within 5 km of it (saved places are rounded to about 5 km; phones are not tracked). A herder sends one on purpose, with a phone number and consent. The D1 row is read by its random id only, there is no listing endpoint, and "found" wipes the details and tells the same people. Limits: 3 notices a day per phone number, 60 a day overall, 3 a day per receiver, 7 days kept. Sending runs in the JobRunner, 5 pushes per step; a receiver is claimed in D1 before the push, so a repeated step sends nothing twice. Receivers opt in with the alert type `herder-lost-livestock`.
- **ADR-034:** When a weather route answers 502, the browser asks Open-Meteo itself (`src/lib/weather-request.ts`). The free limit counts per network address and Cloudflare's shared address is often over it; a phone has its own. Point, farm, herder and livestock forecasts and in-app alerts use it, with the same fetch code as the Worker, loaded only when needed. Coordinates are rounded to about 1 km or 5 km. Other errors (400, 429) are not worked around. The CSP allows the two Open-Meteo hosts. Not covered: the map grid and push weather alerts, which only the Worker can fetch.
- **ADR-035:** Farmer advice follows the season and, for wheat, the crop stage. From November to March, or with frozen soil, a field with nothing growing gets one winter card (when sowing usually starts, what NAMEM publishes in spring); wind shows only when damaging. Hail is mentioned only May–September (72 % of hail days fall in June–August, Lkhamjav et al. 2017). The farmer picks one of eight wheat stages in the field header, or the usual one for the month is assumed and marked "(ихэвчлэн)". Each stage shows only its cards; the frost limit is the published injury temperature for the stage (US extension guidance), not 0 °C. Sources are in `farm-season.ts`; none is a Mongolian official threshold.
- **ADR-036:** Phones get only one notification: animals went missing near the herder's saved place (ADR-033). Weather alert pushes, the `/alerts` page, the herder «Мэдэгдэл» screen and the in-app alert banner were removed at the owner's request: people found the settings hard to use. Hazards still show inside the app ("Аюулт үзэгдэл"). A phone that had only weather alerts is unsubscribed on its next herder visit; other old records expire after 90 days. The D1 tables `push_sent` and `push_rate` are no longer written; they stay until a migration removes them.
