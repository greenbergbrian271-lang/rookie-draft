import { test, expect } from "@playwright/test";
import { LONG_NOTE, openArchive } from "./archive";

test("a past year keeps the toolbar, with editing tools locked and Compare Players open", async ({ page }) => {
  await openArchive(page, 2024);
  await page.goto("/final-draft-board");
  await expect(page.locator(".historical-source-label")).toHaveText("2024 archive · view only");
  await page.getByRole("button", { name: "Scouting Tools" }).click();
  const items = page.getByRole("menu", { name: "Scouting Tools" }).getByRole("menuitem");
  await expect(items).toHaveCount(7);
  for (const item of await items.all()) await expect(item).toBeDisabled();
  await page.getByRole("button", { name: "GM Tools" }).click();
  await expect(page.getByRole("menuitem", { name: "Draft Declarations" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Compare Players" }).click();
  await expect(page.getByText("Owen Archiveson").last()).toBeVisible();
});

test("past-year scouting: search, compare and notes work, inputs don't, and nothing is saved", async ({ page }) => {
  const calls = await openArchive(page, 2024);
  await page.goto("/scouting");
  const card = page.locator("#qb-eval-701");
  await expect(card.locator(".qb-game-note-text")).toContainText("Line 30 of the archived note.");
  expect(LONG_NOTE.split("\n")).toHaveLength(30);
  await expect(card.locator(".qb-grade-slider").first()).toBeDisabled();
  await expect(card.getByRole("combobox").first()).toBeDisabled();
  await expect(card.locator(".qb-grade-number").first()).toHaveCSS("pointer-events", "none");
  await expect(page.getByRole("button", { name: /Lock ranking|Add game/ })).toHaveCount(0);
  await page.getByPlaceholder("Search quarterbacks…").fill("bygone");
  await expect(page.locator(".qb-prospect-row")).toHaveCount(1);
  await page.getByPlaceholder("Search quarterbacks…").fill("");
  await card.getByRole("button", { name: "Owen Archiveson" }).click();
  await expect(page.locator(".player-profile-modal")).toBeVisible();
  await page.locator(".player-profile-close").click();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.getByRole("button", { name: /Players ▾/ }).click();
  const box = page.getByRole("checkbox").first(),
    before = await box.isChecked();
  await box.click();
  expect(await box.isChecked()).toBe(!before);
  expect(calls.filter(c => c.method !== "GET")).toEqual([]);
});

test("classes without scouting cards can be filtered and open player cards", async ({ page }) => {
  await openArchive(page, 2021);
  await page.goto("/scouting");
  await expect(page.locator(".historical-early-row")).toHaveCount(2);
  await page.getByRole("button", { name: "WR", exact: true }).click();
  await expect(page.locator(".historical-early-row")).toHaveCount(1);
  await expect(page.locator(".historical-early-row strong")).toHaveText("2"); // original rank, not the filtered one
  await page.getByRole("button", { name: "Rory Yesteryear" }).click();
  await expect(page.locator(".player-profile-modal")).toBeVisible();
});

test("past-year homepage asks for that class's own season and offers no edits", async ({ page }) => {
  const calls = await openArchive(page, 2024),
    starts: string[] = [];
  page.on("request", r => {
    const u = new URL(r.url());
    if (u.pathname === "/api/college-football") starts.push(u.searchParams.get("start") || "");
  });
  await page.goto("/");
  await expect(page.getByText("2023 college season, with the 2024 class. View only.")).toBeVisible();
  await expect.poll(() => starts).toContain("20230830");
  await expect(page.getByRole("button", { name: /Watch Now|Watch Later/ })).toHaveCount(0);
  expect(calls.filter(c => c.method !== "GET")).toEqual([]);
});

test("the glossary shows the live settings but can't be edited from a past year", async ({ page }) => {
  await openArchive(page, 2024);
  await page.route("**/api/scouting-glossary", r =>
    r.fulfill({
      json: {
        rows: [
          ["Category", "Value"],
          ["Team fit weight", "10%"],
        ],
        formulaRefs: {},
        customRows: [],
        hiddenRows: [],
      },
    }),
  );
  await page.goto("/scouting-glossary");
  await expect(page.getByText("View only.", { exact: true })).toBeVisible();
  await expect(page.locator(".glossary-table tbody")).toHaveJSProperty("inert", true);
  await expect(page.getByRole("button", { name: /Add row/ })).toHaveCount(0);
});

test("switching back to the active year brings the editing tools back", async ({ page }) => {
  await openArchive(page, 2024);
  await page.goto("/final-draft-board");
  await page.locator(".year-select").selectOption("2027");
  await expect(page.getByText(/archive · view only/)).toHaveCount(0);
  await page.getByRole("button", { name: "Scouting Tools" }).click();
  await expect(page.getByRole("menuitem", { name: "Add Player" })).toBeEnabled();
});
