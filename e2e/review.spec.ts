import { expect, test } from "@playwright/test";

// Closes pending requests in the local database. Run `npm run db:seed` to reset.
test("review through the chat and sign with the card", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Show the queue" }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.getByText(/requests are waiting/)).toBeVisible();

  const first = log.getByRole("button", { name: /^Review PA-\d{4}/ }).first();
  const id = (await first.textContent())!.trim();
  await first.click();

  await expect(log.getByText(`Reviewing ${id}`)).toBeVisible();
  await expect(page.getByRole("heading", { name: `Sign off ${id}` })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Sign and submit" }).click();
  await expect(log.getByText(`${id} is closed`)).toBeVisible();

  // The request page lives at its record ID; find it through the queue.
  await page.goto(`/queue?status=decided&q=${id}`);
  await expect(page.getByRole("radio", { name: /Decided/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("link", { name: id }).click();
  await expect(page).toHaveURL(/\/reviews\/[0-9a-f-]{36}$/);
  await expect(page.getByText("AI draft signed as written")).toBeVisible();

  // Ask in chat: the assistant answers with options, and an option acts.
  await page.getByRole("link", { name: "Ask in chat" }).click();
  const options = page.getByRole("group", { name: "Suggested replies" });
  await expect(options).toBeVisible({ timeout: 10_000 });
  await options.getByRole("button", { name: `Reopen ${id}` }).click();
  await expect(page.getByText(`${id} is back in the queue`)).toBeVisible();
});

test("answer the sign-off by typing", async ({ page }) => {
  await page.goto("/");
  const box = page.getByLabel("Message the assistant");
  await box.fill("review the next urgent request");
  await box.press("Enter");
  await expect(page.getByRole("heading", { name: /^Sign off PA/ })).toBeVisible({ timeout: 20_000 });

  await box.fill("reject");
  await box.press("Enter");
  await expect(page.getByText(/moved to manual review/)).toBeVisible();
});

test("the conversation is still there after visiting the queue", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Show the queue" }).click();
  await expect(page.getByText(/requests are waiting/)).toBeVisible();

  await page.getByRole("link", { name: "Queue" }).click();
  await expect(page.getByRole("heading", { name: "Review queue" })).toBeVisible();
  await page.getByRole("link", { name: "Assistant" }).click();

  await expect(page.getByText(/requests are waiting/)).toBeVisible();
  await page.getByRole("button", { name: "New conversation" }).click();
  await expect(page.getByRole("heading", { name: "What should we review" })).toBeVisible();
});
