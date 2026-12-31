import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Rigby Chess',
    short_name: 'Chess',
    description: 'Zero-paywall online chess with live multiplayer, Stockfish 19 Game Review, bots, and puzzles.',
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
      { name: 'Play Live', short_name: 'Play Live', url: '/', description: 'Quick pairing & friend challenges', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: 'Stockfish Bots', short_name: 'Stockfish Bots', url: '/bots', description: 'Play calibrated Stockfish 19 bots', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: 'Puzzles', short_name: 'Puzzles', url: '/puzzles', description: 'Unlimited tactical puzzles & Puzzle Rush', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: 'Game Review', short_name: 'Game Review', url: '/review', description: 'Local Stockfish 19 game analysis', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
