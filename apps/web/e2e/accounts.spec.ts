/**
 * Personal vs business accounts: business accounts live in Studio and see their own competitions' participants and
 * stats; personal accounts watch, like and share a competition's entries.
 */
import { expect, test } from "@playwright/test";
import { signIn, signInApi } from "./helpers";

const spiceId = async (page: import("@playwright/test").Page) => {
  const list = await (await page.request.get("/api/v1/competitions?status=active")).json();
  return list.data.find((c: { title: string }) => c.title === "The Spice Challenge").id as string;
};

test("a business account lands in Studio and sees its own competitions there", async ({ page }) => {
  await signIn(page, "layla@saffronandsalt.example");
  await expect(page).toHaveURL(/\/studio\//);
  await page.goto("/competitions");
  await expect(page).toHaveURL(/\/studio\/[0-9a-f-]+\/competitions$/);
  await page.getByRole("link", { name: "The Spice Challenge" }).click();
  await expect(page.getByRole("heading", { name: "Performance" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("group", { name: "Competition totals" })).toContainText("Participants");
  await expect(page.getByRole("heading", { name: "Participants" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("@noor.cooks");
  // Sorting re-ranks the table.
  await page.getByRole("group", { name: "Sort participants by" }).getByRole("button", { name: "Likes" }).click();
  await expect(page.getByRole("caption")).toHaveText("Participants ranked by likes");

  // On public pages the consumer tabs are gone: Studio is home.
  await page.goto(`/c/${await spiceId(page)}`);
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Compete" })).toHaveCount(0);
});

test("signup offers personal and business accounts", async ({ page }) => {
  await page.goto("/signup?type=business");
  await expect(page.getByRole("radio", { name: /Business/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: /Personal/ }).click();
  await expect(page.getByRole("radio", { name: /Personal/ })).toHaveAttribute("aria-checked", "true");
});

test("a personal account watches the entries and can like and share them", async ({ page }) => {
  await signInApi(page, "ben@example.com");
  const id = await spiceId(page);
  await page.goto(`/c/${id}`);
  const tiles = page.locator(`a[href^="/c/${id}/watch?v="]`);
  await expect(tiles.first()).toBeVisible();
  const second = await tiles.nth(1).getAttribute("href");
  await tiles.nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/c/${id}/watch`));
  const videoId = new URL(second!, "http://x").searchParams.get("v")!;
  const caption = (await (await page.request.get(`/api/v1/videos/${videoId}`)).json()).video?.caption as string | undefined;
  await expect(page.getByRole("link", { name: "The Spice Challenge", exact: true })).toBeVisible();
  // The tapped entry is the one on screen.
  if (caption) await expect(page.getByText(caption.slice(0, 30)).first()).toBeInViewport();
  const like = page.getByRole("button", { name: /^Like, / }).first();
  await expect(like).toBeVisible();
  await expect(page.getByRole("button", { name: /Share/ }).first()).toBeVisible();
});
