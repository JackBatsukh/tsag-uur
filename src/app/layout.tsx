import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import "./globals.css";

import { ServiceWorkerRegistration } from "@/components/service-worker-registration";

// Onest variable (SIL OFL 1.1, fonts/OFL.txt), subset to what Mongolian UI
// text uses: Latin, digits, Cyrillic with Ё Ө Ү, °, ·, −, dashes, quotes,
// arrows; kern and tnum kept. One 28 KB file instead of Google's three
// subsets (~88 KB), which cost 5 Lighthouse points on mobile. Regenerate:
//   pyftsubset "Onest[wght].ttf" --flavor=woff2 --output-file=onest-mn.woff2 //     --unicodes="U+0020-007E,U+00A0,U+00AB,U+00B0,U+00B2,U+00B7,U+00BB,U+0401,U+0410-044F,U+0451,U+04AE-04AF,U+04E8-04E9,U+2013-2014,U+2019,U+201C-201E,U+2026,U+2116,U+2191,U+2193,U+2212" //     --layout-features="kern,tnum,lnum,case,ccmp,locl,mark,mkmk,liga"
// Characters outside the subset fall back to the system font per glyph.
const onest = localFont({
  src: "./fonts/onest-mn.woff2",
  weight: "100 900",
  display: "swap",
  preload: false,
  variable: "--font-onest",
  fallback: ["system-ui", "Segoe UI", "Roboto", "Arial", "sans-serif"],
});

/**
 * Runs before first paint:
 * 1. Theme: the saved preference (src/lib/theme.ts), else the OS setting, so
 *    a dark-mode user never sees a light flash.
 * 2. Saved place: marks html[data-saved-place] so the server-rendered
 *    default forecast stays hidden until the user's own place renders.
 * 3. Effects: html.fx (hero sky gradient and decorations) is added when
 *    idle 2.5 s after load, so the first frame stays cheap to paint.
 * 4. Font: Onest is applied from the first paint only when it is already in
 *    the HTTP cache (flag set). On a first visit the page stays in the system
 *    font and the file is only downloaded when idle, 2.5 s after load,
 *    without applying it: swapping fonts on a full page re-lays out every
 *    element, a long task on a slow phone. The next page uses Onest.
 */
const HEAD_SCRIPT = `try{var p=localStorage.getItem("tsag-uur-theme");var d=p==="dark"||(p!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";if(localStorage.getItem("tsag-uur-location-v1"))document.documentElement.dataset.savedPlace=""}catch(e){}(function(){var h=document.documentElement,c=${JSON.stringify(onest.variable)},f=${JSON.stringify(onest.style.fontFamily)};var cached=false;try{cached=localStorage.getItem("tsag-uur-font")==="1";if(cached)h.classList.add(c)}catch(e){}function fetchFont(){if(cached||!document.fonts||!document.fonts.load)return;document.fonts.load("400 1em "+f).then(function(l){if(l.length)try{localStorage.setItem("tsag-uur-font","1")}catch(e){}},function(){})}function later(){setTimeout(function(){(window.requestIdleCallback||setTimeout)(function(){h.classList.add("fx");fetchFont()})},2500)}if(document.readyState==="complete")later();else addEventListener("load",later)})();`;

export const metadata: Metadata = {
  title: {
    default: "Tsag-uur — Монголын цаг агаарын интерактив зураг",
    template: "%s | Tsag-uur",
  },
  description:
    "Монгол орны NOAA GFS урьдчилсан төлөв, салхи, хур тунадас, цасыг интерактив газрын зураг дээр үзүүлэх Tsag-uur платформ.",
  applicationName: "Tsag-uur",
  // A static file (public/): lets phones install the app; iOS delivers Web
  // Push only to installed web apps.
  manifest: "/manifest.webmanifest",
  keywords: [
    "Монгол цаг агаар",
    "цаг уур",
    "weather intelligence",
    "Tsag-uur",
  ],
  authors: [{ name: "Tsag-uur" }],
  creator: "Tsag-uur",
  appleWebApp: { capable: true, title: "Tsag-uur", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
  formatDetection: {
    address: false,
    email: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f3f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1320" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="mn" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body>
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
