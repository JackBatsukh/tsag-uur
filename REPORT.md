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
