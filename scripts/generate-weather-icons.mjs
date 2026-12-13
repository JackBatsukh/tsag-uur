// Generates the 3D-style weather icon set in public/wx/*.svg.
// Run: node scripts/generate-weather-icons.mjs
// Each icon is a self-contained SVG (own gradients, no filters) so it can be
// used as a cached <img>; gradients and soft shading give depth without blur
// filters, which are costly to paint on weak phones.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const OUT = path.join(import.meta.dirname, "..", "public", "wx");

const CLOUD_PATH = "M19 46H46A10 10 0 0 0 47.6 26.1A14 14 0 0 0 21.2 23.4A11.5 11.5 0 0 0 19 46Z";

const defs = {
  sun: `<radialGradient id="sun" cx=".38" cy=".34" r=".75"><stop offset="0" stop-color="#FFF4B8"/><stop offset=".45" stop-color="#FFC93C"/><stop offset="1" stop-color="#F08C00"/></radialGradient><radialGradient id="glow"><stop offset=".55" stop-color="#FFC93C" stop-opacity=".35"/><stop offset="1" stop-color="#FFC93C" stop-opacity="0"/></radialGradient>`,
  moon: `<linearGradient id="moon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3F5FF"/><stop offset="1" stop-color="#97A5DA"/></linearGradient>`,
  cloud: `<linearGradient id="cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".7" stop-color="#E3EAF2"/><stop offset="1" stop-color="#C5D1DE"/></linearGradient>`,
  cloudDark: `<linearGradient id="cloudDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9D3DF"/><stop offset=".7" stop-color="#97A6B8"/><stop offset="1" stop-color="#74859A"/></linearGradient>`,
  shade: `<radialGradient id="shade"><stop offset="0" stop-color="#1E293B" stop-opacity=".22"/><stop offset="1" stop-color="#1E293B" stop-opacity="0"/></radialGradient>`,
  drop: `<linearGradient id="drop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7CC0FF"/><stop offset="1" stop-color="#1D6FE0"/></linearGradient>`,
  bolt: `<linearGradient id="bolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE066"/><stop offset="1" stop-color="#F59F00"/></linearGradient>`,
  fog: `<linearGradient id="fog" gradientUnits="userSpaceOnUse" x1="12" y1="0" x2="52" y2="0"><stop offset="0" stop-color="#CBD5E1"/><stop offset=".5" stop-color="#F1F5F9"/><stop offset="1" stop-color="#94A3B8"/></linearGradient>`,
  dust: `<radialGradient id="dust" cx=".4" cy=".4"><stop offset="0" stop-color="#F3D9A4"/><stop offset="1" stop-color="#C08A3E"/></radialGradient>`,
  wind: `<linearGradient id="wind" gradientUnits="userSpaceOnUse" x1="8" y1="0" x2="54" y2="0"><stop offset="0" stop-color="#B7D4F0"/><stop offset="1" stop-color="#4C8DD6"/></linearGradient>`,
};

const ground = (cx = 32, cy = 56, rx = 18) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="3" fill="url(#shade)"/>`;

function sun(cx, cy, r) {
  return `<circle cx="${cx}" cy="${cy}" r="${r * 1.55}" fill="url(#glow)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#sun)"/><ellipse cx="${cx - r * 0.35}" cy="${cy - r * 0.42}" rx="${r * 0.32}" ry="${r * 0.2}" fill="#fff" opacity=".55" transform="rotate(-30 ${cx - r * 0.35} ${cy - r * 0.42})"/>`;
}

function moon(cx, cy, r) {
  // Crescent: a disc with a second, offset disc cut out by a mask.
  return `<mask id="crescent"><rect width="64" height="64" fill="#fff"/><circle cx="${cx + r * 0.55}" cy="${cy - r * 0.35}" r="${r * 0.86}" fill="#000"/></mask><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#moon)" stroke="#6E7CB8" stroke-width="1.2" mask="url(#crescent)"/><circle cx="${cx - r * 0.45}" cy="${cy + r * 0.2}" r="${r * 0.12}" fill="#9AA6D1" opacity=".5"/>`;
}

function cloud(dx = 0, dy = 0, scale = 1, dark = false) {
  const fill = dark ? "url(#cloudDark)" : "url(#cloud)";
  return `<g transform="translate(${dx} ${dy}) scale(${scale})"><path d="${CLOUD_PATH}" fill="${fill}"/><path d="M23 29.5a9 9 0 0 1 8-5.2" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none" opacity="${dark ? 0.35 : 0.9}"/><path d="M20 45.2h26" stroke="#5B6B80" stroke-opacity=".18" stroke-width="1.6" stroke-linecap="round"/></g>`;
}

const drops = (points) => points.map(([x, y]) => `<path d="M${x} ${y}l-2.2 6" stroke="url(#drop)" stroke-width="3.2" stroke-linecap="round"/>`).join("");
// Six-armed flake: a blue outline stroke under a white one.
const FLAKE = "m0-2.6v5.2m-2.25-3.9 4.5 2.6m-4.5 0 4.5-2.6";
const flakes = (points) => points.map(([x, y]) => `<path d="M${x} ${y}${FLAKE}" stroke="#7FAEE6" stroke-width="3" stroke-linecap="round"/><path d="M${x} ${y}${FLAKE}" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>`).join("");
const bolt = `<path d="M34 41l-6 10h5l-3 9 10-13h-5.5l3.5-6Z" fill="url(#bolt)" stroke="#B45309" stroke-width=".8" stroke-linejoin="round"/>`;

function svg(useDefs, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><defs>${useDefs.map((key) => defs[key]).join("")}</defs>${body}</svg>\n`;
}

const ICONS = {
  "clear-day": svg(["sun", "shade"], `${ground(32, 57, 14)}${sun(32, 30, 15)}`),
  "clear-night": svg(["moon", "shade"], `${ground(32, 57, 12)}${moon(31, 30, 15)}`),
  "partly-day": svg(["sun", "cloud", "shade"], `${ground()}${sun(22, 20, 12.5)}${cloud(7, 7, 0.88)}`),
  "partly-night": svg(["moon", "cloud", "shade"], `${ground()}${moon(21, 19, 12)}${cloud(7, 7, 0.88)}`),
  cloudy: svg(["cloud", "shade"], `${ground()}${cloud(0, 2)}`),
  overcast: svg(["cloud", "cloudDark", "shade"], `${ground()}${cloud(-6, -6, 0.85, true)}${cloud(4, 4, 0.9)}`),
  fog: svg(["cloud", "fog"], `${cloud(0, -6)}<g stroke="url(#fog)" stroke-width="3.2" stroke-linecap="round"><path d="M14 47h30"/><path d="M20 53h32"/><path d="M12 59h26"/></g>`),
  drizzle: svg(["cloud", "drop"], `${cloud(0, -6)}${drops([[24, 46], [34, 48], [44, 46]]).replaceAll("l-2.2 6", "l-1.4 4")}`),
  rain: svg(["cloud", "drop"], `${cloud(0, -6)}${drops([[22, 45], [31, 49], [40, 45], [49, 49]])}`),
  "heavy-rain": svg(["cloudDark", "drop"], `${cloud(0, -8, 1, true)}${drops([[18, 43], [26, 48], [34, 43], [42, 48], [50, 43], [30, 54], [46, 54]])}`),
  "freezing-rain": svg(["cloud", "drop"], `${cloud(0, -6)}${drops([[24, 46], [42, 46]])}${flakes([[33, 52]])}`),
  snow: svg(["cloud"], `${cloud(0, -6)}${flakes([[22, 48], [32, 52], [42, 48], [27, 58], [38, 58]])}`),
  "heavy-snow": svg(["cloudDark"], `${cloud(0, -8, 1, true)}${flakes([[18, 45], [28, 49], [38, 45], [48, 49], [23, 55], [33, 58], [43, 55]])}`),
  thunder: svg(["cloudDark", "drop", "bolt"], `${cloud(0, -8, 1, true)}${drops([[20, 45], [48, 45]])}${bolt}`),
  dust: svg(["dust", "shade"], `${ground(32, 57, 18)}<circle cx="30" cy="30" r="15" fill="url(#dust)" opacity=".9"/><g fill="none" stroke="#8A5A1F" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round"><path d="M10 36c8-4 14 4 22 0s12-4 20 0"/><path d="M14 44c6-3 11 3 18 0s10-3 16 0"/></g>`),
  wind: svg(["wind"], `<g fill="none" stroke="url(#wind)" stroke-width="3.6" stroke-linecap="round"><path d="M8 24h30a6 6 0 1 0-6-6"/><path d="M8 34h40a6 6 0 1 1-6 6"/><path d="M8 44h20"/></g>`),
};

mkdirSync(OUT, { recursive: true });
for (const [name, content] of Object.entries(ICONS)) writeFileSync(path.join(OUT, `${name}.svg`), content);
console.log(`Wrote ${Object.keys(ICONS).length} icons to ${OUT}`);
