import type { Page } from "@playwright/test";

/** Demo accounts from packages/db/src/seed.ts (local development data only). */
export const DEMO_PASSWORD = "VybeDemo2026!";
export const USERS = {
  ben: "ben@example.com",
  jake: "jake@northwindoutdoor.example",
  admin: "ops@vybe.example",
} as const;

/** Sign in through the real login form. */
export async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

/** Sign in through the API (faster) for tests that aren't about signing in. Cookies are shared with the page. */
export async function signInApi(page: Page, email: string) {
  const r = await page.request.post("/api/v1/auth/login", { data: { email, password: DEMO_PASSWORD } });
  if (!r.ok()) throw new Error(`Login failed for ${email}: ${r.status()}`);
}
