import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rigby Calendar",
    short_name: "Calendar",
    description:
      "Zero-knowledge encrypted calendar with Month/Week/Agenda views, Rigby Meet rooms, and .ics import/export.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    orientation: "any",
    categories: ["productivity", "utilities", "security"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "New Event", short_name: "New Event", url: "/?new=1" },
      { name: "Agenda View", short_name: "Agenda", url: "/?view=agenda" },
    ],
  };
}
