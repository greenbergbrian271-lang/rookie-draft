import { test, expect } from "@playwright/test";
import { BOARD, mockApi, signIn } from "./fixtures";
import { ARCHIVE, openArchive } from "./archive";

test("iPhone: toolbar search opens and finds a player", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/final-draft-board");
  await page.getByRole("button", { name: "Search players" }).click();
  await page.getByRole("combobox", { name: "Search players" }).fill("testw");
  await page.getByRole("option", { name: /Marcus Testwell/ }).click();
  await expect(page.locator(".player-profile-modal").getByRole("heading", { name: "Marcus Testwell" })).toBeVisible();
  // nothing on the page should be wider than the phone screen
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

for (const view of ["draft", "environments", "depth", "capital", "settings"])
  test("iPhone: War Room " + view + " fits the screen", async ({ page }) => {
    await mockApi(page);
    await signIn(page);
    await page.goto("/nfl-draft-war-room?view=" + view);
    await expect(page.getByRole("tab", { selected: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });

test("iPhone: the Evaluate menu fits on one screen and opens a page", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/watch-list");
  await page.getByRole("button", { name: "Evaluate" }).click();
  const last = page.getByRole("menuitem", { name: "Scouting Glossary" });
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.getByRole("menuitem", { name: "Final Draft Board" }).click();
  await expect(page).toHaveURL(/final-draft-board/);
});

test("iPhone: reviewing declarations from the homepage shows readable cards with the call on screen", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-22T14:00:00Z")); // the homepage panel only shows Dec 1 – Jan 31
  await mockApi(page);
  await signIn(page);
  const finding = (playerId: number, name: string, position: string, college: string, headline: string) => ({
    playerId,
    name,
    position,
    college,
    decision: "RETURNING",
    confidence: "Medium",
    summary: `On3 (2026-12-21): "${headline}"`,
    via: "news",
    foundAt: "2026-12-22T11:05:00Z",
    evidence: [
      {
        outlet: "On3",
        url: "https://www.on3.com/x",
        headline,
        date: "2026-12-21",
        claim: "",
        kind: "news",
        grounded: true,
      },
    ],
  });
  await page.route("**/api/draft-declarations/overnight*", r =>
    r.fulfill({
      json: {
        lastRun: { finishedAt: "2026-12-22T11:05:00Z", errors: [] },
        feed: { newSince: 0, seenAt: null },
        pending: [
          finding(
            901,
            "Marcus Testwell",
            "WR",
            "Army",
            "Star Army WR Marcus Testwell will return to the Black Knights in 2027",
          ),
          finding(
            902,
            "Dante Fixture",
            "RB",
            "Navy",
            "Navy RB Dante Fixture is returning to school after entering the transfer portal in his final year of eligibility",
          ),
        ],
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: /Needs your review/ }).click();
  const dialog = page.getByRole("dialog", { name: "Draft Declarations" }),
    rows = dialog.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    expect((await row.boundingBox())!.height).toBeLessThan(420);
    const call = row.getByRole("combobox", { name: /Your call/ });
    await call.scrollIntoViewIfNeeded();
    await expect(call).toBeInViewport({ ratio: 1 });
  }
  expect(
    await dialog.evaluate(d => {
      const p = d.firstElementChild!;
      return p.scrollWidth - p.clientWidth;
    }),
  ).toBeLessThanOrEqual(1);
  await rows.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("review.png") });
});

test("iPhone: undecided players show school colors and photos, and filter by position", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-22T14:00:00Z"));
  await mockApi(page);
  await signIn(page);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.route("https://photos.test/**", r => r.fulfill({ contentType: "image/png", body: png }));
  const make = (id: number, name: string, position: string, college: string, photo = true) => ({
    id,
    name,
    position,
    college,
    draft_class: 2027,
    scouting_status: "TO_SCOUT",
    watch_order: id,
    headshot_url: photo ? `https://photos.test/${id}.png` : null,
  });
  const extra = Array.from({ length: 20 }, (_, i) =>
    make(950 + i, `Sample Receiver ${i + 1}`, "WR", ["Oregon", "LSU", "Miami (FL)", "San Diego State"][i % 4]),
  );
  await page.route("**/api/players", r =>
    r.fulfill({
      json: [
        make(901, "Alonzo Testwell-Longname III", "QB", "UCF"),
        make(902, "Dante Fixture", "RB", "Texas"),
        make(903, "Reed Mockridge", "RB", "Auburn", false),
        make(904, "Aaron Laterpick", "RB", "Duke"),
        ...extra,
      ],
    }),
  );
  await page.route("**/api/workflow-tags*", r => r.fulfill({ json: [] }));
  await page.route("**/api/draft-declarations/decided*", r => r.fulfill({ json: { declared: [], returning: [] } }));
  await page.goto("/");
  await page.getByRole("button", { name: /^Undecided/ }).click();
  const dialog = page.getByRole("dialog", { name: "Draft Declarations" }),
    record = dialog.getByRole("button", { name: "Record decision" });
  await expect(record).toHaveCount(24);
  await page.screenshot({ path: test.info().outputPath("undecided-all.png") });
  expect(
    await dialog.evaluate(d => {
      const p = d.firstElementChild!;
      return p.scrollWidth - p.clientWidth;
    }),
  ).toBeLessThanOrEqual(1);
  // The filter stays on screen at the bottom of a long list.
  await record.last().scrollIntoViewIfNeeded();
  const rb = dialog.getByRole("button", { name: /^RB/ });
  await expect(rb).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath("undecided-scrolled.png") });
  await rb.click();
  await expect(rb).toHaveAttribute("aria-pressed", "true");
  await expect(rb).toHaveCSS("background-color", "rgb(32, 206, 183)"); // --pos-rb
  await expect(record).toHaveCount(3);
  const row = dialog.getByText("Dante Fixture").locator("../..");
  await expect(row).toHaveCSS("background-color", "rgb(191, 87, 0)");
  await expect(row.locator("img")).toHaveAttribute("src", "https://photos.test/902.png");
  // Players to Scout order first (watch order 902 before 903), then A–Z on request.
  const names = () =>
    dialog
      .locator("strong")
      .filter({ hasText: /Fixture|Mockridge|Aaron/ })
      .allTextContents();
  expect(await names()).toEqual(["Dante Fixture", "Reed Mockridge", "Aaron Laterpick"]);
  await dialog.getByRole("button", { name: "A–Z" }).click();
  expect(await names()).toEqual(["Aaron Laterpick", "Dante Fixture", "Reed Mockridge"]);
  await expect(dialog.getByText("RM", { exact: true })).toBeVisible(); // no photo: initials
  await page.screenshot({ path: test.info().outputPath("undecided-rb.png") });
});

test("iPhone: a past year has the same menus and every page fits the screen", async ({ page }) => {
  await openArchive(page, 2024);
  await page.goto("/final-draft-board");
  for (const name of ["Evaluate", "Draft", "In-Season Management", "Data & Settings"])
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath("archive-board.png") });
  await page.getByRole("button", { name: "Scouting Tools" }).click();
  await page.screenshot({ path: test.info().outputPath("archive-tools.png") });
  for (const [link, url] of [
    ["Scouting", /\/scouting$/],
    ["Players to Scout", /players-to-scout/],
    ["Game Notes", /game-notes/],
    ["Watch List", /watch-list/],
  ] as const) {
    await page.locator(".nav-mobile-btn").first().click();
    await page.getByRole("menuitem", { name: link, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expect(page.locator(".historical-source-label")).toHaveText("2024 archive · view only");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: test.info().outputPath("archive-" + link.replace(/ /g, "-") + ".png") });
  }
});

test("iPhone: both boards show photo, name and a one-line grade with nothing to scroll sideways", async ({ page }) => {
  await openArchive(page, 2024);
  const long = {
    ...ARCHIVE[0],
    headshot_url: "https://photos.test/701.png",
    gradeSource: "Final",
    draftResult: "1.01, Bears",
    authoritativeGrade: 102.38946875,
    preDraftGrade: 97.4,
    finalGrade: 102.38946875,
  };
  await page.route("https://photos.test/**", r =>
    r.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        "base64",
      ),
    }),
  );
  await page.route("**/api/player-photos*", r =>
    r.fulfill({
      json: { fixes: { 702: { url: "https://photos.test/702.png", logo: "" } }, unresolved: [], remaining: 0 },
    }),
  );
  const rows = [
    {
      ...long,
      overallRank: 1,
      positionRank: 1,
      tier: 1,
      tierGapBefore: null,
      boardGrade: 102.38946875,
      sourceGrade: 102.38946875,
      handcuffAdjustment: 0,
    },
    {
      ...ARCHIVE[1],
      gradeSource: "Final",
      draftResult: null,
      authoritativeGrade: 94.00000000000003,
      overallRank: 2,
      positionRank: 2,
      tier: 2,
      tierGapBefore: 8.39,
      boardGrade: 94.00000000000003,
      sourceGrade: 94,
      handcuffAdjustment: 0,
    },
  ];
  await page.route("**/api/final-board/live*", r => r.fulfill({ json: { rows } }));
  await page.route("**/api/grades?*", r => r.fulfill({ json: r.request().url().endsWith("2024") ? rows : [] }));
  for (const path of ["/final-draft-board", "/historical"]) {
    await page.goto(path);
    const grades = page.locator(".board-grade strong");
    await expect(grades).toHaveText(["102.39", "94.00"]);
    for (const g of await grades.all()) {
      expect((await g.boundingBox())!.height).toBeLessThan(32);
      await expect(g)
        .toBeInViewport({ ratio: 1 })
        .catch(async () => {
          await g.scrollIntoViewIfNeeded();
          await expect(g).toBeInViewport({ ratio: 1 });
        });
    }
    await expect(page.locator("img.board-photo")).toHaveCount(2); // the second one comes from the archive photo lookup
    expect(await page.locator(".board-table-wrap").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("iPhone: Historical Rankings keeps 3-digit ranks on one line, tiers by grade range, and colours each class", async ({
  page,
}) => {
  await openArchive(page, 2024);
  const row = (year: number, i: number) => ({
    id: year * 1000 + i,
    name: `Player ${year} ${i}`,
    position: "WR",
    college: "Army",
    draft_class: year,
    gradeSource: "Final",
    draftResult: null,
    authoritativeGrade: 101 - i * 0.6 - (2024 - year) * 0.2,
  });
  await page.route("**/api/final-board/live*", r => r.fulfill({ json: { rows: [] } }));
  await page.route("**/api/grades?*", r => {
    const year = Number(new URL(r.request().url()).searchParams.get("draftClass"));
    return r.fulfill({ json: Array.from({ length: 50 }, (_, i) => row(year, i)) });
  });
  await page.route("https://photos.test/**", r =>
    r.request().url().includes("logo")
      ? r.fulfill({
          contentType: "image/png",
          body: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
            "base64",
          ),
        })
      : r.fulfill({ status: 404 }),
  );
  await page.route("**/api/player-photos*", r =>
    r.fulfill({
      json: {
        fixes: { 2024000: { url: "https://photos.test/gone.png", logo: "https://photos.test/logo.png" } },
        unresolved: [],
        remaining: 0,
      },
    }),
  );
  await page.goto("/historical");
  const ranks = page.locator("td.overall-rank");
  await expect(ranks).toHaveCount(150);
  const last = ranks.nth(149);
  await expect(last).toHaveText("150");
  expect((await last.boundingBox())!.height).toBeLessThan(26);
  expect(await last.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.locator(".board-tier-break").first()).toContainText("100.00 and up");
  await expect(page.locator(".board-tier-break").nth(1)).toContainText("95.00 – 99.99");
  const colours = await page
    .locator(".board-accent-row")
    .evaluateAll(rows => new Set(rows.map(r => (r as HTMLElement).style.getPropertyValue("--row-accent"))).size);
  expect(colours).toBe(3);
  // a player whose photo can't be loaded shows his school's logo, not initials
  await expect(page.locator("img[data-school-logo]")).toHaveCount(1);
});

test("a stand-in scouting grade is tagged Provisional, and tapping the tag explains it", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  const rows = BOARD.rows.map((row: any, i: number) =>
    i === 1 ? { ...row, gamesWatched: 0, scoutingGradeOrigin: "NO_GAMES_MODEL_FALLBACK", hasFilmGrade: false } : row,
  );
  await page.route("**/api/final-board/live*", r => r.fulfill({ json: { ...BOARD, rows } }));
  await page.goto("/final-draft-board");
  const tag = page.getByRole("button", { name: "Provisional", exact: true });
  await expect(tag).toHaveCount(1);
  await tag.click();
  await expect(page.getByText(/average of his Production and Analytical Grades/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("iPhone: the PDF upload says to remove the password, and a locked file explains itself", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.goto("/data-center#analyst-reports");
  await expect(page.getByText("If it has a password, remove it first.")).toBeVisible();
  if (process.env.SHOTS) await page.locator("#analyst-reports").screenshot({ path: process.env.SHOTS + "/upload.png" });
  await page.locator('#analyst-reports input[type="file"]').setInputFiles("e2e/locked.pdf");
  await expect(page.getByRole("alert").filter({ hasText: "locked with a password" })).toBeVisible();
});

test("iPhone: Returning, still watching shows what holds each player, and Move now asks first", async ({ page }) => {
  const calls = await mockApi(page);
  await signIn(page);
  const person = (playerId: number, name: string, position: string, college: string, extra = {}) => ({
    playerId,
    name,
    position,
    college,
    headshotUrl: "",
    draftClass: 2027,
    detail: "",
    moveOn: "2027-02-01",
    due: true,
    blockedBy: [],
    error: "",
    ...extra,
  });
  await page.route("**/api/draft-declarations/still-watching*", r =>
    r.fulfill({
      json: {
        players: [
          person(901, "Marcus Testwell", "WR", "Army", {
            blockedBy: [{ id: 5, title: "Army vs Navy", kickoff: "", status: "NEED_TO_GRADE" }],
          }),
          person(902, "Dante Fixture", "RB", "Navy"),
        ],
      },
    }),
  );
  await page.goto("/");
  const list = page.getByRole("region", { name: "Returning, still watching" });
  await expect(list.getByText(/Waiting on Game Notes: Army vs Navy \(Need to Grade\)/)).toBeVisible();
  await expect(list.getByText("Moves to 2028 tonight.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.SHOTS) await list.screenshot({ path: process.env.SHOTS + "/watch.png" });
  await list.getByRole("button", { name: "Move now" }).last().click();
  expect(calls.some(c => c.path === "/api/returning-player" && c.method === "POST")).toBe(false);
  await list.getByRole("button", { name: "Yes, move to 2028" }).click();
  await expect.poll(() => calls.filter(c => c.path === "/api/returning-player" && c.method === "POST").length).toBe(1);
  expect(calls.find(c => c.path === "/api/returning-player" && c.method === "POST")!.body).toEqual({
    playerId: 902,
    fromDraftClass: 2027,
  });
});

test("iPhone: a Returning finding can be kept as Returning, still watching", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-30T14:00:00Z"));
  const calls = await mockApi(page);
  await signIn(page);
  await page.route("**/api/draft-declarations/overnight*", r =>
    r.request().method() === "GET"
      ? r.fulfill({
          json: {
            draftClass: 2027,
            inWindow: true,
            feed: { seenAt: null, newSince: 0 },
            lastRun: null,
            light: null,
            pending: [
              {
                playerId: 901,
                name: "Marcus Testwell",
                position: "WR",
                college: "Army",
                decision: "RETURNING",
                confidence: "High",
                summary: "",
                evidence: [
                  {
                    outlet: "ESPN",
                    url: "https://espn.com/a",
                    headline: "Testwell returning to Army",
                    date: "2026-12-29",
                    claim: "",
                    kind: "news",
                    grounded: true,
                  },
                ],
              },
            ],
          },
        })
      : r.fallback(),
  );
  await page.goto("/");
  await page.getByRole("button", { name: /Needs your review/ }).click();
  await page.getByLabel("Your call for Marcus Testwell").selectOption("WATCHING");
  await expect(page.getByText(/will stay in 2027 with a Returning tag/)).toBeVisible();
  await page.getByRole("button", { name: "Apply 1 decision" }).click();
  const done = page.getByRole("alertdialog", { name: "Saved" });
  await expect(done.getByText("Marcus Testwell marked returning, still watching")).toBeVisible();
  await expect(done.getByRole("button", { name: /Switch to/ })).toHaveCount(0); // he stays in this class
  await done.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog", { name: "Draft Declarations" })).toHaveCount(0);
  const saved = calls.filter(c => c.path === "/api/workflow-tags" && c.method === "POST");
  expect(saved.map(c => [c.body.playerId, c.body.tag])).toEqual([[901, "RETURNING_WATCH"]]);
  expect(calls.some(c => c.path === "/api/returning-player" && c.method === "POST")).toBe(false);
});

test("iPhone: applying decisions ends in a popup to close or switch year, and the page behind stays put", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-30T14:00:00Z"));
  const calls = await mockApi(page);
  await signIn(page);
  const finding = (playerId: number, name: string) => ({
    playerId,
    name,
    position: "WR",
    college: "Army",
    decision: "RETURNING",
    confidence: "High",
    summary: "",
    evidence: [],
  });
  await page.route("**/api/draft-declarations/overnight*", r =>
    r.request().method() === "GET"
      ? r.fulfill({
          json: {
            pending: [finding(901, "Marcus Testwell"), finding(902, "Dante Fixture")],
            lastRun: null,
            light: null,
          },
        })
      : r.fallback(),
  );
  let fail = true;
  await page.route("**/api/returning-player", r => {
    const { playerId } = r.request().postDataJSON();
    return playerId === 902 && fail
      ? r.fulfill({ status: 500, json: { error: "Try again" } })
      : r.fulfill({ json: { toDraftClass: 2028 } });
  });
  await page.goto("/");
  const review = page.getByRole("button", { name: /Needs your review/ });
  await review.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 60));
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(0);
  await review.click();
  const dialog = page.getByRole("dialog", { name: "Draft Declarations" });
  await expect(dialog).toBeVisible();
  // The page can't move under the popup, and the popup fits the screen.
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
  expect(await dialog.evaluate(d => d.firstElementChild!.getBoundingClientRect().bottom <= window.innerHeight)).toBe(
    true,
  );
  await page.getByRole("button", { name: "Apply 2 decisions" }).click();
  const partial = page.getByRole("alertdialog", { name: "Some didn't save" });
  await expect(partial.getByText("Marcus Testwell moved to 2028")).toBeVisible();
  await expect(partial.getByText("Dante Fixture: Try again")).toBeVisible();
  await partial.getByRole("button", { name: "Back to review" }).click();
  fail = false;
  await page.getByRole("button", { name: "Apply 1 decision" }).click();
  const done = page.getByRole("alertdialog", { name: "Saved" });
  await expect(done.getByText("Dante Fixture moved to 2028")).toBeVisible();
  await expect(done.getByText(/Marcus Testwell/)).toHaveCount(0);
  for (const b of await done.getByRole("button").all()) await expect(b).toBeInViewport({ ratio: 1 });
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/saved.png" });
  await done.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(3);
  expect(await page.evaluate(() => localStorage.getItem("rookie-draft.class"))).not.toBe("2028");
  expect(calls.length).toBeGreaterThan(0);
});
