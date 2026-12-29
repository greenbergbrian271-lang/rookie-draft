import { test, expect } from "@playwright/test";
import { mockApi, signIn } from "./fixtures";

const PICKS = [{ overall: 3, pos: "QB", name: "Caleb Mockridge", team: "Raiders", college: "Army" }];

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.route("**/api/nfl-draft-results*", r => r.fulfill({ json: { picks: PICKS } }));
  await page.route("**/api/nfl-player-grades*", r => r.fulfill({ json: { dataset: null, rows: [], history: [] } }));
});

test("War Room: a drafted prospect moves off best available and his name opens the player card", async ({ page }) => {
  await page.goto("/nfl-draft-war-room");
  await expect(page.locator("iframe")).toHaveCount(0);
  const result = page.getByRole("row", { name: /Caleb Mockridge/ });
  await expect(result).toContainText("Raiders");
  await expect(page.getByRole("listitem").filter({ hasText: "Marcus Testwell" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Caleb Mockridge" })).toHaveCount(0);
  await page.getByRole("button", { name: "Marcus Testwell" }).click();
  await expect(page.locator(".nfc-modal")).toBeVisible();
});

test("War Room: a QB input changes the score and is still there after a reload", async ({ page }) => {
  await page.goto("/nfl-draft-war-room?view=environments");
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Jets" }) });
  const score = card.locator("header strong"),
    before = await score.innerText();
  const input = card.getByLabel("HC/OC quality");
  await input.fill((await input.inputValue()) === "10" ? "0" : "10");
  await input.press("Enter");
  await expect(score).not.toHaveText(before);
  const after = await score.innerText();
  await page.reload();
  await expect(score).toHaveText(after);
});

test("War Room: tabs work from the keyboard and the old address redirects", async ({ page }) => {
  await page.goto("/nfl-draft.html");
  await expect(page).toHaveURL(/\/nfl-draft-war-room$/);
  await page.getByRole("tab", { name: "Draft Results" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/view=depth/);
  await expect(page.getByRole("tab", { name: "Depth Charts" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "AFC East" })).toBeVisible();
});
