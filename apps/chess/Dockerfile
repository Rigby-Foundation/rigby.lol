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
COPY apps/chess apps/chess

ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run --cwd apps/chess build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV WS_PORT=8093
ENV HOSTNAME=0.0.0.0

COPY --from=builder /app/apps/chess/.next/standalone ./
COPY --from=builder /app/apps/chess/.next/static ./apps/chess/.next/static
COPY --from=builder /app/apps/chess/public ./apps/chess/public
COPY --from=builder /app/apps/chess/ws-server.mjs ./apps/chess/ws-server.mjs
COPY --from=builder /app/node_modules/ws ./node_modules/ws
COPY --from=builder /app/node_modules/chess.js ./node_modules/chess.js

EXPOSE 3000 8093
CMD ["sh", "-c", "node apps/chess/ws-server.mjs & exec node apps/chess/server.js"]
