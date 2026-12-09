import { expect, test } from "@playwright/test";

// Closes one pending request in the local database. Run `npm run db:seed` to reset.
test("a reviewer runs the agent and signs its draft", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Review queue" })).toBeVisible();

  const firstLink = page.getByRole("table").getByRole("link").first();
  const id = (await firstLink.textContent())!;
  await firstLink.click();
  await expect(page.getByRole("heading", { level: 1, name: id })).toBeVisible();

  await page.getByRole("button", { name: "Start review" }).click();
  await expect(page.getByRole("list", { name: "Agent steps" }).locator(":scope > li")).toHaveCount(4, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Your signature is needed" })).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: "Sign and submit" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${id} was closed` })).toBeVisible();

  await page.goto(`/reviews/${id}`);
  await expect(page.getByText("AI draft signed as written")).toBeVisible();
});
