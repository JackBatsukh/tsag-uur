import type { MetadataRoute } from "next";

/** Lets phones install the app; iOS delivers Web Push only to installed web apps. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tsag-uur — Монголын цаг агаар",
    short_name: "Tsag-uur",
    description: "Иргэн, малчин, тариаланчид зориулсан цаг агаарын мэдээ, анхааруулга.",
    lang: "mn",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f4f7f8",
    theme_color: "#102633",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
