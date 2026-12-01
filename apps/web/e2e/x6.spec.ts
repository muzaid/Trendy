/**
 * X6 launch readiness, end to end:
 * - Your data: download a copy, then delete the account (a fresh account, so the demo data stays intact);
 * - an automated accessibility sweep (axe-core, WCAG 2.1 A/AA) over consumer, Studio and admin pages.
 */
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DEMO_PASSWORD, signInApi, USERS } from "./helpers";

const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

async function northwindId(page: Page) {
  const me = await (await page.request.get("/api/v1/me")).json();
  return me.user.memberships[0].business.id as string;
}

test("a person can download their data and delete their account", async ({ page }) => {
  const stamp = Date.now().toString(36);
  const email = `x6-${stamp}@example.com`;
  const reg = await page.request.post("/api/v1/auth/register", {
    data: { email, password: DEMO_PASSWORD, displayName: "Test Leaver", handle: `leaver_${stamp}`, birthDate: "1990-01-01", country: "GB", acceptTerms: true },
  });
  expect(reg.status()).toBe(201);
  await page.goto("/me/settings");
  const data = page.getByRole("region", { name: "Your data" });
  await expect(data).toBeVisible();

  const download = page.waitForEvent("download");
  await data.getByRole("button", { name: "Download my data" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^vybe-data-\d{4}-\d{2}-\d{2}\.json$/);
  const json = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(json.data.users[0].email).toBe(email);
  expect(JSON.stringify(json)).not.toContain("password_hash");

  await data.getByRole("button", { name: "Delete my account…" }).click();
  await expect(data.getByText(/Some records are kept because other people rely on them/)).toBeVisible();
  const confirm = data.getByRole("button", { name: "Delete my account permanently" });
  await data.getByLabel("Password").fill(DEMO_PASSWORD);
  await expect(confirm).toBeDisabled();
  await data.getByLabel("Type DELETE to confirm").fill("DELETE");
  await confirm.click();
  await page.waitForURL((u) => u.search.includes("account=deleted"));
  const again = await page.request.post("/api/v1/auth/login", { data: { email, password: DEMO_PASSWORD } });
  expect(again.status()).toBe(401);
});

test("a business owner is told why they can't delete their account yet", async ({ page }) => {
  await signInApi(page, USERS.jake);
  await page.goto("/me/settings");
  const data = page.getByRole("region", { name: "Your data" });
  await data.getByRole("button", { name: "Delete my account…" }).click();
  await expect(data.getByText(/You own Northwind Outdoor\. Transfer ownership/)).toBeVisible();
  await expect(data.getByRole("button", { name: "Delete my account permanently" })).toHaveCount(0);
});

type Violation = { id: string; impact: string; nodes: { target: string[] }[] };
async function audit(page: Page, urls: string[]) {
  const problems: string[] = [];
  for (const url of urls) {
    const res = await page.goto(url);
    expect(res?.status(), url).toBeLessThan(400);
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => {
      const r = await (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Violation[] }> } }).axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
      });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target })) }));
    });
    for (const v of violations) problems.push(`${url}: ${v.id} (${v.impact}) at ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
  }
  return problems;
}

test.describe("accessibility sweep (axe, WCAG 2.1 AA)", () => {
  test.use({ bypassCSP: true });
  test.setTimeout(240_000);

  test("public pages", async ({ page }) => {
    const problems = await audit(page, [
      "/", "/login", "/signup", "/feed", "/discover", "/competitions", "/winners", "/champions", "/creators", "/communities", "/chains", "/trends",
      "/local", "/live", "/ads/library", "/b/saffron-and-salt", "/support",
    ]);
    expect(problems).toEqual([]);
  });

  test("signed-in consumer pages", async ({ page }) => {
    await signInApi(page, USERS.ben);
    const problems = await audit(page, [
      "/me", "/me/settings", "/me/settings/notifications", "/me/settings/feed", "/me/rewards", "/me/bookings", "/me/loyalty", "/me/earnings",
      "/me/achievements", "/me/entries", "/me/appeals", "/notifications", "/inbox", "/create",
    ]);
    expect(problems).toEqual([]);
  });

  test("Studio pages", async ({ page }) => {
    await signInApi(page, USERS.jake);
    const id = await northwindId(page);
    const problems = await audit(page, [
      "", "/growth", "/customers", "/bookings", "/loyalty", "/passport", "/affiliates", "/creators", "/communities", "/ads", "/ads/new", "/conversions",
      "/live", "/support", "/verification", "/team", "/analytics", "/products", "/competitions", "/content", "/billing", "/broadcasts", "/inbox",
    ].map((p) => `/studio/${id}${p}`));
    expect(problems).toEqual([]);
  });

  test("admin pages", async ({ page }) => {
    await signInApi(page, USERS.admin);
    const problems = await audit(page, ["/admin/moderation", "/admin/flags", "/admin/support", "/admin/ads", "/admin/verification", "/admin/appeals", "/admin/fulfillment", "/admin/achievements"]);
    expect(problems).toEqual([]);
  });
});
