# Tsag-uur overhaul report

What was removed or replaced in each phase, and why. Nothing here was a
working, used feature unless noted.

## Phase 1 — real data only, Verify.mn and dead UI

### Removed

| What | Why |
| --- | --- |
| `/dashboard` page (`src/app/dashboard/page.tsx`) | Rendered a fixed fake forecast (`UB-DEMO-01`). The real point forecast is already in the explorer point panel and Lite Mode. |
| `src/lib/demo-forecast.ts`, `src/types/weather.ts` | Fake forecast data and its types; only the dashboard used them. |
| `app-header`, `site-footer`, `demo-notice`, `weather-overview`, `hourly-forecast`, `model-metadata`, `data-transparency` components | Used only by the dashboard. (`data-transparency.tsx` had an uncommitted trailing-whitespace edit; the file is gone with the page.) |
| ~19 KB of dashboard CSS in `globals.css`, unused icon exports in `components/icons.tsx` | Dead after the dashboard removal. |
| Links to `/dashboard` (explorer sidebar "Өгөгдлийн дэлгэрэнгүй", farmer header, offline page) | Pointed at the fake page. The offline page now links to Herder mode, which works offline. |
| Synthetic start state and "demo fallback" in the citizen explorer | The map first rendered invented values, and kept them if the live fetch failed. |
| Verify.mn card in Herder → Миний хэсэг, `notification-providers.ts`, its test, `VERIFY_MN_*` / `OUTBOUND_SMS_ENABLED` in `.env.example` | Never connected. The four provider classes were used only by a test. |
| `researcher` mode constant and type member | Placeholder with no UI. |

### Replaced

- **Explorer data states.** `loading` → `live` → or `stale` / `error`.
  - A successful grid is stored in the browser Cache API (`tsag-uur-weather-grid-v1`).
  - If a refresh fails, the server's 6 h cached grid or the browser copy is shown and labelled **Хуучирсан** with its fetch time.
  - A grid older than 3 h is also labelled stale.
  - With no real grid at all, the UI says so and offers **Дахин оролдох**.
  - The time slider opens on the step valid now.
- **City search.** `DEMO_LOCATIONS` → `KNOWN_PLACES`. These are real aimag-centre coordinates, now without "demo" wording. Phase 2 replaces the list with the place gazetteer.

### Kept on purpose (until a later phase)

- **`SyntheticWeatherProvider`.** Still drives `/farmer`, which is rebuilt on real Open-Meteo data in Phase 4. It is deleted then, and its test usages move to small fixtures inside the test files.
- **Herder "Мэдэгдэл" screen.** It honestly says no delivery backend exists. Phase 6 replaces it.

## Phase 2 — device location instead of typed coordinates

### Removed

| What | Why |
| --- | --- |
| Typed latitude/longitude fields: herder weather (2), road (4), SOS (2), livestock (2), farmer field (2) | People do not know their coordinates. Replaced by the shared location picker. |
| Road "Хаанаас / Хаашаа" free-text names | Names now come from the picked places. |
| `KNOWN_PLACES` (7 cities), `findKnownPlace`, `locationNameForCoordinates` in the explorer | Replaced by the full place list. |
| `.location-bar`, `.coordinate-fields`, `.field-location-inputs` CSS | Dead with the fields above. |

### Added

- **`src/features/location/`**, one module for all modes:
  - **Device location.** All failure cases have a Mongolian message: unsupported, not https, permission denied, no fix, timeout. A low-accuracy fix (over 2 km) is flagged.
  - **Place search.** Searches in Cyrillic and also accepts о/у for ө/ү. It is an accessible combobox (arrow keys, Enter, Escape).
  - **Nearest-place names**, for example "Тариат сумын төвөөс 10 км хойд · Архангай".
  - **Saved location.** The user's own location, rounded to about 100 m, is kept in this device's localStorage only. It can be cleared in the picker and in Herder → Миний хэсэг.
- **`public/data/places-mn.json`**: 354 places (Ulaanbaatar, 21 aimag centres, 323 soums, 9 UB districts). It is 5.3 KB gzipped.
  - Built from GeoNames (CC BY 4.0) by `scripts/build-places.mjs`.
  - Fetched only on first search or naming, never on page load.
  - Cached by the service worker so search works offline.
  - 55 soums without a Cyrillic name in GeoNames were spelled by hand, and UB district centres are approximate (±2 km).
- **Behaviour per mode:**
  - Explorer: starts at the saved location, has a locate button, and shows the place name in the point panel.
  - Herder weather and road "from": start from the saved location.
  - SOS: adds the nearest-place name next to the full-precision coordinates and stores nothing.
  - Livestock: map clicks are named too.
- No external geocoding service; no new dependency.

## Phase 3 — one shell, Mongolian copy, accessibility

### Removed

| What | Why |
| --- | --- |
| Three separate headers (explorer brand bar, herder green header with "Ерөнхий зураг", farmer nav + "Lite" checkbox) | Replaced by one shared `AppBar`. |
| Explorer sidebar "Хэрэглэгчийн горим" grid, `WEATHER_MODE_DEFINITIONS` / `WeatherUserMode` | The mode switcher now lives in the top bar. |
| Herder bottom-nav "Газрын зураг" link | It duplicated "Иргэн" in the switcher. Replaced by **SOS**, so help is one tap away on every herder screen. |
| Herder report "Хяналтын төлөв" list (Draft / Submitted / Verified …) | It described a moderation workflow that does not exist. |
| Lite map "Low-bandwidth view" eyebrow and the MapLibre/tile wording | English and technical. |
| Old header and coordinate CSS | Dead. |

### Changed

- **`src/components/app-bar.tsx`**: the same top bar in all modes.
  - It contains the brand, the Иргэн / Малчин / Тариаланч switcher and the mode's own tools: search on Иргэн, the offline notice on Малчин, the Хөнгөн горим switch on Тариаланч.
  - Links to other modes are not prefetched.
- **375 px explorer, Lite Mode.** The panels no longer float over the text.
  - The page is one scrolling column: the static notice first, then the point panel, then the timeline.
  - This order keeps CLS at 0.
- **375 px explorer, full map.** The legend and map controls sit above the taller timeline.
- **Herder.** The page bottom clears the fixed nav.
- **Copy.**
  - "Lite Mode" → "Хөнгөн горим".
  - The English labels Provider, Grid, ULAT, live, backend, moderation, Browser push, MapLibre, WebGL and Best Match were replaced with Mongolian. Source names stay as proper nouns.
- **Text size.** Every font size below 12 px was raised to 12 px: 31 in the explorer, 26 in herder, 48 in farmer, plus the MapLibre scale and attribution.
- **Touch targets.** Controls were raised to 44 px: the point-panel collapse, timeline buttons and slider, sidebar close, search buttons, the metadata `<details>`, SOS offline help and the skip link.

### Measured (production, Lighthouse mobile)

- **`/`:** performance 95–96, accessibility 100, CLS 0.
- **`/herder`:** performance 98, accessibility 100.
- **`/farmer`:** accessibility 93. The remaining contrast and target issues are in the demo body that Phase 4 replaces.

## Phase 4 — Farmer mode on real Open-Meteo data

### Removed

| What | Why |
| --- | --- |
| `demo-scenarios.ts` (5 fixed June 2026 scenarios), `advisory-engine.ts`, `weather-charts.tsx` | The farmer page ran entirely on invented weather. |
| `SyntheticWeatherProvider` (575 lines) and its exports, the `"synthetic"` data kind | No user of it remains. The sampler tests now use a 9×7 fixture grid inside the test file. |
| Farmer map section (MapLibre on synthetic data), the farmer "Lite" toggle, the farmer bottom nav and DEMO banner | The citizen map is the map. The farmer page loads no map code: 67 DOM nodes instead of 795. |
| Field inputs the new rules do not use: soil type, irrigation method, growth stage, measured soil moisture/rain, area | A field that changes nothing is dead UI. Rules state these as unknowns instead. |

### Added

- **`/api/farm-forecast`.**
  - It queries the Open-Meteo forecast (Best Match) for 7 past and 7 coming days, plus 72 h hourly data.
  - It sends a location rounded to about 1 km, caches for 30 min, and serves a copy up to 6 h old labelled stale if a refresh fails.
  - Points outside Mongolia are rejected.
- **`farm-rules.ts`.** All thresholds live in one place, each with its source or reasoning:
  - Frost: at or below 0 °C means avoid; 0–2 °C means watch.
  - Spraying: wind of 3–15 km/h and a Delta T of 2–8 °C (GRDC), with no rain for 2 h.
  - Planting: a minimum soil temperature per crop, three days in a row.
  - Harvest: dry, calm days.
  - Irrigation: the past-week ET₀ − rain balance and rain expected in the next 3 days.
  - Gusts of 15 m/s or more. Hail is shown only as a model weather code.
- **`farm-advisory.ts`.** Each card shows its level, a summary, the forecast values it used, and what it cannot know. When the soil is frozen all week, one off-season card replaces five identical ones.
- **Several saved fields.** Each field has a name, crop, picked location, optional planting date and the farmer's own maturity check. The old v1 single field moves over automatically; the untouched demo field is dropped.
- **Field notes** are kept, now per field.

### Measured

- **`/farmer` (Lighthouse mobile):** performance 97, accessibility 100 (was 93), CLS 0. JS is 181 KB, down from 191.
- **With a saved field:** CLS 0. Notes render only after the forecast settles, so the arriving cards never push them down; an earlier build measured 0.49.

## Phase 5 — deterministic missing-livestock estimate on the main map

### Removed

| What | Why |
| --- | --- |
| `livestock-probability.ts` (seeded Monte Carlo, 1 500 simulated animals, marching-squares contours) and its test | The requirement is a deterministic, transparent model. The new one gives the same kind of answer with a formula the herder can read, in under a millisecond. |
| `livestock-search-map.tsx` and its dynamic wrapper (a second MapLibre map inside the herder screen) | The estimate now lives on the main map. The herder screen shows a tile-free schematic, so it loads no map code. |
| The number field for the search distance (one 15 km default for every species) | Replaced by a slider with per-species defaults. Old drafts that still hold the untouched 15 km move to the species default. |

### Added

- **`livestock-species.ts`.** One commented config for all six species:
  - default search radius;
  - grazing spread (km²/h);
  - the wind speed at which drift starts, the drift per m/s above it, and a maximum;
  - walking speed along a heading the herder saw.
  - Shared constants: snow boost, sighting uncertainty and drift uncertainty.
- **`livestock-estimate.ts`.** A drifting 2-D Gaussian with no randomness:
  - The centre moves downwind hour by hour once the wind passes the species threshold, faster while snow falls.
  - A seen heading adds movement that fades over about 3 h.
  - The spread grows with √t, plus a share of the drifted distance along and across the drift.
  - It draws 50/80/95% rings with semi-axes σ·√(−2 ln(1−p)).
  - The herder's radius caps the centre and clips the rings, and the UI says when that happened.
- **Main map.**
  - The Herder screen's "Үндсэн газрын зураг дээр харах" link puts the zone on `/`.
  - The zone is an SVG layer above the weather field showing the rings, the search circle, the last-seen and earlier sightings, and the hourly path.
  - It comes with a legend card that includes a wind arrow.
  - Tapping the map and pressing "Сонгосон цэгийг сүүлд харсан газар болгох" moves the sighting and recalculates.
  - The card code loads only when a zone is shown.
- **Lite Mode.** The same card shows a north-up SVG schematic (rings, radius, sightings, scale bar, wind arrow) with no tiles.
- **Newer sightings.** "Дахин харсан бол нэмэх" keeps the old point (up to 5) and starts the estimate from the new one.
- **Assumptions to check** are listed under every estimate: terrain, water, fences, habits, the ~10–25 km model wind, and unvalidated speeds.
- **Tests.** 11 tests in `livestock-estimate.test.ts` cover:
  - the ring formula, calm growth with √t, and an exact 16 km storm drift;
  - the snow boost and drift cap;
  - horses versus sheep, and a seen heading;
  - radius clipping, nesting and determinism, and shifting winds;
  - the species config.
- **Unchanged.** "Хүн хайх" still never guesses a person's location from wind.

### Fixed along the way

- **Herder text.** Bold weights of 800–900 with the Arial stack fell back to Arial Black on Windows, which drew Cyrillic in a serif fallback. Herder weights are now capped at 700.

### Measured (production, Lighthouse mobile)

- **Scores.** `/` 95, `/herder` 98, `/farmer` 97, all with CLS 0. These match Phase 4.
- **Explorer cost.** Without a zone on the map, the explorer only reads a localStorage flag.

## Phase 6 — bad-weather notifications

### Removed

| What | Why |
| --- | --- |
| The herder "Мэдэгдэл" placeholder ("backend not configured") | Replaced by the real alert settings. |

### Added

- **`alert-rules.ts`.** All thresholds sit in one documented config, checked against the next 24 h of the Open-Meteo forecast. Each alert is labelled as a model estimate, not an official warning.
  - **Road:** at least 0.5 cm of snow in an hour or 3 cm in 24 h. Ice: freezing-rain codes, or at least 0.2 mm of liquid rain at −6 to +0.5 °C. Fog: visibility under 1 km or the fog code, for at least 2 h. Dust: CAMS surface dust of 500 µg/m³ or more. Wind: gusts of 15 m/s or more.
  - **Herder:** blizzard (snow with wind of 10 m/s or gusts of 15 m/s), cold of −35 °C or lower, a 10 °C drop from the same hour the day before, and gusts of 18 m/s or more.
  - **Farmer:** frost (0 °C or lower, May–September only), the hail codes 96 and 99, heavy rain (10 mm in an hour or 25 mm in 24 h), and gusts of 15 m/s or more.
- **In-app banner.** It appears in every mode for the saved location or the selected field. It is fixed in place, so it causes no layout shift. It loads only when a location is known and can be dismissed for the session.
- **`/alerts` page.** The herder "Мэдэгдэл" screen shows the same content.
  - Up to 3 places, each with its current alerts.
  - Alert types grouped by audience.
  - Explicit consent text, then the switch that turns push on or off.
  - Honest messages for unsupported browsers, iPhones where the app is not added to the home screen, blocked permission, and a server that is not configured.
- **Push backend.**
  - **Storage.** Upstash Redis through its REST API, with no SDK. It stores only rounded points, place names, alert types and the push keys, and records expire after 90 days.
  - **Check.** `POST /api/push/check` is protected by a timing-safe `CRON_SECRET` check. It dedupes each alert once per day, limits each subscription to 4 notifications a day, deletes subscriptions that return 404 or 410, and retries after temporary failures.
  - **Schedule.** A GitHub Actions workflow runs the check every 15 minutes.
  - **Service worker.** It handles `push` and `notificationclick`.
- **PWA.** A manifest and icons generated from the brand mark, plus Apple web-app meta tags. iOS delivers Web Push only to an installed web app (iOS 16.4 and later).
- **New dependency.** `web-push`, approved, with `@types/web-push`. `npm audit --omit=dev` reports 0 vulnerabilities.

### Tested

- **Unit tests.** 15 new tests: 11 for the rules and 4 for subscription parsing and the message.
- **Live data.** Scanning a grid of Mongolia found two false alerts, and both rules were tightened:
  - Road ice fired on −10 °C trace "drizzle".
  - The cold snap fired on the normal Gobi day–night swing.
- **End to end against local stand-ins** for Upstash and a push service: subscribe, unauthorized check, send, dedupe on the second run, 410 removal and unsubscribe all worked. The payloads were aes128gcm-encrypted with a VAPID header.

### Not tested

- A real phone receiving a notification. That needs the production keys and services.

### Measured (production, Lighthouse mobile)

- **Scores.** `/` 95, `/herder` 98, `/farmer` 97 (unchanged); `/alerts` 96–97 with accessibility 100. CLS is 0 everywhere.

## Phase 7 — NASA FIRMS fires

### Removed

| What | Why |
| --- | --- |
| The rectangle-only FIRMS request with one satellite and 24 h | A rectangle around Mongolia also covers Inner Mongolia and Buryatia, so foreign fires showed as Mongolian. One satellite misses passes. The list had no age or distance. |
| `normalizeFirmsCsv` and the fire types in the herder module | Moved to `src/features/fire/firms.ts`, together with the new fields. |

### Added

- **`src/features/fire/mongolia-outline.ts`.** Mongolia from Natural Earth 1:50m admin-0 (public domain), simplified to 216 points (about 3 km). It is 4 KB and used on the server only.
- **`firms.ts`.**
  - The CSV parser now also reads FRP and day/night.
  - It detects FIRMS error answers that arrive as HTTP 200 with plain text (for example "Invalid MAP_KEY.").
  - `isNearMongolia`: inside the outline or within 25 km of the border.
  - Mongolian age text ("3 цагийн өмнө") and confidence labels.
- **`/api/fire-hotspots`.**
  - Three VIIRS products over 48 h, merged, deduplicated, filtered and sorted newest first.
  - 15 min cache, with a copy up to 3 h old marked stale if FIRMS fails.
  - Clear messages for a missing key, a wrong key, a partial failure (one satellite missing) and a complete failure.
- **Herder "Гал түймэр" screen.**
  - Distance from the user's location (device, place search or saved), with filters of 50/100/200/500 km or all of Mongolia and 6/24/48 h.
  - A summary such as "2 дулааны цэг · хамгийн ойр нь 36 км баруун хойд".
  - Each detection shows the nearest soum, distance and direction, age and local time, confidence, FRP, day/night and the satellite.
  - Without a key the filters are hidden and the screen says why.
- **Tests.** 4 new tests: the parser, error answers, the border filter (Ulaanbaatar, Zamyn-Üüd and Kyakhta are kept; Beijing, Irkutsk, Ürümqi and Inner Mongolia are dropped), and the age and confidence wording.

### Not tested

- **Real FIRMS data.** No MAP_KEY was available, so the list UI was checked with a fixture injected by the test tool, not by the app.

### Measured

- **Lighthouse mobile.** `/` 95, `/herder` 98, `/farmer` 96–97, all with CLS 0.


## Clean-up and performance check

### Removed

| What | Why |
| --- | --- |
| Three Lighthouse HTML reports at the repo root (~1.9 MB) | One-off measurement output from November; not source. |
| `PERFORMANCE_REPORT.md`, `docs/performance/LIGHTHOUSE_REPORT.md` | Old measurements of code that no longer exists. Current numbers are listed per phase in this file. |
| `HERDER_MODE_RESEARCH.md`, `HERDER_MODE_2_REPORT.md`, `FARMER_MODE_RESEARCH.md` | They described typed coordinates, the Monte Carlo search and the synthetic farmer demo, all since replaced. Current behaviour is in `PROJECT_ARCHITECTURE.md`; the sources for each threshold sit next to it in the code. |
| `WebVitalsReporter` | Its endpoint was never built, yet its ~4 KB of `web-vitals` code shipped on every page. |

### Measured (production build, Lighthouse 12.8 with simulated slow 4G)

| | Mobile | Desktop |
| --- | --- | --- |
| `/herder` | 98 | 100 |
| `/farmer` | 97 | 100 |
| `/` | 93–95 | 98–99 |

- **Blocking: JavaScript.** With JavaScript blocked, `/herder` scores 100 with an LCP of 1.36 s. With it, the React and Next.js runtime (~117 KB gzip, the same on every page) adds about 1 s to the simulated mobile LCP. The text is painted at 0.44 s in the real trace.
- **Not adopted: inlined CSS** (`experimental.inlineCss`). It improved FCP but made TBT less stable, and the average mobile score did not rise.
- **Scores far below these** usually come from three measurement conditions rather than the build:
  - `npm run dev`, which ships React's development build and HMR;
  - browser extensions, as seen with Edge;
  - the Vercel preview toolbar.

## Cloudflare migration (Workers Free plan)

The backend moved from Vercel to one Cloudflare Worker. Every API path, query parameter and response shape is unchanged. See `CLOUDFLARE.md` and ADR-024 to ADR-026.

### Removed

| What | Why |
| --- | --- |
| `src/app/api/**` (9 Next.js route handlers) | Ported to `worker/routes/*`. |
| `src/lib/upstash.ts`, `src/features/alerts/push-config.ts` | Upstash Redis replaced by D1 (`worker/push/store.ts`). |
| `.github/workflows/weather-alerts.yml`, `CRON_SECRET` | Replaced by the Worker's own cron and the JobRunner; there is no public "check" endpoint any more. |
| `web-push`, `@types/web-push` | Replaced by a WebCrypto implementation (`worker/push/webpush.ts`) with no dependencies. |
| `.env.example` | Replaced by `.dev.vars.example`. |
| `src/app/manifest.ts` | Replaced by the static `public/manifest.webmanifest` (same content), which a static export needs. |
| `cacheComponents`, `partialPrefetching`, the server-side `"use cache"` hero fetch | These cannot be used in a static export. The hero is now rendered by the JobRunner and injected at the edge. |

### Added

- `wrangler.jsonc`, `worker/` (routes, three Durable Objects, jobs, push), `migrations/0001_push.sql`, and `scripts/write-asset-headers.ts`, which generates `out/_headers` from `worker/security.ts`.
- `src/features/weather-explorer/live-updates.ts`: a WebSocket that is open only while the page is visible. When a new grid is stored, the map reloads it. It is off in data-saver mode.
- New dev dependency: `wrangler`. No runtime dependency was added; `web-push` was removed.

### Measured

- **Checks.** `npm run typecheck` and `npm run lint` pass. `npm test` passes 84 of 84; the new tests are `tests/push-store.test.ts`, which runs D1 queries on `node:sqlite` with the real migration, and `tests/webpush.test.ts`, which does an RFC 8291 decrypt and a JWT verify. `npm run build` passes.
- **Local `wrangler dev`.**
  - The cron ran every pipeline.
  - `/api/weather-grid` returned 232 KB with 24 steps, and 304 on a repeat request with its ETag.
  - Point forecast: 0.5 s cold, 26 ms cached.
  - Push: subscribe and delete work. A cross-site request gets 403. The 11th write in a minute gets 429.
  - WebSocket: pong in 34 ms. A new grid reached the open page in about 1.7 s.
- **CPU per job task** on real Open-Meteo data, against the Free plan's 10 ms:
  - grid batch: 1.1–1.8 ms;
  - grid assemble: 4.3 ms;
  - hero render: 0.2 ms;
  - one push encryption: 0.9 ms.
  
  The grid was built in a single request before. That took 16–25 ms, which is why the jobs are split into tasks.
- **Lighthouse mobile `/`** (local Worker): 97, LCP 2.58–2.60 s, CLS 0, TBT 51–72 ms. The baseline before was 97 with an LCP of 2.88 s. Swapping the edge hero for an identical React copy after hydration had cost 93 and 3.09 s, so that swap was removed (ADR-026).

### Not tested

- A real deploy, the remote D1 migration and delivery through real push services. These need the owner's Cloudflare account, and the D1/KV ids in `wrangler.jsonc` are still placeholders.
- The Cache API on a custom domain, because `caches.default` does nothing locally and on `workers.dev`.

## Herder livestock search: terrain and water (phase 2)

### Added
- **Elevation.** 504 static tiles in `public/data/dem` (1°×1°, 50×50 int16 m, 5 KB each, 4.1 MB in all), built by `scripts/data/build-dem-tiles.py` from the AWS Terrain Tiles (SRTM, GMTED2010; public domain), averaged to 0.02° (~2 km). Spot checks: Ulaanbaatar 1315 m, Khövsgöl lake 1642 m, Uvs lake 759 m, Dalanzadgad 1469 m.
- **Water.** `public/data/mn-water.json`: 68 river lines and 39 lakes from Natural Earth 10m (public domain), 79 KB, 25 KB gzip, with Mongolian names for the main ones.
- **Model** (`livestock-estimate.ts`, `terrain.ts`):
  - a herd driven up a slope steeper than 80 m/km loses the uphill part of its drift and slows;
  - when the ground upwind is at least 60 m higher within 1.5 km, the drift is cut to 30% (shelter in the lee);
  - in calm hours horses drift downhill and goats uphill on slopes of 10 m/km or more;
  - from May to October, rivers and lakes stop the walk; in frozen months they are crossed.
- **UI.** The estimate lists hours spent turning, sheltering and stopped at water, names the nearby rivers and lakes, and the schematic draws them. If the tiles fail, the estimate runs without terrain and says so.
- **Loading.** Only the 1–12 tiles a search needs (5–60 KB) and the water file, after "Хаана байж болохыг тооцох". Nothing extra on page load.

### Changed
- The first version fetched a 25×25 grid from the Open-Meteo Elevation API through a new `/api/terrain` Worker route. The upstream returned 429, so the route was removed and replaced by static tiles. No API path from before phase 2 changed.

### Checks
- `npm run typecheck` and `npm run lint` pass. `npm test` passes 96 of 96; `tests/livestock-terrain.test.ts` adds 8 tests. `npm run build` passes.
- Local `wrangler dev`: a tile returns 200 (5000 bytes, cached for a day), a tile outside the area 404.
- Headless Chrome at 390 px, with a real weather request: horse in the Khangai and sheep by Khövsgöl lake. In both cases the terrain note was shown, the lake was drawn, and there were no console errors.

### Not tested
- The rules against real herd tracks. The tiles' ~2 km cells smooth out small gullies and cliffs, and fences and small streams are not in the data.

## Herder livestock search: natural zone and season (phase 3)

### Evidence
- The plan was to tune the model per natural zone or aimag. The most direct source, a 2026 GPS study of sheep in Arkhangai (forest steppe), Töv (steppe) and Govisümber (desert steppe), found no real difference in daily walking distance between the zones: 4–7 km/day in summer–autumn and 3.5–5 km/day in winter–spring. It used 6 and 4 km/day for all zones (Lkhamaachin et al. 2026, doi:10.3389/past.2026.15693).
- An Altai GPS study reports 13–14 km/day for sheep and goats, but it measured distance differently, so it was not used as a zone factor.
- The owner chose the evidence-based option: season, not zone, sets the grazing spread. The zone is shown, and a forest rule is added as a labelled assumption.

### Added
- **Zone map.** `public/data/mn-zones.json`: RESOLVE Ecoregions 2017 (CC-BY 4.0) grouped into high mountain, taiga and mountain forest, forest steppe, steppe, desert steppe and desert. It covers 0.1° cells over 40–54° N, 86–122° E: 9.8 KB, 3 KB gzip. Spot checks: Ulaanbaatar forest steppe, Dalanzadgad and Khovd desert steppe, Choibalsan steppe, Otgontenger high mountain. Ecoregions are coarse; Khatgal falls in high mountain.
- **Season.** From November to April the grazing spread uses 4/6 of the summer distance. The species values are taken as summer–autumn.
- **Forest.** Inside taiga and mountain forest, wind drift is halved. This is an assumption, and the UI says so.
- **UI.** The note under the estimate names the zone and the season and says when the forest rule applied. "Яаж тооцсон" cites both sources, and the assumption list says the zone grid is coarse.

### Checks
- `npm run typecheck` and `npm run lint` pass. `npm test` passes 101 of 101; `tests/livestock-zones.test.ts` adds 5 tests. The shared test weather in `livestock-estimate.test.ts` moved from November to July, so those tests still check the summer formula. `npm run build` passes.
- Headless Chrome at 390 px with real weather: horse in the Khangai (forest steppe), sheep near Dalanzadgad (desert steppe) and yak west of Khövsgöl (taiga). Each showed its zone and the winter note, with no console errors.

### Not tested
- The forest factor against real herds, and whether the season ratio from sheep holds for other species.

## Herder livestock search: always a fan

- **Change.** In light wind the zone was a circle. Now the herd grazes away along one direction in calm hours, so the zone always starts narrow at the sighting and widens. The direction is the heading the herder saw, else downwind of the last 7 days' wind, else toward the camp. Its width follows how steady that wind was (ADR-030).
- **UI.** The note names the direction and its source. "Яаж тооцсон" explains the rule, and the assumption list reminds the herder that the animals may have gone the other way.
- **Checks.** typecheck and lint pass. `npm test` passes 103 of 103: the calm test now checks a fan east of a light west wind growing with √t; new tests cover cancelling winds (circle) and the past week's wind setting the direction. `npm run build` passes. In headless Chrome, a horse in the Khangai gave a fan east that bent north downhill; a sheep near Dalanzadgad gave a wide fan to the south-west under changeable wind. No console errors.

## Farmer mode: icons, plain days, less text

- **Days.** Dates such as "12/20" became "өнөөдөр", "маргааш", "нөгөөдөр" and weekday names; more than three days read "энэ 7 хоногт N өдөр" (`relativeDayMn`, `daysListMn`, `fromDayMn`, `windowMn` in `farm-advisory.ts`, with tests).
- **Advice.** Each card shows an icon, the title, a level shape (✓, !, ×) and one short line, e.g. "Маргааш 10–14 цаг шүршиж болно." Numbers, rules and caveats moved to "Дэлгэрэнгүй" (`moreMn`, `basisMn`, `unknownsMn`). A test keeps every line at 70 characters or fewer, with no "12/20" style dates.
- **Week.** A row of day tiles (day, sky icon, high/low, rain, frost mark in the growing season). The full table and the sources moved into "Дэлгэрэнгүй".
- **Icons.** Nine new line icons in `public/icons.svg` (sun, partly cloudy, cloud, rain, snow, storm, sprayer, wheat, alert), each 200–440 bytes. The unclear cow head for "Мал хайх" became a sheep. The sprite is 11.8 KB, 2.4 KB gzip, one cached file; farmer mode loads no weather images.
- **Checks.** typecheck and lint pass, `npm test` passes 105 of 105, and `npm run build` passes. Headless Chrome at 390 px on /farmer (Darkhan, potato, December) and /herder showed no console errors.

## Herder mode: social-feed layout

- **Home.** A "Мал алга болсон уу?" bar with 105, note and weather actions, six round shortcuts, then cards: hazards in the next 24 h, current weather, the unfinished livestock search, and up to three notes saved on this phone.
- **Navigation.** Five bottom tabs on phones, a side column from 900 px, emergency numbers on the right from 1200 px. New "Цэс" screen with every section and the light/dark switch. The phone's back button now moves between screens.
- **Screens.** Every existing screen, storage key and `#livestock` / `#hazards` link is kept. Headings are shorter; hazard times read "маргааш 04:00".
- **Checks.** typecheck and lint pass, `npm test` passes 108 of 108, `npm run build` passes. Headless Chrome on a local Worker with no sideways scroll and no console errors: home at 320, 360, 390, 768 and 1280 px, in light and dark; the other 11 screens at 390 px in light. Alerts and a failed alert request were checked with mocked responses. With a 4x slower CPU (no network throttling): LCP 0.2–0.7 s, CLS 0–0.02 (two runs), 154 KB of compressed JS.
- **Not tested.** Real phones.

## Herder mode: fewer screens, no error after a deploy

- **Cause.** A deploy removes the old script files. In a tab opened before it, tapping "Мал хайх" asked for a file that no longer existed and showed the error page; "Дахин оролдох" could not help. Reproduced on the live site by blocking those files.
- **Fix.** The error page reloads once for a missing file and returns to the same screen (`src/lib/chunk-reload.ts`); a second failure within a minute is shown, so it cannot loop. Livestock search and help are also loaded 4 s after the page opens (not with Save-Data), so they open in an old tab and without a network.
- **Removed.** "Замын нөхцөл" and "Тэмдэглэл бичих", with their cards, code and tests. Notes already saved stay in the browser until the user clears local data.
- **Messages.** When Open-Meteo refuses a request, the text no longer blames the herder's network.

## Herder mode: tell households near the missing-livestock zone

- **Owner.** After the zone is estimated, "Ойролцоох айлуудад мэдэгдэх" takes a phone number and consent, sends a notice, and shows how many phones it was sent to. "Мал олдсон" wipes the details and tells the same people. If the zone changes, a new notice replaces the old one.
- **Receivers.** People who turned on "Ойр хавьд мал алга болсон" and saved a place inside the zone or within 5 km of it. The text gives the distance and direction from their own place. The link opens `/herder#lost=<id>` with the animals, a call button and the zone on a map. A card on the home feed asks people to turn it on.
- **Push was broken before this change.** The service worker never finished installing, on the live site too: it read file names from the page with a trailing backslash, got 404 and gave up, so no browser could subscribe. Fixed in `public/sw.js`, with tests.
- **Map.** The zone is drawn before the map tiles arrive, and only nearby tiles are downloaded.
- **Checks.** typecheck and lint pass, `npm test` passes 120 of 120, `npm run build` passes. On a local Worker with Chrome at 390 px: opting in, a notice accepted by Google's push service for one browser, "found" accepted for the same browser, the notification handler displaying the message, the owner's form, and the neighbour's screen with tiles blocked and allowed.
- **Not tested.** Real phones, iPhones, and arrival of a push over the network: the test browser did not list it. Migration 0002 was applied to the live database on 2026-12-21; the code still has to be deployed.
- **Limits.** The sender's phone number is not verified. "Sent" means accepted by the push service, not read.

## Weather when the server is over the Open-Meteo limit

- **Cause.** On 2026-12-21 the live Worker got 429 while the same request from a home network got 200. The limit counts per address, and the Worker shares its address with other sites.
- **Change.** When a weather route answers 502, the phone asks Open-Meteo itself (ADR-034). No new provider, account or cost.
- **Checks.** typecheck and lint pass, `npm test` passes 123 of 123, `npm run build` passes. In headless Chrome with all five weather routes forced to 502, the herder home and weather screens, the livestock zone with its notice card, the farmer page and the citizen forecast loaded real data.
- **Not covered.** The map grid keeps its last good copy, and push weather alerts stop, until the Worker can fetch again.

## Farmer mode: advice that follows the season and the wheat stage

- **Problem.** A wheat field added in December was told "Хүчтэй салхи, мөндөр орохгүй" and given its details. Hail in winter means nothing to a farmer, and the advice ignored what is growing.
- **Research.** Spring wheat in Mongolia is sown in May and harvested in September (World Bank 1995; FAO GIEWS); soil moisture at germination and tillering matters most (World Bank 1995), and water shortage hurts most at flowering (Alberta Agriculture). Most hail falls in June–August (Lkhamjav et al. 2017). Freeze injury depends on the stage: about −11 °C at tillering, −2 °C at boot, −1 °C at flowering, −2 °C at dough (US extension guides). NAMEM publishes sowing advisories each spring (seed depth 5–6 cm in moist soil, 7–8 cm in dry, 2023).
- **Change.** Winter: one card, "Талбай амарна. Тариалалт ихэвчлэн 5-р сард, ~5 сарын дараа", details on what to check in April. Wheat: a stage picker in the field header; the first card names the stage and the one thing that matters; only the cards for that stage follow; frost uses the stage's injury temperature. Hail only May–September; no "cover it" line for wheat.
- **Checks.** typecheck and lint pass, `npm test` passes 130 of 130 (8 new farmer tests), `npm run build` passes. Headless Chrome at 390 px: the live December forecast for Darkhan showed one winter card and no hail; December data moved to June showed flowering wheat with a frost warning at −1.5 °C, hail, spraying and irrigation. No sideways scroll.
- **Limits.** The stage dates and frost temperatures are not from Mongolian trials. The forecast gives 2 m air, not canopy temperature.

## Notification settings: less text

- **Change.** The disclaimer, the storage terms and the limits moved behind "Яаж ажилладаг вэ?" and "Юу хадгалах вэ?"; nothing was removed. The screen lists only the reader's own group (herder, farmer or road); the others are under "Бусад", with a count of those already chosen. "✓ Мэдэгдэл асаалттай" shows when push is on.
- **Checks.** typecheck, lint, `npm test` (130 of 130) and `npm run build` pass. Headless Chrome at 390 px on /herder#notifications and /alerts#farmer, no sideways scroll.
