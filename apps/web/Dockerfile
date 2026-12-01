# VYBE web app — build context is the repository root:
#   docker build -f apps/web/Dockerfile -t vybe-web .
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/domain/package.json packages/domain/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @vybe/web...
COPY packages/domain packages/domain
COPY apps/web apps/web
# Rewrites are compiled at build time, so the API address is a build argument (also read at runtime by server components).
ARG API_ORIGIN=http://api:4000
ENV API_ORIGIN=$API_ORIGIN
# NODE_ENV=production turns on HSTS and the production CSP.
RUN NODE_ENV=production pnpm --filter @vybe/web build

FROM base AS runtime
ENV NODE_ENV=production PORT=3000
COPY --from=build /app /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "--filter", "@vybe/web", "exec", "next", "start", "--port", "3000", "--hostname", "0.0.0.0"]
