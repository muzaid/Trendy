# ADR 0001 — Stack, monorepo and embedded local database

- **Status:** Accepted (M0)
- **Date:** 2026-11-28

## Context
The repository was empty. The developer machine has Node and pnpm but no Docker or PostgreSQL. The Build Brief recommends Next.js for the business console, a TypeScript API, PostgreSQL, and React Native for consumers. The product must be production-minded, secure and testable from the first milestone.

## Decision
1. **pnpm monorepo** with `apps/web`, `services/api`, `packages/domain`, `packages/db`.
2. **Next.js 16 (App Router)** for a responsive web app covering consumer, Business Studio and (later) admin; **Expo** mobile app deferred to M8, reusing `@vybe/domain` and the API.
3. **Fastify 5 + Zod** API with OpenAPI generated from the same schemas the web app uses for client-side validation.
4. **PostgreSQL via Drizzle ORM**. Locally and in tests, **PGlite** (Postgres compiled to WASM) runs in-process; production uses `DATABASE_URL`. Same migrations for both.
5. **First-party sessions** (opaque tokens, hashed at rest) instead of JWTs, so logout and suspension take effect immediately.
6. The browser talks only to the web origin; Next.js rewrites `/api/v1/*` to the API.

## Consequences
- Zero-install local setup; API tests run against real Postgres semantics in memory (~2 s).
- PGlite is single-connection and not for production; concurrency and locking behaviour must also be tested against server Postgres in CI (M8).
- One web app for three audiences keeps velocity high; route groups keep boundaries clear and admin can be split out later.
