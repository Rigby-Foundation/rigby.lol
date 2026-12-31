import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'RigbyID',
    short_name: 'RigbyID',
    description: 'Unified OpenID Connect (OIDC) & Passkey identity provider for Rigby.',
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
      { name: 'Account & Security', short_name: 'Account & Security', url: '/', description: 'Manage Passkeys & 2FA', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: 'Developer Apps', short_name: 'Developer Apps', url: '/developer', description: 'Manage OAuth2 apps', icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
