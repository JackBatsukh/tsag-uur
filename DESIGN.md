# Tsag-uur design system — "Тэнгэр"

Status: redesign phases 1–8 complete (see docs/REDESIGN_REPORT.md). Source of truth for values: `src/app/globals.css`
(shared tokens and components) and each mode's stylesheet. This file explains them.

## Principles

- Glanceable first: place, big temperature, condition and any warning in one second.
- Mongolian first. Short sentence-case labels, no tracked capitals.
- Honest data: every value says what it is (forecast, observation, estimate, demo),
  where it comes from and when it was updated. Colour is never the only signal.
- Light on weak phones: CSS and static files before JavaScript; no blur filters,
  no layout animation, nothing heavy before the main content.

## Colour

Light is the default; dark follows the OS or the user's choice (`Авто / Цайвар /
Харанхуй`, `src/components/theme-switch.tsx`, stored under `tsag-uur-theme`).
An inline script in `app/layout.tsx` sets `html[data-theme]` before first paint.

Dark tokens apply only to pages that render a `.ds` root (`:root[data-theme=dark]:has(.ds)`).
Every page now has one: home `.explorer`, `.herder-app`, `.farmer-app`,
`.alerts-page`, researcher, offline, error and 404.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #f3f6f9 | #0b1320 | page background |
| `--surface` | #ffffff | #121c2b | panels, bars |
| `--surface-2` / `-3` | #f7f9fb / #ebf0f5 | #172334 / #1e2b3e | wells, segmented track |
| `--ink` | #0f1a24 | #e8eef5 | primary text |
| `--ink-2` | #3d4b57 | #b6c2cf | secondary text |
| `--ink-3` | #56636f | #95a2b0 | labels, sources |
| `--line` / `--line-strong` | #dce3ea / #b9c5d0 | #243246 / #3a4c63 | hairlines, input borders |
| `--accent` (Иргэн) | #1d5fd1 | #7aa7ff | links, primary actions |
| `--accent` (Малчин, `data-mode="herder"`) | #a0510a | #f0a65a | steppe ochre |
| `--accent` (Тариаланч, `data-mode="farmer"`) | #17713a | #6fcf8e | field green |
| `--warn`, `--danger`, `--ok` (+ `-bg`) | see CSS | see CSS | status |
| `--kind-*` | forecast / observation / estimate / demo | | data-kind badges |

Measured contrast (WCAG): every text token is ≥ 5.0:1 on its background
(lowest: herder accent on its soft fill, 5.00; dark `--ink-3` on `--surface-3`, 5.49).

Sky gradients for the condition-reactive hero: `--sky-day`, `-dawn`, `-dusk`,
`-night`, `-overcast`, `-rain`, `-snow`, `-dust`, plus `--sky-ink-light/-dark`
(the text colour each sky names). They live on `.hero` in
`src/features/weather-point/point-forecast.css`, not in globals.css (see
"Performance rules"). The hero paints a flat middle stop (`--hero-flat`) until
`html.fx` is set after load; only then the gradient, the soft glow and the slow cloud drift appear
(drift off in Lite Mode and for reduced motion).

Mode tones: herder section icons are filled circles (`.round-icon` + `.tone-*`), a white
icon on a fixed dark tone in both themes; the text beside them is always `--ink`,
so contrast never depends on the tone. Livestock search
zones keep fixed data colours (orange to dark red) in both themes, each with
its own line style and a legend label.

## Type

- **Onest** variable (SIL OFL, `src/app/fonts/`), subset to the characters the UI
  uses (Latin, digits, Cyrillic with Ё Ө Ү, °, ·, −, dashes, quotes, arrows): one
  28 KB file. The full Google subsets were 88 KB and cost 5 mobile Lighthouse points.
- First visit: the page paints in the system font; Onest is applied when idle
  2.5 s after load and is then cached. Later visits use it from the first paint.
- Scale (rem): 0.75 · 0.875 · 1 · 1.125 · 1.375 · 1.75 · 2.5 · hero `clamp(4.25, 19vw, 6.5)`.
  Nothing below 12 px (`--text-xs`), which is for sources and captions only.
- Weights: 400 body, 500 labels, 600 values and buttons, 700 headings.
- Numbers: `.num` / `.tile__value` use tabular figures (`tnum`) so values do not jitter.

## Space, radius, elevation, motion

- Space: 4 px steps, `--s-1` (4) … `--s-16` (64).
- Radius: `--r-sm` 6, `--r-md` 10 (controls), `--r-lg` 16 (panels), `--r-xl` 24 (sheets), `--r-pill`.
- Elevation: `--e-1` (controls), `--e-2` (floating panels), `--e-3` (sheets, menus). Short, unblurred-looking shadows; none on long lists.
- Motion: 150 / 220 / 300 ms, `--ease`; transform and opacity only. `prefers-reduced-motion` turns it off.

## Components (CSS classes)

| Class | What |
|---|---|
| `.btn` + `--primary`, `--secondary`, `--ghost`, `--danger` | 44 px min height, one primary per screen |
| `.icon-btn` | 44 × 44 icon button; always with `aria-label` |
| `.seg` | segmented control; active item by `aria-current`, `aria-pressed` or `aria-checked` |
| `.chip` | small filter / status chip |
| `.badge[data-kind]` | data kind: forecast (default), observation, estimate, demo, stale; dot + text |
| `.panel` | the one flat surface |
| `.tile-grid` + `.tile`, `.tile__value`, `.tile__note` | bento detail tiles separated by hairlines |
| `.notice[data-tone]` | warning (default) or danger message |
| `.skeleton` | static loading block (no shimmer: an animated gradient delayed the first frame by ~200 ms on slow phones) |
| `.label`, `.muted`, `.source-note`, `.num` | text helpers |
| `.state-page` | offline, error, 404 and researcher pages |
| `.bottom-nav` (`BottomNav`) | the phone nav of the citizen and farmer modes; 3–5 items, active = pill + bold label + `aria-current`/`aria-pressed`; `tone: "danger"` for SOS; `fixed`. Herder mode has its own `.herder-nav` |
| `.sheet` (`BottomSheet`) | home phone sheet with peek / half / full snaps, drag with fling, grip button (click, ArrowUp/Down); a static side panel at ≥ 900 px |
| `.hero` | sheet header: place, big temperature, icon, condition, feels-like, max/min |
| `.fc-section` | forecast list sections (48 h chart, 10 days, now tiles); `content-visibility: auto` after the first |
| `.mode-nav` | mode switcher in the app bar; `.mode-nav__roomy` tabs (Судлаач) hide under 40rem unless current |

Focus: 3 px `--focus-ring` outline, 2 px offset, on every interactive element.
Touch targets: `--tap` = 44 px.

## Herder mode layout (social feed)

A familiar social-feed structure, without copying any brand's name, logo or colours.

- **Phone:** top bar (brand, mode, bell), grey page, full-bleed white cards 8 px apart,
  five fixed tabs: Нүүр, Мал хайх, Аюул, Тусламж, Цэс.
- **≥ 43.5rem:** a centred 42.5rem column of rounded cards. **≥ 56.25rem:** the tabs become a
  side column with every screen. **≥ 75rem:** emergency numbers in a right column.
- **Card (`.post`):** round section icon, title, one grey line (place, time, source), body,
  then a row of 1–2 actions.
- No road or note-taking screens: the owner removed both (2026-12-21).
- `herder-sections.tsx` names every screen once (title, short name, icon, tone); tabs,
  shortcuts, side column and menu all read it.

## Icons

- **UI icons:** line sprite `public/icons.svg`, `<SpriteIcon name=… />`, `currentColor`.
- **Weather icons:** 16 3D-style SVGs in `public/wx/` (clear-day, clear-night,
  partly-day, partly-night, cloudy, overcast, fog, drizzle, rain, heavy-rain,
  freezing-rain, snow, heavy-snow, thunder, dust, wind). Gradients and soft
  ground shading, no filters. Authored as SVG by `scripts/generate-weather-icons.mjs`,
  shipped as 128 px WebP (`scripts/rasterize-weather-icons.mjs`, ~41 KB for all
  16): each SVG `<img>` is its own document in Chrome and 22 of them slowed the
  first frame. `<WeatherIcon code|name isDay size label />`; WMO code mapping in
  `src/lib/weather-code.ts`.

## Breakpoints

360 (smallest supported phone) · 600 (large phone) · 900 (tablet, side panel
appears) · 1200 (desktop). Layouts are mobile-first; desktop is not a squeezed
phone and the phone is not a squeezed desktop.

## Performance rules (measured, mobile Lighthouse, slow 4G simulation)

- **Count render-blocking stylesheets.** Each CSS file a component imports
  becomes its own chunk and request. On the simulated link the first six
  requests share 1.6 Mbps, so one extra small stylesheet or ~400 bytes more in
  `globals.css` pushed the main JavaScript ~150 ms later (LCP +150 ms, −1 to −2
  points). Page-only styles are imported from the page (`src/app/page.tsx`
  imports the sheet, forecast and explorer CSS together); shared component CSS
  goes in `globals.css` only when every page needs it.
- **Keep the first frame cheap.** No animated gradients, blur, big radial
  gradients or SVG `<img>` before load; decoration waits for `html.fx`.
- **Code that renders only after idle loads after idle.** The forecast lists
  are a dynamic `import()` fired from `requestIdleCallback`.
- **No prefetch of other modes** (`prefetch={false}` on every mode link and the
  brand link): a weak phone should not download the home map bundle while it
  opens the farmer page.
