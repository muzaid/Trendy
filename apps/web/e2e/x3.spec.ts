/**
 * X3 discovery and creators, end to end: feed explanations and "show less", Trend Radar, local discovery,
 * and the creator/collaboration flow from both sides.
 */
import { expect, test } from "@playwright/test";
import { signInApi, USERS } from "./helpers";

test("feed videos explain themselves and can be shown less", async ({ page }) => {
  await signInApi(page, USERS.ben);
  await page.request.delete("/api/v1/me/feed-preferences");
  await page.goto("/feed");
  await page.getByRole("button", { name: /^More: why you're seeing this/ }).first().click();
  await expect(page.getByText("Why you're seeing this")).toBeVisible();
  await page.getByRole("button", { name: "Not interested in this video" }).click();
  await expect(page.getByText("We won't show this video again")).toBeVisible();
  await page.goto("/me/settings/feed");
  await expect(page.getByText("A hidden video")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Reset recommendations" }).click();
  await expect(page.getByText(/^Nothing yet/)).toBeVisible();
});

test("Trend Radar and local discovery work for visitors", async ({ page }) => {
  await page.goto("/trends?window=28d");
  await expect(page.getByRole("heading", { name: "Trend Radar" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^#/ }).first()).toBeVisible();
  await page.goto("/local?city=ae-dubai&radius=50");
  await expect(page.getByRole("heading", { name: "Near Dubai" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Saffron & Salt Kitchen/ }).first()).toBeVisible();
  await expect(page.getByText(/location isn't stored/)).toBeVisible();
});

test("a business invites a creator, who accepts and sees the agreement", async ({ page, browser }) => {
  const biz = await browser.newPage();
  await signInApi(biz, "jake@northwindoutdoor.example");
  const me = await (await biz.request.get("/api/v1/me")).json();
  const id = me.user.memberships[0].business.id as string;
  const title = `E2E gear review ${Date.now()}`;
  await biz.goto(`/studio/${id}/creators?view=invite`);
  await biz.getByLabel("Creator's handle").fill("@arjun.moves");
  await biz.getByLabel("Title").fill(title);
  await biz.getByLabel("Brief").fill("Test the Trail Shell on a real run and tell your audience what you honestly think.");
  await biz.getByLabel("Fee").fill("300");
  await biz.getByLabel("Usage rights").fill("Shared on our VYBE profile for 3 months, credited.");
  await biz.getByLabel("Deliverable 1").fill("One 60-second review video, marked Paid partnership");
  await biz.getByRole("button", { name: "Send invitation" }).click();
  await expect(biz.getByRole("heading", { name: title })).toBeVisible();
  await biz.close();

  await signInApi(page, "arjun@example.com");
  await page.goto("/me/creator?tab=work");
  await page.getByRole("link", { name: new RegExp(title) }).click();
  await expect(page.getByText(/isn't paid through VYBE yet/)).toBeVisible();
  await page.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText(/In progress/)).toBeVisible();
});
