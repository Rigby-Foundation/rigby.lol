FROM node:24-alpine AS builder
WORKDIR /app

COPY --from=oven/bun:1-alpine /usr/local/bin/bun /usr/local/bin/bun

COPY package.json bunfig.toml turbo.json tsconfig.base.json ./
COPY packages/ui/package.json packages/ui/
COPY packages/auth/package.json packages/auth/
COPY apps/www/package.json apps/www/
COPY apps/drop/package.json apps/drop/
COPY apps/mail/package.json apps/mail/
COPY apps/chess/package.json apps/chess/
COPY apps/map/package.json apps/map/
COPY apps/id/package.json apps/id/
COPY apps/search/package.json apps/search/
COPY apps/notes/package.json apps/notes/
COPY apps/meet/package.json apps/meet/
COPY apps/paste/package.json apps/paste/
COPY apps/cal/package.json apps/cal/

RUN bun install

COPY packages/ui packages/ui
COPY packages/auth packages/auth
COPY apps/notes apps/notes

ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run --cwd apps/notes build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV WS_PORT=8095
ENV HOSTNAME=0.0.0.0
ENV DATA_DIR=/data

COPY --from=builder /app/apps/notes/.next/standalone ./
COPY --from=builder /app/apps/notes/.next/static ./apps/notes/.next/static
COPY --from=builder /app/apps/notes/public ./apps/notes/public
COPY --from=builder /app/apps/notes/ws-server.mjs ./apps/notes/ws-server.mjs
COPY --from=builder /app/node_modules/ws ./node_modules/ws

EXPOSE 3000 8095
CMD ["sh", "-c", "node apps/notes/ws-server.mjs & exec node apps/notes/server.js"]
