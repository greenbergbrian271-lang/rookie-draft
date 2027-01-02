// Board history on a phone-sized screen: Data Health, the Final Draft Board and the player card. Every response is made up.
import { expect, test } from "@playwright/test";
import { BOARD, mockApi, signIn } from "./fixtures";

test.use({ viewport: { width: 430, height: 740 } });

const held = {
  draftClass: 2027,
  canSave: true,
  boards: [
    { key: "base", label: "Base", lastDay: "2027-01-05", players: 80, days: 4 },
    { key: "league:x", label: "Last Man Standing", lastDay: "2027-01-04", players: 80, days: 3 },
  ],
  lastRun: {
    day: "2027-01-05",
    draftClass: 2027,
    boards: [
      { key: "base", label: "Base", saved: true, graded: 75 },
      {
        key: "league:x",
        label: "Last Man Standing",
        saved: false,
        graded: 50,
        reason: "graded players fell from 75 to 50",
        canConfirm: true,
      },
    ],
  },
};

test("a board that was not saved is explained, and can be confirmed", async ({ page }) => {
  await signIn(page);
  const calls = await mockApi(page);
  let fixed = false;
  await page.route("**/api/board-history", async route => {
    if (route.request().method() === "POST") {
      calls.push({ method: "POST", path: "/api/board-history", body: route.request().postDataJSON() });
      fixed = true;
      return route.fulfill({ json: { day: "2027-01-05", boards: held.lastRun.boards } });
    }
    return route.fulfill({ json: fixed ? { ...held, lastRun: null } : held });
  });
  await page.goto("/data-health");
  await expect(page.getByText("Not saved: Last Man Standing")).toBeVisible();
  await expect(page.getByText("graded players fell from 75 to 50")).toBeVisible();
  await expect(page.getByText("Jan 5 · 80 players · 4 days saved")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "This is right, save it" }).click();
  await expect(page.getByText("All 2 boards saved for Jan 5.")).toBeVisible();
  await expect(page.getByText("Not saved: Last Man Standing")).toHaveCount(0);
  expect(calls.find(c => c.method === "POST")?.body).toEqual({ confirm: { "league:x": 50 } });
});

test("before the first save it says when saving starts, and a preview has no save button", async ({ page }) => {
  await signIn(page);
  await mockApi(page);
  await page.route("**/api/board-history", route =>
    route.fulfill({ json: { draftClass: 2027, canSave: false, boards: [], lastRun: null } }),
  );
  await page.goto("/data-health");
  await expect(page.getByText(/No 2027 board has been saved yet/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save now" })).toHaveCount(0);
});

const item = (id: number, name: string, from: number | null, to: number | null, why: string, hasCard = true) => ({
  id: String(id),
  name,
  position: "WR",
  positionRank: 1,
  from,
  to,
  gradeFrom: from ? 80 : null,
  gradeTo: to ? 91.2 : null,
  why: [why],
  hasCard,
});
const MOVES = {
  view: "base",
  from: "2027-01-04",
  message: null,
  moves: { 901: { spots: 12 }, 902: { spots: -1 }, 903: { spots: 0, tag: "New" } },
  changes: {
    risers: [item(901, "Marcus Testwell", 13, 1, "Grade edits: Route Running 7 → 8 (Jan 6).")],
    fallers: [item(902, "Dante Fixture", 1, 2, "No edit is logged for him.")],
    added: [item(903, "Caleb Mockridge", null, 3, "First saved on the board Jan 6.")],
    left: [item(950, "Gone Player", 4, null, "Archived on Jan 6.", false)],
    pushed: [],
  },
};

async function openBoard(page: any) {
  await signIn(page);
  const calls = await mockApi(page);
  await page.route("**/api/board-history/moves*", (r: any) => {
    const since = new URL(r.request().url()).searchParams.get("since");
    return r.fulfill({
      json:
        since === "month"
          ? { ...MOVES, since, from: null, moves: {}, changes: null, message: "Not enough history for a month yet." }
          : { ...MOVES, since },
    });
  });
  await page.route("**/api/board-history/board*", (r: any) => {
    const day = new URL(r.request().url()).searchParams.get("day");
    return r.fulfill({
      json: day
        ? { rows: [{ ...BOARD.rows[1], overallRank: 1, hasCard: false }] }
        : { days: ["2027-01-04", "2027-01-03"] },
    });
  });
  await page.goto("/final-draft-board");
  await expect(page.getByText("Moves since the Jan 4 save.")).toBeVisible();
  return calls;
}

test("board: arrows grow with the move, and say so when there isn't enough history", async ({ page }) => {
  const calls = await openBoard(page);
  await expect(page.getByLabel("Up 12 spots").locator("svg")).toHaveCount(3);
  await expect(page.getByLabel("Down 1 spot").locator("svg")).toHaveCount(1);
  await expect(page.locator(".overall-rank").filter({ hasText: "New" })).toHaveCount(1);
  expect(calls.some(c => c.path === "/api/board-history/visit" && c.method === "POST")).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // The chosen period fits its box in full.
  for (const label of ["Past week", "Past month", "Last visit"]) {
    await page.getByLabel("Show moves since").selectOption({ label });
    const cut = await page.getByLabel("Show moves since").evaluate((el: HTMLSelectElement) => {
      const s = getComputedStyle(el),
        c = document.createElement("canvas").getContext("2d")!;
      c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      return (
        c.measureText(el.selectedOptions[0].text).width -
        (el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight))
      );
    });
    expect(cut, label).toBeLessThanOrEqual(0);
  }
  await page.getByLabel("Show moves since").selectOption("month");
  await expect(page.getByText("Not enough history for a month yet.")).toBeVisible();
  await expect(page.getByLabel("Up 12 spots")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /What changed/ })).toBeDisabled();
});

test("board: What changed lists each move and why, and only a name opens a card", async ({ page }) => {
  await openBoard(page);
  await page.getByRole("button", { name: "What changed 4" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Grade edits: Route Running 7 → 8 (Jan 6).")).toBeVisible();
  await expect(sheet.getByText("13 → 1")).toBeVisible();
  await expect(sheet.getByText("Gone Player")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Gone Player" })).toHaveCount(0);
  await sheet.getByText("13 → 1").click();
  await expect(page.locator(".player-profile-modal")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Marcus Testwell" }).click();
  await expect(page.locator(".player-profile-modal")).toBeVisible();
});

test("board: an earlier date is labeled, view only, and one tap from today", async ({ page }) => {
  await openBoard(page);
  await page.getByLabel("View the board as of").selectOption("2027-01-03");
  await expect(page.getByText("Board as of Jan 3, 2027")).toBeVisible();
  await expect(page.locator(".board-player-name")).toHaveText(["Dante Fixture"]);
  await expect(page.getByRole("button", { name: "Dante Fixture" })).toHaveCount(0);
  await expect(page.getByLabel("Show moves since")).toHaveCount(0);
  await expect(page.getByLabel(/^(Up|Down) /)).toHaveCount(0);
  await page.getByRole("button", { name: "Back to today" }).click();
  await expect(page.locator(".board-player-name")).toHaveCount(3);
  await expect(page.getByText("Board as of")).toHaveCount(0);
});

test("player card: rank over time, with a gap for a missed night", async ({ page }) => {
  await openBoard(page);
  const point = (day: string, rank: number) => ({ day, rank, positionRank: rank, tier: 1, grade: 90 - rank });
  await page.route("**/api/board-history/player*", r =>
    r.fulfill({
      json: {
        points: [point("2027-01-01", 9), point("2027-01-02", 8), point("2027-01-04", 2)],
        views: [{ key: "base", label: "Base" }],
      },
    }),
  );
  await page.getByRole("button", { name: "Marcus Testwell" }).click();
  await page.getByRole("button", { name: "Timeline" }).click();
  await expect(page.getByText("#2 · WR2 · Tier 1")).toBeVisible();
  await expect(page.getByText(/Dashed means no save/)).toBeVisible();
  const chart = page.getByRole("img", { name: /^Overall rank from Jan 1 to Jan 4/ });
  await chart.click({ position: { x: 32, y: 90 } });
  await expect(page.getByText("#9 · WR9 · Tier 1")).toBeVisible();
  await expect(page.getByText("81.00")).toBeVisible();
});
