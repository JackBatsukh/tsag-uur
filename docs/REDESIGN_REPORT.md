# UI/UX redesign — before/after report

Branch `redesign` (commits `9b4890d` … `1f8b15f`), 2026-12-13 to 2026-12-14.
Design rules: `DESIGN.md`. Architecture decisions: `PROJECT_ARCHITECTURE.md` (ADR-020 … ADR-023).

## Performance (production build, Lighthouse 12.8.2, localhost)

Before = baseline on 2026-12-13, median of 3. After = median of 5 (home: interleaved
A/B runs against the Phase 1 build after Phase 7).

| Route | Mobile before | Mobile after | Desktop before | Desktop after |
|---|---|---|---|---|
| `/` | 95 | 97 (LCP 2.55 s, TBT ~45 ms) | 99 | 100 |
| `/herder` | 98 | 98 (LCP 2.37 s) | 100 | 100 |
| `/farmer` | 96 | 98 (LCP 2.38 s) | 100 | 100 |
| `/alerts` | 96 | 97 | 100 | 100 |
| `/offline` | 97 | 97 | 100 | 100 |
| `/researcher` | — (new) | 99 | — | 100 |

CLS is 0 on every route on mobile. Accessibility, best practices and SEO are 100 on
every route (light; the dark run also scored 100, but whether the dark flag took effect
in headless Chrome could not be confirmed; dark token contrast was checked by hand,
all text pairs ≥ 4.5:1).

These are lab numbers on a fast machine with simulated throttling. Real-phone field
data (p75) is still needed.

## What changed, by phase

1. **Tokens, dark mode, type, icons.** One token set in `globals.css`, dark mode on
   `.ds` roots (Авто / Цайвар / Харанхуй), Onest subset to the UI's characters
   (incl. Ө Ү), 16 weather icons with one WMO code table.
2. **Shared shell.** One `AppBar` with the mode switcher, one `BottomNav`, a
   three-snap `BottomSheet` on phones that becomes a side panel on desktop.
3. **Citizen home.** Map + sheet; a forecast hero for the chosen place, 48-hour SVG
   chart, 10-day range bars, "now" tiles, explicit source line. New additive
   endpoint `/api/point-forecast`; Ulaanbaatar's forecast is server-rendered.
4. **Herder.** Rebuilt on tokens with dark mode; shared nav kept on desktop as a
   floating bar so SOS is always one tap away.
5. **Farmer.** Rebuilt on tokens with dark mode; advice levels as text + edge colour.
6. **Researcher and states.** Honest "coming later" page listing the real data
   sources; Mongolian 404; alerts page and banner on tokens.
7. **Living sky.** Drifting clouds and a breathing glow after load (transform only;
   off in Lite Mode and for reduced motion); night icons readable on light surfaces.
   WebGL/3D deferred (ADR-022).
8. **Performance pass.** See below.

## Performance work that mattered

Mobile Lighthouse simulates a slow 4G link where the first six requests share the
bandwidth, so request count mattered more than bytes:

- One stylesheet per page: home went from 6 render-blocking CSS files to 4.
- Shared `globals.css` kept under one round trip (hero sky tokens moved to the hero).
- Forecast lists load by dynamic import at idle; the 65 KB map grid after they render.
- No prefetch of other modes from the brand link.
- Earlier phases: WebP icons instead of SVG `<img>` (each SVG was a document), static
  skeletons, flat hero colour until load, font applied only on later visits.

## Not done / known limits

- Map base tiles stay light in dark mode.
- Real-device field measurement (p75 LCP/INP) has not been done.
- Researcher tools (CSV export, model comparison) do not exist yet.
