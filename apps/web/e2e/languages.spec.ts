/**
 * Arabic and Hebrew: the consumer app switches to right-to-left with translated interface text.
 */
import { expect, test } from "@playwright/test";

for (const [locale, heading, nav] of [
  ["ar", "انشر فيديو. اربح جوائز حقيقية من أنشطة تجارية حقيقية.", "استكشف"],
  ["he", "פרסמו סרטון. זכו בפרסים אמיתיים מעסקים אמיתיים.", "גילוי"],
] as const) {
  test(`Discover in ${locale} is right-to-left and translated`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "vybe_locale", value: locale, url: baseURL! }]);
    await page.goto("/discover");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.getByRole("link", { name: nav }).first()).toBeVisible();
    // The brand wordmark stays in English.
    await expect(page.getByText("Business", { exact: true }).first()).toBeVisible();
  });
}
