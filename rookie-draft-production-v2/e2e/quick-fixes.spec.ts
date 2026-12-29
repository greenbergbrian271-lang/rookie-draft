import { test, expect } from "@playwright/test";
import { BOARD, PLAYERS, mockApi, signIn } from "./fixtures";

test("opening the homepage saves nothing; Refresh asks for missing jersey numbers", async ({ page }) => {
  const calls = await mockApi(page);
  await signIn(page);
  // A player with a hand-checked number that isn't saved yet: the old homepage saved it on load.
  await page.route("**/api/players", r =>
    r.request().method() === "GET"
      ? r.fulfill({ json: [...PLAYERS, { ...PLAYERS[0], id: 950, name: "Antwan Raymond", jersey_number: null }] })
      : r.fallback(),
  );
  await page.goto("/");
  await expect(page.getByText("Antwan Raymond").first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(calls.filter(c => c.path === "/api/players" && c.method !== "GET")).toEqual([]);
  expect(calls.some(c => c.path === "/api/player-media/jerseys")).toBe(false);
  await page.getByRole("button", { name: "Refresh Schedule" }).click();
  await expect.poll(() => calls.some(c => c.path === "/api/player-media/jerseys" && c.method === "POST")).toBe(true);
});

test("in January the homepage stays on the current season and keeps NFL games", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-01-03T17:00:00Z"));
  await mockApi(page);
  await signIn(page);
  const days: string[] = [],
    ranges: string[] = [];
  await page.route("**/api/nfl-football*", r => {
    days.push(new URL(r.request().url()).searchParams.get("date") || "");
    return r.fulfill({ json: { events: [] } });
  });
  page.on("request", r => {
    const u = new URL(r.url());
    if (u.pathname === "/api/college-football") ranges.push(u.searchParams.get("start") || "");
  });
  await page.goto("/");
  await expect.poll(() => days.length).toBeGreaterThan(7);
  expect(days).toContain("20270103");
  expect([...days, ...ranges].filter(d => d > "20270201")).toEqual([]);
});
