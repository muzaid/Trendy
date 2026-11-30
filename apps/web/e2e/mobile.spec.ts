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
