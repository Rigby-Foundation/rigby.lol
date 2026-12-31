import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Rigby Paste",
    short_name: "Paste",
    description:
      "Zero-knowledge AES-256-GCM encrypted code & diff pastebin with burn-after-read and syntax highlighting.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    orientation: "any",
    categories: ["developer", "utilities", "security"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "New Encrypted Paste", short_name: "New Paste", url: "/" },
      { name: "New Diff Paste", short_name: "New Diff", url: "/?mode=diff" },
    ],
  };
}
