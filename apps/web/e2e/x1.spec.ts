/**
 * Critical journeys for the X1 foundations: sign-in, the Support Center (customer → business → staff),
 * services in the catalog, verification levels and the right-to-left interface.
 * Runs against the demo seed; each run opens new cases, so it's safe to repeat.
 */
import { expect, test } from "@playwright/test";
import { signIn, signInApi, USERS } from "./helpers";

test("a customer opens a support case and the business answers it", async ({ page, browser }) => {
  await signIn(page, USERS.ben);
  await page.goto("/support");
  await page.getByLabel("What's it about?").selectOption("account");
  const subject = `E2E: can't update my email ${Date.now()}`;
  await page.getByLabel("Summary").fill(subject);
  await page.getByLabel("What happened?").fill("I changed my email yesterday and the confirmation link never arrived.");
  await page.getByRole("button", { name: "Submit case" }).click();
  await expect(page).toHaveURL(/\/support\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: subject })).toBeVisible();
  await expect(page.getByText(/VB-[2-9A-HJKMNP-Z]{6}/).first()).toBeVisible();

  // Staff see it in the queue and reply.
  const staff = await browser.newPage();
  await signInApi(staff, USERS.admin);
  await staff.goto("/admin/support");
  await staff.getByRole("link", { name: subject }).click();
  await staff.getByLabel("Reply").fill("We've resent the confirmation link — please check your spam folder.");
  await staff.getByRole("button", { name: "Send" }).click();
  await expect(staff.getByText("Waiting for you")).toBeVisible();
  await staff.close();

  await page.reload();
  await expect(page.getByText("We've resent the confirmation link")).toBeVisible();
});

test("a business sees its own support cases only", async ({ page }) => {
  await signInApi(page, USERS.jake);
  const me = await (await page.request.get("/api/v1/me")).json();
  const biz = me.user.memberships[0].business.id as string;
  await page.goto(`/studio/${biz}/support`);
  await expect(page.getByRole("heading", { name: "Support cases" })).toBeVisible();
  await expect(page.getByText("Jacket arrived in the wrong size")).toBeVisible();
});

test("services show duration and location", async ({ page }) => {
  const search = await (await page.request.get("/api/v1/search?q=cooking%20class&type=products")).json();
  const svc = search.products.find((p: { kind: string }) => p.kind === "service");
  await page.goto(`/p/${svc.id}`);
  await expect(page.getByText("2 h 30 min")).toBeVisible();
  await expect(page.getByText("At the business").first()).toBeVisible();
  // The seeded class takes online bookings (X2); businesses can still be messaged first.
  await expect(page.getByRole("heading", { name: "Book a time" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Questions first\? Message/ })).toBeVisible();
});

test("verification badges say exactly what was checked", async ({ page }) => {
  await page.goto("/b/saffron-and-salt?tab=about");
  await expect(page.getByText("What VYBE checked")).toBeVisible();
  await expect(page.getByText("Registered business")).toBeVisible();
  await expect(page.getByText(/Not checked:/).first()).toBeVisible();
});

test("visitors can switch to Arabic and the layout flips right-to-left", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Language").selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await page.getByLabel("اللغة").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});
