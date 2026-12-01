/** Phone-sized checks: the bottom navigation and the Help & support page work on a small screen. */
import { expect, test } from "@playwright/test";
import { signInApi, USERS } from "./helpers";

test("bottom navigation and support form fit a phone screen", async ({ page }) => {
  await signInApi(page, USERS.ben);
  await page.goto("/support");
  await expect(page.getByRole("heading", { name: "Help & support" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Primary" }).last();
  await expect(nav).toBeVisible();
  // No horizontal scrolling on the page body.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

/** X6: key pages reflow on a phone (no sideways scrolling), for shoppers and business owners. */
async function overflowing(page: import("@playwright/test").Page, urls: string[]) {
  const wide: string[] = [];
  for (const url of urls) {
    const res = await page.goto(url);
    expect(res?.status(), url).toBeLessThan(400);
    await page.waitForLoadState("networkidle").catch(() => {});
    const px = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (px > 1) wide.push(`${url} (+${px}px)`);
  }
  return wide;
}

test("shopper pages fit a phone screen", async ({ page }) => {
  test.setTimeout(180_000);
  await signInApi(page, USERS.ben);
  expect(await overflowing(page, [
    "/", "/feed", "/discover", "/competitions", "/winners", "/champions", "/creators", "/communities", "/chains", "/trends", "/local", "/live",
    "/b/saffron-and-salt", "/me", "/me/settings", "/me/rewards", "/me/bookings", "/me/loyalty", "/me/earnings", "/notifications", "/inbox",
  ])).toEqual([]);
});

test("Studio pages fit a phone screen", async ({ page }) => {
  test.setTimeout(180_000);
  await signInApi(page, USERS.jake);
  const me = await (await page.request.get("/api/v1/me")).json();
  const id = me.user.memberships[0].business.id as string;
  expect(await overflowing(page, [
    "", "/growth", "/customers", "/bookings", "/loyalty", "/passport", "/ads", "/ads/new", "/conversions", "/live", "/support", "/team", "/analytics", "/products",
  ].map((p) => `/studio/${id}${p}`))).toEqual([]);
});
