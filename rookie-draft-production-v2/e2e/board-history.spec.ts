// Data Health: saved draft boards, on a phone-sized screen. Every response is made up.
import { expect, test } from "@playwright/test";
import { mockApi, signIn } from "./fixtures";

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
