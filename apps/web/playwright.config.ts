import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests for critical journeys. They run against the API and web app with the demo seed.
 *
 * Locally: start `pnpm dev` (or reuse running servers), then `pnpm --filter @vybe/web e2e`.
 * Without downloaded Playwright browsers, set PW_CHANNEL=msedge or PW_CHANNEL=chrome to use an installed browser.
 * CI: browsers are installed with `npx playwright install --with-deps chromium` and the servers are started here.
 */
const WEB = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const API = process.env.E2E_API_URL ?? "http://localhost:4000";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: WEB,
    trace: "retain-on-failure",
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) } },
    { name: "mobile", use: { ...devices["Pixel 7"], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: process.env.E2E_NO_SERVER ? undefined : [
    // The suite signs in ~10 times a minute; the test API allows that (production keeps its stricter default).
    { command: "pnpm --filter @vybe/api dev", url: `${API}/api/v1/health/ready`, reuseExistingServer: true, timeout: 180_000, cwd: "../..", env: { RATE_LIMIT_AUTH_PER_MIN: "120", RATE_LIMIT_GLOBAL_PER_MIN: "3000" } },
    { command: process.env.CI ? "pnpm --filter @vybe/web start" : "pnpm --filter @vybe/web dev", url: WEB, reuseExistingServer: true, timeout: 180_000, cwd: "../.." },
  ],
});
