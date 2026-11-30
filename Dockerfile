# Deterministic RunFlare Docker-service fallback. Update pinned base only with review.
FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS base

RUN apt-get update && apt-get install -y --no-install-recommends openssl gosu \
    && rm -rf /var/lib/apt/lists/*

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

FROM base AS dependencies
RUN corepack enable && corepack prepare pnpm@10.15.0 --activate
COPY package.json pnpm-lock.yaml ./
COPY vendor/ ./vendor/
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
# Git metadata is retained only in this stage for source revision and CI-gate checks.
RUN apt-get update && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*
COPY . .
# Prisma loads its configuration during compilation. These unreachable,
# non-secret values exist only in the build stage; runtime must supply its own.
ARG DATABASE_URL=postgresql://build:build@127.0.0.1:1/build
ARG DIRECT_URL=postgresql://build:build@127.0.0.1:1/build
ARG NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=secret,id=nextauth_secret \
    NEXTAUTH_SECRET="$(if [ -r /run/secrets/nextauth_secret ]; then cat /run/secrets/nextauth_secret; else printf '%s' 'build-only-not-a-runtime-secret'; fi)" RUNFLARE_ENFORCE_LOCKFILE=1 RUNFLARE_SKIP_DUPLICATE_TYPECHECK=0 pnpm run build
RUN pnpm prune --prod \
    && node -e 'const fs=require("node:fs"); for (const name of ["shadcn", "tailwindcss", "@tailwindcss/postcss"]) { if (fs.existsSync("node_modules/" + name)) throw new Error("Build-only dependency remained in runtime tree: " + name); }'

FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MEDIA_STORAGE_ROOT=/var/lib/bazarbaaz/storage

RUN mkdir -p /var/lib/bazarbaaz/storage && chown node:node /var/lib/bazarbaaz/storage

COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY docker/runflare-entrypoint.sh /usr/local/bin/runflare-entrypoint.sh
COPY docker/runflare-database-url.mjs /usr/local/bin/runflare-database-url.mjs
RUN chmod 0755 /usr/local/bin/runflare-entrypoint.sh /usr/local/bin/runflare-database-url.mjs

EXPOSE 3000
CMD ["/usr/local/bin/runflare-entrypoint.sh", "./node_modules/.bin/next", "start"]
