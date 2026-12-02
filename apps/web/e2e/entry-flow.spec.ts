/**
 * Entering a challenge in one step: film/upload → checklist → "Post & enter" → celebration with sharing → entry stats.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { signInApi } from "./helpers";

const SAMPLE = resolve(dirname(fileURLToPath(import.meta.url)), "../../../packages/db/seed-media/entry-ayesha-spice.mp4");

test("post and enter in one step, then share and see stats", async ({ page }) => {
  test.setTimeout(120_000);
  await signInApi(page, "chloe@example.com");
  const list = await (await page.request.get("/api/v1/competitions?status=active")).json();
  const spice = list.data.find((c: { title: string }) => c.title === "The Spice Challenge");
  await page.goto(`/create?competition=${spice.id}`);
  // Each person can enter once; a rerun against the same database has nothing left to test.
  test.skip(await page.getByText("You can't enter this one").isVisible(), "already entered in this database");

  await expect(page.getByRole("heading", { name: "Your entry checklist" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(SAMPLE);
  await expect(page.getByText(/^Keep \d+:\d\d of/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/^Ready/)).toBeVisible({ timeout: 60_000 });

  const post = page.getByRole("button", { name: "Post & enter" });
  await expect(post).toBeDisabled(); // rules not accepted yet
  await page.getByRole("checkbox", { name: /I accept the/ }).check();
  const productPicker = page.locator("section[aria-labelledby=entry-check] select");
  if (await productPicker.count()) await productPicker.selectOption({ index: 1 });
  await expect(post).toBeEnabled();
  await post.click();

  await expect(page.getByRole("heading", { name: "You're in!" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Share your entry" }).click();
  await expect(page.getByRole("dialog", { name: "Share" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share to several" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  await page.getByRole("link", { name: "See your entry stats" }).click();
  await expect(page.getByRole("heading", { name: "The Spice Challenge" })).toBeVisible();
  await expect(page.getByLabel("Your numbers")).toBeVisible();
  await expect(page.getByText("Visits from your shares")).toBeVisible();
});

test("an entry's stats page makes a story card", async ({ page }) => {
  await signInApi(page, "arjun@example.com");
  const mine = await (await page.request.get("/api/v1/me/entries")).json();
  await page.goto(`/me/entries/${mine.data[0].id}`);
  await expect(page.getByLabel("Your numbers")).toBeVisible();
  await page.getByRole("button", { name: "Make a story card" }).click();
  const preview = page.getByRole("img", { name: "Story card preview" });
  await expect(preview).toBeVisible({ timeout: 15_000 });
  // A real 9:16 image was drawn.
  const size = await preview.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
  expect(size).toEqual([1080, 1920]);
});
