import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// WCAG 2.2 A and AA rules, on every page, in both color schemes.
for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    for (const path of ["/", "/queue", "/queue?status=all"]) {
      test(`${path} has no WCAG A/AA violations`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
      });
    }

    test("a review page and a sign-off card have no WCAG A/AA violations", async ({ page }) => {
      await page.goto("/queue");
      await page.getByRole("link", { name: /PA-\d+/ }).first().click();
      await page.waitForURL(/\/reviews\//);
      let { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => v.id)).toEqual([]);

      await page.goto("/");
      await page.getByRole("textbox").fill("Review the next urgent request");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: /Sign and submit|Sign edited/ })).toBeVisible({ timeout: 20_000 });
      ({ violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze());
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    });
  });
}
