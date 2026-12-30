# Rigby (`rigby.lol`)

[![CI](https://github.com/Rigby-Foundation/rigby.lol/actions/workflows/ci.yml/badge.svg)](https://github.com/Rigby-Foundation/rigby.lol/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](./LICENSE)

Open-source web platform monorepo for **Rigby Foundation** — built with **Bun**, **Turborepo**, **Next.js (App Router)**, **Tailwind CSS v4**, and **shadcn/ui**.

Live production deployments:
- **Portal**: https://rigby.lol
- **RigbyID**: https://id.rigby.lol
- **RigbySearch**: https://search.rigby.lol
- **Rigby Drop**: https://drop.rigby.lol
- **Rigby Mail**: https://mail.rigby.lol
- **Rigby Chess**: https://chess.rigby.lol
- **Rigby Maps**: https://maps.rigby.lol

---

## Monorepo Structure

| Workspace | Package | Description |
| --- | --- | --- |
| `packages/ui` | `@rigby/ui` | Shared monochrome Rigby design system, Tailwind v4 tokens, logo, header/footer shells, contacts cards, and shadcn/ui primitives. |
| `packages/auth` | `@rigby/auth` | Reusable OpenID Connect (OIDC) + OAuth 2.0 PKCE (`S256`) + RS256 JWKS verification SDK for RigbyID clients. |
| `apps/id` | `@rigby/id` | **RigbyID** — OpenID Connect & OAuth 2.0 identity provider backed by PostgreSQL with RS256 JWKS, WebAuthn Passkeys, TOTP 2FA, session/consent management, and a Developer OAuth2 App Portal (`id.rigby.lol`). |
| `services/searchd` | Go daemon | **RigbySearch Engine** — From-scratch web search engine with polite `RigbyBot/1.0` crawler, BM25F inverted index, iterative PageRank, and 3-tier storage (L1 RAM cache → L2 SSD hot index & warm cache → L3 HDD cold doc packs & 256-shard index). |
| `apps/search` | `@rigby/search` | **RigbySearch UI** — Monochrome search frontend, live 3-tier telemetry `/stats`, `/submit`, `/bot`, and RigbyID `/admin` (`search.rigby.lol`). |
| `apps/www` | `@rigby/www` | Brand landing page, project directory, brand assets, and `/contacts` (`rigby.lol`). |
| `apps/drop` | `@rigby/drop` | Zero-knowledge browser-encrypted (`AES-256-GCM`) text & temporary file drops (SQLite metadata + local blob store) plus instant WebRTC P2P file streaming (`drop.rigby.lol`). |
| `apps/mail` | `@rigby/mail` | Passwordless 6-digit SMTP code dashboard for managing Postfix forwarding aliases (`mail.rigby.lol`). |
| `apps/chess` | `@rigby/chess` | Zero-paywall chess platform backed by PostgreSQL: live WebSocket multiplayer with premoves & clocks, WebAuthn Passkeys, Glicko-2 ratings, local Stockfish 19 WASM bots, unlimited Puzzles & Puzzle Rush, Stockfish Game Review with tactical coach explanations, and Rigby FairPlay anti-cheat (`chess.rigby.lol`). |
| `apps/map` | `@rigby/maps` | Client-side tactical & measurement Leaflet map with MapTiler HiDPI proxy, multi-point geodesic ruler, `km²` area counting, range rings, tactical arrows, toothed frontlines, MGRS/DMS/DD coordinates, and GeoJSON/URL sharing (`maps.rigby.lol`). |

---

## Tech Stack

- **Runtime & Package Manager**: [Bun](https://bun.sh) (workspace install & Turborepo) + **Node.js 24** (`node:sqlite` for Drop/Mail, Next.js standalone production runners)
- **Framework**: Next.js 16 (App Router, `output: "standalone"`) + React 19 + TypeScript
- **Styling**: Tailwind CSS v4 + Radix UI / shadcn/ui
- **Databases & Realtime**: PostgreSQL 16 (`apps/chess`), SQLite via `node:sqlite` (`apps/drop`, `apps/mail`), WebSockets via `ws`
- **Engine & Crypto**: Stockfish 19 WASM (`apps/chess`), WebAuthn Passkeys (`@simplewebauthn`), Web Crypto API `AES-256-GCM` (`apps/drop`)

---

## Local Development

### Prerequisites

- [Bun](https://bun.sh) `>= 1.2`
- Node.js `>= 22.18` (Node 24 recommended for `node:sqlite`)
- PostgreSQL 16 (only required if running `apps/chess`)

### Setup

```bash
git clone https://github.com/Rigby-Foundation/rigby.lol.git
cd rigby.lol
bun install
```

Copy the relevant `.env.example` files for any apps you want to configure locally:

```bash
cp .env.example .env
cp apps/chess/.env.example apps/chess/.env.local
cp apps/mail/.env.example apps/mail/.env.local
cp apps/map/.env.example apps/map/.env.local
cp apps/drop/.env.example apps/drop/.env.local
```

### Run

```bash
# Run all apps in parallel
bun run dev

# Or run an individual app
bun run dev:www    # http://localhost:3000
bun run dev:drop   # http://localhost:3001  (WS signaling: bun run --cwd apps/drop dev:ws)
bun run dev:mail   # http://localhost:3002
bun run dev:chess  # http://localhost:3003  (WS game server: bun run --cwd apps/chess dev:ws)
bun run dev:map    # http://localhost:3004
bun run dev:id     # http://localhost:3005  (RigbyID OIDC provider)

# Build & typecheck all workspaces
bun run build
bun run typecheck
```

---

## Self-Hosting with Docker Compose

A clean self-hostable `docker-compose.yml` is included at the repository root.

1. Copy `.env.example` to `.env` and fill in your secrets (`CHESS_DB_PASSWORD`, `CHESS_SESSION_SECRET`, `MAPTILER_KEY`, SMTP settings, and your domains).
2. Build and start the stack:

```bash
docker compose up -d --build
```

Default exposed ports (bind behind a reverse proxy such as Caddy or Nginx with TLS):

| Service | HTTP Port | WebSocket Port | WS Path |
| --- | --- | --- | --- |
| `rigby-www` | `3000` | — | — |
| `rigby-drop` | `3001` | `8092` | `/ws/p2p` |
| `rigby-mail` | `3002` | — | — |
| `rigby-chess` | `3003` | `8093` | `/ws/chess` |
| `rigby-maps` | `3004` | — | — |

> Note: For `apps/chess`, the first account registered automatically receives the `admin` role for FairPlay moderation.

---

## License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [LICENSE](./LICENSE) for the full text.

In short: you are free to use, study, modify, and self-host this software, provided that if you run a modified version as a network service, you also make the corresponding source code of your modifications available under AGPL-3.0.

Stockfish 19 WASM (used by `apps/chess`) is licensed under GPL-3.0.

---

## Contacts

- **Contacts Page**: https://rigby.lol/contacts
- **Main Dev Discord**: https://discord.com/users/1448104230836502633
- **Main Dev Telegram**: https://t.me/turborigby
- **Support**: support@rigbyhost.com
