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
