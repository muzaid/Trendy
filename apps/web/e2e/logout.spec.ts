/** Log out from the top bar ends the session everywhere in the app. */
import { expect, test } from "@playwright/test";
import { signInApi, USERS } from "./helpers";

test("log out from the top bar", async ({ page }) => {
  await signInApi(page, USERS.ben);
  await page.goto("/discover");
  await page.getByRole("button", { name: "Log out" }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Log in" }).first()).toBeVisible();
  expect((await page.request.get("/api/v1/me")).status()).toBe(401);
});
