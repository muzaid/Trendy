/**
 * X5 commerce, ads and live, end to end: the Smart Campaign Builder from goal to confirmed launch, the
 * conversions report, and a live shopping event (control room pins and captions, the viewer's room, the replay).
 */
import { expect, test } from "@playwright/test";
import { signInApi, USERS } from "./helpers";

async function northwindId(page: import("@playwright/test").Page) {
  const me = await (await page.request.get("/api/v1/me")).json();
  return me.user.memberships[0].business.id as string;
}

test("the campaign builder goes from goal to a confirmed launch, with labelled estimates", async ({ page }) => {
  await signInApi(page, USERS.jake);
  const id = await northwindId(page);
  await page.goto(`/studio/${id}/ads`);
  await page.getByRole("link", { name: "Create a campaign" }).click();
  await expect(page.getByRole("heading", { name: "New campaign" })).toBeVisible();
  const name = `E2E profile push ${Date.now()}`;
  await page.getByLabel("Campaign name").fill(name);
  await page.getByRole("radio", { name: /More profile visits/ }).check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByLabel("Button")).toBeVisible();
  await expect(page.getByText("Sponsored", { exact: true })).toBeVisible(); // preview
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "United States" }).click();
  await page.getByRole("button", { name: "Travel & Hospitality" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByLabel("Total budget")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Estimate, not a guarantee")).toBeVisible();
  await expect(page.getByText(/Impressions your budget buys/)).toBeVisible();
  const submit = page.getByRole("button", { name: "Submit for review" });
  await expect(submit).toBeDisabled();
  await page.getByLabel(/I confirm a total budget of/).check();
  await submit.click();
  await page.waitForURL(`**/studio/${id}/ads`);
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row.getByText("In review")).toBeVisible();
  await expect(row.getByText(/an estimate, not a guarantee/)).toBeVisible();
});

test("the conversions report explains that only signed reports count", async ({ page }) => {
  await signInApi(page, USERS.jake);
  const id = await northwindId(page);
  await page.goto(`/studio/${id}/conversions`);
  await expect(page.getByRole("heading", { name: "Conversions" })).toBeVisible();
  await expect(page.getByText("Reported, not observed")).toBeVisible();
  await expect(page.getByRole("heading", { name: "How your store reports a purchase" })).toBeVisible();
  await expect(page.getByText(/POST \/api\/v1\/ads\/conversions/)).toBeVisible();
});

test("live shopping: pins with disclosures, captions, and a replay", async ({ page }) => {
  await signInApi(page, USERS.jake);
  const id = await northwindId(page);
  const products = ((await (await page.request.get(`/api/v1/businesses/${id}/products`)).json()).data as { id: string; title: string; status: string }[]).filter((p) => p.status === "active").slice(0, 3);
  expect(products.length).toBeGreaterThanOrEqual(2);
  const created = await page.request.post(`/api/v1/businesses/${id}/live`, { data: {
    title: `E2E trail kit live ${Date.now()}`, scheduledAt: new Date(Date.now() + 60_000).toISOString(), broadcastType: "shopping", productIds: products.map((p) => p.id),
    disclosures: { paidPartnership: false, giftedProducts: true, affiliateLinks: false },
  } });
  expect(created.ok()).toBe(true);
  const eventId = (await created.json()).event.id as string;
  expect((await page.request.post(`/api/v1/live/${eventId}/start`)).ok()).toBe(true);

  await page.goto(`/studio/${id}/live/${eventId}`);
  await expect(page.getByText("Simulated (not measured)")).toBeVisible();
  await page.getByRole("checkbox", { name: new RegExp(products[1]!.title) }).check();
  await page.getByRole("button", { name: "Save pins" }).click();
  await expect(page.getByText("Pins updated")).toBeVisible();
  const line = `Welcome to the trail kit live ${Date.now()}`;
  await page.getByLabel("Caption text").fill(line);
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByText(line)).toBeVisible();

  await signInApi(page, USERS.ben);
  await page.goto(`/live/${eventId}`);
  const pinned = page.getByRole("list", { name: "Pinned products" });
  await expect(pinned.getByRole("listitem")).toHaveCount(2);
  await expect(pinned.getByText(/Sold by Northwind/).first()).toBeVisible();
  await expect(page.getByText("Includes gifted products")).toBeVisible();
  await expect(page.getByText(line)).toBeVisible(); // caption overlay
  await page.getByLabel("Chat message").fill("Is the jacket waterproof?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Is the jacket waterproof?")).toBeVisible();

  await signInApi(page, USERS.jake);
  expect((await page.request.post(`/api/v1/live/${eventId}/end`)).ok()).toBe(true);
  await signInApi(page, USERS.ben);
  await page.goto(`/live/${eventId}/replay`);
  await expect(page.getByText("Simulated replay (mock provider)")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chat replay" })).toBeVisible();
  await expect(page.getByText("Is the jacket waterproof?")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Featured in this live" })).toBeVisible();
});
