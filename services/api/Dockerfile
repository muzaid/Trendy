# VYBE API — build context is the repository root:
#   docker build -f services/api/Dockerfile -t vybe-api .
FROM node:20-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/domain/package.json packages/domain/
COPY packages/db/package.json packages/db/
COPY services/api/package.json services/api/
RUN pnpm install --frozen-lockfile --filter @vybe/api...

FROM base AS runtime
# ffmpeg: server-side media probing and cover frames.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=4000 MEDIA_DIR=/data/media
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/domain/node_modules ./packages/domain/node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/services/api/node_modules ./services/api/node_modules
COPY package.json pnpm-workspace.yaml ./
COPY packages/domain packages/domain
COPY packages/db packages/db
COPY services/api services/api
RUN mkdir -p /data/media && chown -R node:node /data
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations run on boot (idempotent). The worker and schedulers run in-process.
CMD ["node", "--import", "tsx", "services/api/src/server.ts"]
