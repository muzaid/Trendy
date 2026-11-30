/**
 * X2 business tools, end to end: book a service and have the business confirm it; give loyalty points at the counter;
 * the public Business Passport (reviews, loyalty, verification).
 */
import { expect, test } from "@playwright/test";
import { signInApi, USERS } from "./helpers";

const LAYLA = "layla@saffronandsalt.example";

async function cookingClassId(page: import("@playwright/test").Page) {
  const s = await (await page.request.get("/api/v1/search?q=cooking%20class&type=products")).json();
  return s.products.find((p: { kind: string }) => p.kind === "service").id as string;
}

test("a customer books a time and the business confirms it", async ({ page, browser }) => {
  await signInApi(page, USERS.ben);
  await page.goto(`/p/${await cookingClassId(page)}`);
  await expect(page.getByRole("heading", { name: "Book a time" })).toBeVisible();
  // Last available time on the first day that has one.
  const times = page.getByRole("radiogroup", { name: /^Times on/ }).getByRole("radio");
  await times.last().click();
  await page.getByRole("button", { name: /^Book \d\d:\d\d$/ }).click();
  await expect(page).toHaveURL(/\/me\/bookings\/[0-9a-f-]{36}$/);
  const ref = (await page.getByText(/^BK-[2-9A-HJKMNP-Z]{6}/).first().textContent())!.slice(0, 9);
  await expect(page.getByText("Waiting for the business to confirm")).toBeVisible();

  const biz = await browser.newPage();
  await signInApi(biz, LAYLA);
  const me = await (await biz.request.get("/api/v1/me")).json();
  await biz.goto(`/studio/${me.user.memberships[0].business.id}/bookings?view=requests`);
  const row = biz.locator("li", { hasText: ref });
  await row.getByRole("button", { name: "Confirm" }).click();
  await expect(biz.getByText("Booking confirmed")).toBeVisible();
  await biz.close();

  await page.reload();
  await expect(page.getByText(/· Confirmed/)).toBeVisible();
});

test("counter staff give points by member code", async ({ page, browser }) => {
  const customer = await browser.newPage();
  await signInApi(customer, USERS.ben);
  const id = (await (await customer.request.get("/api/v1/businesses/saffron-and-salt")).json()).business.id;
  await customer.request.post(`/api/v1/businesses/${id}/loyalty/join`, { data: { acceptTerms: true } });
  const card = (await (await customer.request.get("/api/v1/me/loyalty")).json()).data.find((c: { business: { id: string } }) => c.business.id === id);
  const before = card.points as number;

  await signInApi(page, LAYLA);
  await page.goto(`/studio/${id}/loyalty`);
  await page.getByLabel("Member code").fill(card.memberCode);
  await page.getByRole("button", { name: "Give points" }).click();
  await expect(page.getByText(/^\+10 points · balance/)).toBeVisible();

  await customer.goto("/me/loyalty");
  await expect(customer.locator("p", { hasText: new RegExp(`^${before + 10}\\s*pts$`) }).first()).toBeVisible();
  await customer.close();
});

test("the Business Passport shows verified reviews, the loyalty program and what VYBE checked", async ({ page }) => {
  await page.goto("/b/saffron-and-salt?tab=about");
  await expect(page.getByRole("heading", { name: "Customer reviews" })).toBeVisible();
  await expect(page.getByText("Verified booking").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saffron Circle" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in to join" })).toBeVisible();
  await expect(page.getByText("What VYBE checked")).toBeVisible();
  await page.getByRole("link", { name: "Reviews", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Verified reviews" })).toBeVisible();
});
