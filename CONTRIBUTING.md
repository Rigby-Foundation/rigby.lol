# Contributing to Rigby (`rigby.lol`)

Thank you for your interest in contributing to Rigby Foundation!

## Getting Started

1. Fork the repository and create a topic branch from `main`.
2. Install dependencies with `bun install`.
3. Make sure your changes build and pass TypeScript checks across the monorepo:
   ```bash
   bun run build
   bun run typecheck
   ```

## Guidelines

- **Design consistency**: Keep the monochrome Rigby UI (`#09090b` obsidian surfaces, crisp hairlines, shared primitives from `@rigby/ui`).
- **Privacy by default**: Never introduce third-party analytics, tracking pixels, or unnecessary telemetry.
- **No secrets in commits**: Keep credentials, API keys, and local database files out of version control (use `.env.local` and document new variables in `.env.example`).
- **Small, focused PRs**: Keep pull requests scoped to a single feature or fix with a clear description.

## Licensing of Contributions

By submitting a pull request, you agree that your contributions will be licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**, matching [LICENSE](./LICENSE).
