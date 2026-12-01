/**
 * X4 competitions & community, end to end: joining a business community and posting, challenge chains,
 * achievements, Global Champions, and the new judging formats in the Studio builder.
 */
import { expect, test } from "@playwright/test";
import { signInApi, USERS } from "./helpers";

test("a member joins a community by accepting its rules, then posts and replies", async ({ page }) => {
  await signInApi(page, "chloe@example.com");
  await page.goto("/communities/saffron-home-cooks");
  await expect(page.getByRole("heading", { name: "Saffron Home Cooks" })).toBeVisible();
  await expect(page.getByText(/Less water, and oil your hands/)).toBeVisible();
  const joined = await page.getByRole("button", { name: "Leave" }).isVisible();
  if (!joined) {
    await page.getByRole("button", { name: "Join community" }).click();
    const join = page.getByRole("dialog");
    await expect(join.getByRole("button", { name: "Join" })).toBeDisabled();
    await join.getByLabel(/follow these rules/).check();
    await join.getByRole("button", { name: "Join" }).click();
  }
  const text = `Tried the lentil soup ${Date.now()}`;
  await page.getByLabel("Write a post").fill(text);
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByText(text)).toBeVisible();
  // New members can't post links for 24 hours.
  await page.getByLabel("Write a post").fill("Recipe at https://example.com/soup");
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await expect(page.getByText(/after 24 hours/).first()).toBeVisible();
});

test("challenge chains show the lineage and the prize note", async ({ page }) => {
  await signInApi(page, USERS.ben);
  await page.goto("/chains");
  await expect(page.getByRole("heading", { name: "Challenge Chains" })).toBeVisible();
  await page.getByRole("link", { name: "Show us your weeknight mezze" }).click();
  await expect(page.getByRole("heading", { name: "Show us your weeknight mezze" })).toBeVisible();
  await expect(page.getByText(/don't count toward any prize/)).toBeVisible();
  await expect(page.getByText(/Answering Noor Al-Amiri/)).toBeVisible();
  await expect(page.getByLabel("Invite someone")).toBeVisible();
});

test("achievements explain how they're earned and that they can't be bought", async ({ page }) => {
  await signInApi(page, "noor@example.com");
  await page.goto("/me/achievements");
  await expect(page.getByRole("heading", { name: "Achievements" })).toBeVisible();
  await expect(page.getByText(/can't be bought/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Still to earn" })).toBeVisible();
  await page.goto("/champions");
  await expect(page.getByRole("heading", { name: "VYBE Global Champions" })).toBeVisible();
  await expect(page.getByText(/Nobody can pay to appear here/)).toBeVisible();
});

test("the Studio builder offers public voting, hybrid and objective judging", async ({ page }) => {
  await signInApi(page, USERS.jake);
  const me = await (await page.request.get("/api/v1/me")).json();
  const id = me.user.memberships[0].business.id as string;
  const created = await page.request.post(`/api/v1/businesses/${id}/competitions`, { data: { title: `E2E hybrid ${Date.now()}`, format: "video_challenge" } });
  const compId = (await created.json()).competition.id as string;
  await page.goto(`/studio/${id}/competitions/${compId}`);
  await page.getByRole("button", { name: /Judging/ }).first().click();
  await page.getByRole("button", { name: /Jury \+ public vote/ }).click();
  await expect(page.getByLabel("Jury %")).toHaveValue("70");
  await expect(page.getByText(/a vote campaign alone can't decide the winner/)).toBeVisible();
  await expect(page.getByLabel("Votes per person per day")).toBeVisible();
  await expect(page.getByText(/higher jury score/)).toBeVisible();
  await page.getByRole("button", { name: /Objective challenge/ }).click();
  await expect(page.getByLabel("What's measured")).toBeVisible();
});
