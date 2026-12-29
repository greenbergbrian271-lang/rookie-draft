import { test, expect } from "@playwright/test";
import { mockApi, signIn } from "./fixtures";

test("Evaluate holds the scouting pages, and retired addresses still lead somewhere", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/draft-day-board");
  await expect(page).toHaveURL(/\/draft-day$/);
  await page.goto("/post-game-review");
  await expect(page).toHaveURL(/\/scouting/);
  const nav = page.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByText("Scout", { exact: true })).toHaveCount(0);
  for (const name of ["Players to Scout", "Scouting", "Final Draft Board", "Comps Database"])
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
});
