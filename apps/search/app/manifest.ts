import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'RigbySearch',
    short_name: 'Search',
    description: 'Independent web search engine with !bangs, instant answers, and 3-tier storage.',
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    shortcuts: [
      { name: 'Submit URL / Sitemap', short_name: 'Submit URL / Sitemap', url: '/submit', description: 'Submit a site or XML sitemap', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: 'Index Telemetry', short_name: 'Index Telemetry', url: '/stats', description: 'Live 3-tier RAM/SSD/HDD stats', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
