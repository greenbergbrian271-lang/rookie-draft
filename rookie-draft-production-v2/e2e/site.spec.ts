import { test, expect } from "@playwright/test";
import { mockApi, signIn, PASSWORD, PLAYERS } from "./fixtures";

test("sign in: wrong password is rejected, right password opens the site", async ({ page }) => {
  await mockApi(page);
  await page.goto("/final-draft-board");
  await expect(page).toHaveURL(/\/admin/);
  const box = page.getByPlaceholder("Owner password");
  await box.fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/incorrect/i)).toBeVisible();
  await box.fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  // after signing in, the site returns you to the page you were trying to open
  await expect(page).toHaveURL(/\/final-draft-board/);
  await expect(page.getByRole("button", { name: PLAYERS[0].name }).first()).toBeVisible();
});

test("Final Draft Board loads players", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/final-draft-board");
  for (const p of PLAYERS) await expect(page.getByRole("button", { name: p.name }).first()).toBeVisible();
});

test("player card opens from the name, not from elsewhere on the row", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/final-draft-board");
  const name = page.locator(".board-player-name", { hasText: PLAYERS[0].name }).first();
  await expect(name).toBeVisible();
  // clicking another cell in the same row must not open the card
  await name.locator("xpath=ancestor::tr").locator("td").last().click();
  await expect(page.locator(".player-profile-modal")).toHaveCount(0);
  await name.click();
  const card = page.locator(".player-profile-modal");
  await expect(card).toBeVisible();
  await expect(card.getByRole("heading", { name: PLAYERS[0].name })).toBeVisible();
  await card.locator(".player-profile-close").click();
  await expect(card).toHaveCount(0);
});

test("homepage Watch Later saves the game and confirms", async ({ page }) => {
  const calls = await mockApi(page);
  await signIn(page);
  await page.goto("/");
  const button = page.getByRole("button", { name: "Watch Later" }).first();
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole("status").filter({ hasText: "Added to Watch List" })).toBeVisible();
  await expect(page.getByRole("button", { name: /On Watch List/ }).first()).toBeVisible();
  const saved = calls.find(c => c.method === "POST" && c.path === "/api/watch-list");
  expect(saved?.body?.id).toBe("401999001");
});

test("player search finds a prospect and opens his card", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/final-draft-board");
  await page.getByRole("button", { name: "Search players" }).click();
  const input = page.getByRole("combobox", { name: "Search players" });
  await input.fill("mockr");
  await expect(page.getByRole("option", { name: /Caleb Mockridge/ })).toBeVisible();
  await input.press("Enter");
  await expect(page.locator(".player-profile-modal").getByRole("heading", { name: "Caleb Mockridge" })).toBeVisible();
});
