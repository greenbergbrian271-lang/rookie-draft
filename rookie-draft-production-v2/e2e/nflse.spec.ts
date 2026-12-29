import { test, expect } from "@playwright/test";
import { mockApi, signIn } from "./fixtures";

test("Scouting: NFLSE fills blank fields, saves nothing by itself, and my own pick wins", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  const saves: any[] = [];
  page.on("request", r => {
    if (r.method() !== "GET" && r.url().includes("/api/")) saves.push([new URL(r.url()).pathname, r.postDataJSON()]);
  });
  await page.goto("/scouting");
  await page.getByRole("button", { name: "WR Scouting" }).click();
  const projection = page.locator("label.qb-field", { hasText: "Draft projection" }).first(),
    archetype = page.locator("label.qb-field", { hasText: "Archetype" }).first();
  const badge = projection.getByRole("img", { name: "NFLSE" });
  await expect(badge).toBeVisible();
  await expect(projection).toContainText("#7");
  await expect(projection.locator("select")).toHaveValue("Top 10");
  await expect(archetype).toContainText("X WR");
  await expect(archetype).not.toContainText("#7");
  await expect(archetype).toContainText("NFLSE");
  await expect(archetype).not.toContainText("Scout");
  expect(saves).toEqual([]);
  await projection.locator("select").selectOption("Round 2");
  await expect(projection).toContainText("Scout");
  await expect(projection.locator("select")).toHaveValue("Round 2");
  await expect.poll(() => JSON.stringify(saves)).toContain("Round 2");
  // Clearing it goes back to NFLSE.
  await projection.locator("select").selectOption("");
  await expect(badge).toBeVisible();
  // "Other" opens a box to type in.
  await projection.locator("select").selectOption("Other");
  await projection.locator("input").fill("Supplemental");
  await projection.locator("input").press("Tab");
  await expect(projection).toContainText("Scout");
  await expect(projection.locator("input")).toHaveValue("Supplemental");
});

test("Scouting: a locked preview shows the real number of games watched, not zero", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.route("**/api/scouting-sessions*", r => r.fulfill({ status: 401, json: { authRequired: true } }));
  await page.route("**/api/scouting-game-counts*", r => r.fulfill({ json: { 901: 2 } }));
  await page.goto("/scouting");
  await page.getByRole("button", { name: "WR Scouting" }).click();
  await expect(page.getByRole("button", { name: /0 Games Watched/i })).toContainText(/Watched\s*0$/i);
  await expect(page.getByText("2 games watched")).toBeVisible();
});

test("Scouting: a projection once copied from NFLSE shows the live one, and a new pick sticks", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.route("**/api/evaluations?*", r =>
    r.request().method() === "GET"
      ? r.fulfill({ json: [{ player_id: 902, category: "Draft Projection", value: null, commentary: "UDFA" }] })
      : r.fallback(),
  );
  await page.goto("/scouting");
  await page.getByRole("button", { name: "RB Scouting" }).click();
  const projection = page.locator("label.qb-field", { hasText: "Draft projection" }).first();
  await expect(projection.locator("select")).toHaveValue("Round 5");
  await expect(projection).toContainText("#150");
  // Picking the very value that was replaced still counts as mine.
  await projection.locator("select").selectOption("UDFA");
  await expect(projection.locator("select")).toHaveValue("UDFA");
  await expect(projection).toContainText("Scout");
});

test("Player card: Analyst Reports shows ranks, reports and what is awaiting upload", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.route("**/api/analyst-takes*", r =>
    r.fulfill({
      json: {
        player: "Marcus Testwell Jr.",
        position: "WR",
        draftClass: 2027,
        hasNflse: true,
        board: { rank: 7, projection: "Top 10" },
        note: null,
        boardDate: "2026-12-16",
        reportsError: null,
        bigBoard: { overall: 8, position: 3, fantasy: 5 },
        takes: [
          {
            key: "trevor",
            name: "Trevor Sikkema",
            outlet: "NFLSE",
            status: "ready",
            x: "TampaBayTre",
            source: null,
            grade: null,
            ranking: { overall: 7, position: 2, fantasy: 4 },
            report: "Made-up report for testing. He separates quickly and plays bigger than his size.",
            clips: [
              {
                episode: "WR scouting",
                date: "Jul 20, 2026",
                time: "1:22:04",
                url: "https://www.youtube.com/watch?v=test",
              },
            ],
          },
          {
            key: "connor",
            name: "Connor Rogers",
            outlet: "NFLSE",
            status: "ready",
            x: "ConnorJRogers",
            source: null,
            grade: null,
            ranking: null,
            report: null,
            clips: [],
          },
          {
            key: "dane-brugler",
            name: "Dane Brugler",
            outlet: "The Athletic",
            status: "waiting",
            x: "dpbrugler",
            source: null,
            grade: null,
            ranking: null,
            report: null,
            clips: [],
          },
        ],
      },
    }),
  );
  await page.goto("/final-draft-board");
  await page.getByRole("button", { name: "Marcus Testwell" }).first().click();
  const card = page.locator(".player-profile-modal");
  await expect(card.getByText("Projected Top 10 (NFLSE #7)")).toBeVisible();
  await expect(page.locator(".profile-tabs button").last()).toHaveText("Analyst Reports");
  await page.locator(".profile-tabs").getByRole("button", { name: "Analyst Reports" }).click();
  const athletic = card.getByRole("region", { name: "The Athletic" }),
    nflse = card.getByRole("region", { name: "NFL Stock Exchange" });
  await expect(athletic).toContainText("Dane Brugler");
  await expect(athletic).not.toContainText("Trevor");
  await expect(nflse).not.toContainText("Dane Brugler");
  await expect(card.getByText("#7", { exact: true })).toBeVisible();
  await expect(card.getByText("Top 10", { exact: true })).toBeVisible();
  await expect(card.getByText("Not ranked")).toBeVisible();
  await expect(card.getByText(/separates quickly/)).toBeVisible();
  await expect(card.getByText("No written report yet.")).toBeVisible();
  await expect(card.getByText("Awaiting upload", { exact: true })).toBeVisible();
  await expect(athletic.getByRole("link", { name: "@dpbrugler" })).toHaveAttribute("href", "https://x.com/dpbrugler");
  const search = new URL(
    (await nflse.getByRole("link", { name: "His posts on Marcus Testwell" }).first().getAttribute("href"))!,
  );
  expect([search.origin + search.pathname, search.searchParams.get("q")]).toEqual([
    "https://x.com/search",
    'from:TampaBayTre "Marcus Testwell"',
  ]);
  await expect(athletic.getByAltText("The Athletic")).toHaveAttribute("src", "/athletic/icon.png");
  await expect(card.getByRole("link", { name: "Upload the 2027 guide" })).toHaveAttribute(
    "href",
    "/data-center#analyst-reports",
  );
  await expect(card.getByRole("link", { name: /WR scouting at 1:22:04/ })).toHaveAttribute("href", /youtube/);
  if (process.env.SHOT) {
    for (const [n, w, h] of [
      ["d", 1440, 900],
      ["m", 430, 932],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      await page.screenshot({ path: process.env.SHOT + n + ".png" });
    }
  }
});

test("Data Center: rankings from another analyst are checked first and saved only when I say so", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  const posts: { url: string; body: any }[] = [];
  await page.route("**/api/analyst-reports*", r => {
    if (r.request().method() === "GET") return r.fulfill({ json: { uploads: [] } });
    const body = r.request().postDataJSON(),
      save = r.request().url().includes("save=1");
    posts.push({ url: r.request().url(), body });
    return r.fulfill({
      json: {
        analyst: body.analyst,
        draftClass: body.draftClass,
        total: body.rows.length,
        positions: ["WR"],
        reports: 1,
        players: 3,
        matched: 1,
        missing: ["Dante Fixture (RB, Navy)"],
        saved: save,
      },
    });
  });
  await page.goto("/data-center");
  const card = page.locator("#analyst-reports");
  await card.locator("select").first().selectOption("new");
  await card.getByText("CSV", { exact: true }).click();
  await card.getByLabel("Analyst's name").fill("Test Analyst");
  await card.locator("input[type=file]").setInputFiles({
    name: "ranks.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      'Name,Position,School,Rank,Report\nMarcus Testwell,WR2,Army,14,"Quick, and strong."\nEdge Man,EDGE,Army,3,No\n',
    ),
  });
  await expect(card.getByText(/Ready to save: Test Analyst/)).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0].url).not.toContain("save=1");
  expect(posts[0].body.rows).toEqual([
    {
      name: "Marcus Testwell",
      position: "WR",
      college: "Army",
      positionRank: 2,
      overallRank: 14,
      grade: null,
      report: "Quick, and strong.",
      clipSeconds: null,
    },
  ]);
  await card.getByRole("button", { name: "Save to player cards" }).click();
  await expect(card.getByText(/Saved: Test Analyst/)).toBeVisible();
  expect(posts[1].url).toContain("save=1");
});

// Needs a real copy of the guide, which can't live in this repository: BEAST=/path/to/file.pdf npx playwright test nflse
test("Data Center: The Beast PDF is read in the browser", async ({ page }) => {
  test.skip(!process.env.BEAST, "no PDF supplied");
  test.setTimeout(120000);
  await mockApi(page);
  await signIn(page);
  let body: any = null;
  await page.route("**/api/analyst-reports*", r => {
    if (r.request().method() === "GET") return r.fulfill({ json: { uploads: [] } });
    body = r.request().postDataJSON();
    return r.fulfill({
      json: {
        analyst: body.analyst,
        draftClass: body.draftClass,
        positions: ["QB", "RB", "WR", "TE"],
        total: body.rows.length,
        reports: body.rows.filter((x: any) => x.report).length,
        players: 139,
        matched: 139,
        missing: [],
        saved: false,
      },
    });
  });
  await page.goto("/data-center");
  await page.locator("#analyst-reports input[type=file]").setInputFiles(process.env.BEAST!);
  await expect(page.getByText(/Ready to save: Dane Brugler, 2025 class/)).toBeVisible({ timeout: 90000 });
  expect(body.rows.length).toBeGreaterThan(800);
  if (process.env.SHOT) {
    await page.setViewportSize({ width: 430, height: 932 });
    await page.locator("#analyst-reports").scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOT + "beast.png" });
  }
});

test("Scouting: existing archetypes follow NFLSE, and one I pick afterwards is mine", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  const saves: any[] = [];
  await page.route("**/api/nflse?*", r =>
    r.fulfill({
      json: {
        values: {
          901: { rank: 7, projection: "Top 10", archetype: "X WR", replaces: null, replacesArchetype: "Slot WR" },
        },
      },
    }),
  );
  await page.route("**/api/evaluations?*", r =>
    r.request().method() === "GET"
      ? r.fulfill({ json: [{ player_id: 901, category: "Archetype", value: null, commentary: "Slot WR" }] })
      : r.fallback(),
  );
  page.on("request", r => {
    if (r.method() === "POST" && r.url().includes("/api/evaluations")) saves.push(r.postDataJSON());
  });
  await page.goto("/scouting");
  await page.getByRole("button", { name: "WR Scouting" }).click();
  const archetype = page.locator("label.qb-field", { hasText: "Archetype" }).first(),
    trigger = archetype.locator(".qb-multi-trigger");
  await expect(trigger).toContainText("X WR");
  await expect(archetype).toContainText("NFLSE");
  expect(saves).toEqual([]);
  await trigger.click();
  await archetype.locator(".qb-multi-menu button", { hasText: "Slot WR" }).click();
  await archetype.locator(".qb-multi-menu button", { hasText: "X WR" }).click();
  await expect(trigger).toHaveText(/^Slot WR/);
  await expect(archetype).toContainText("Scout");
  expect(saves.at(-1)).toMatchObject({ playerId: 901, category: "Archetype", commentary: "Slot WR" });
});

test("Scouting: TE archetypes use F-TE and Y-TE, including ones saved under the old names", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  await page.route("**/api/players?*", r =>
    r.fulfill({
      json: [
        {
          id: 950,
          name: "Tom Endfield",
          position: "TE",
          college: "Army",
          draft_class: 2027,
          scouting_status: "WATCHED",
          watch_order: 1,
        },
      ],
    }),
  );
  await page.route("**/api/players", r =>
    r.fulfill({
      json: [
        {
          id: 950,
          name: "Tom Endfield",
          position: "TE",
          college: "Army",
          draft_class: 2027,
          scouting_status: "WATCHED",
          watch_order: 1,
        },
      ],
    }),
  );
  await page.route("**/api/evaluations?*", r =>
    r.request().method() === "GET"
      ? r.fulfill({ json: [{ player_id: 950, category: "Archetype", value: null, commentary: "Move TE / Big Slot" }] })
      : r.fallback(),
  );
  await page.goto("/scouting");
  await page.getByRole("button", { name: "TE Scouting" }).click();
  const archetype = page.locator("label.qb-field", { hasText: "Archetype" }).first();
  await expect(archetype.locator(".qb-multi-trigger")).toContainText("F-TE");
  await expect(archetype).toContainText("Scout");
  await archetype.locator(".qb-multi-trigger").click();
  await expect(archetype.locator(".qb-multi-menu button")).toHaveText([/F-TE$/, /Y-TE$/]);
});

test("Data Center: a long video is read in parts, checked by me, and saved with my fix", async ({ page }) => {
  await mockApi(page);
  await signIn(page);
  const reads: any[] = [],
    posts: any[] = [];
  await page.route("**/api/analyst-reports/read", r => {
    const b = r.request().postDataJSON();
    reads.push(b);
    const row = (name: string, n: number | null, report: string | null, clipSeconds: number | null) => ({
      name,
      position: "WR",
      college: "Army",
      overallRank: n,
      positionRank: null,
      grade: null,
      report,
      clipSeconds,
    });
    return r.fulfill({
      json: b.start
        ? { rows: [row("Marcus Testwell", 1, "Best in class.", 1500)], next: null }
        : {
            title: "WR Rankings",
            channel: "Test Show",
            url: "https://www.youtube.com/watch?v=abcdefghijk",
            rows: [
              row("Marcus Testwell", 1, null, null),
              row("Bo Sample", 2, "Quick.", 300),
              row("Cy Exampel", 3, "Tall.", 90),
            ],
            next: 1200,
          },
    });
  });
  await page.route("**/api/analyst-reports?*", r => {
    const b = r.request().postDataJSON();
    posts.push(b);
    return r.fulfill({
      json: {
        analyst: b.analyst,
        draftClass: 2027,
        positions: ["WR"],
        total: 3,
        reports: 3,
        players: 1,
        matched: 1,
        missing: [],
        saved: true,
      },
    });
  });
  await page.route("**/api/analyst-reports", r =>
    r.request().method() === "GET"
      ? r.fulfill({ json: { uploads: [] } })
      : r.fulfill({
          json: {
            analyst: "Test Host",
            draftClass: 2027,
            positions: ["WR"],
            total: 3,
            reports: 3,
            players: 1,
            matched: 1,
            missing: [],
            saved: false,
          },
        }),
  );
  await page.goto("/data-center");
  const card = page.locator("#analyst-reports");
  await card.locator("select").first().selectOption("new");
  await card.getByLabel("Analyst's name").fill("Test Host");
  await card.getByLabel("X account (optional)").fill("@testhost");
  await card.getByText("YouTube video", { exact: true }).click();
  await card.getByLabel("Link to the video").fill("https://youtu.be/abcdefghijk");
  await card.getByRole("button", { name: "Read it" }).click();
  await expect(card.getByText("Check this list before saving.")).toBeVisible();
  expect(reads.map(r => r.start)).toEqual([0, 1200]);
  expect(posts).toEqual([]);
  await card.getByLabel("Name, player 3").fill("Cy Example");
  await card.getByLabel("Position rank, Bo Sample").fill("4");
  if (process.env.SHOT) {
    await page.setViewportSize({ width: 430, height: 932 });
    await card.locator(".notice").scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOT + "review.png" });
    await card.screenshot({ path: process.env.SHOT + "upload.png" });
  }
  await card.getByRole("button", { name: "Save my corrections to player cards" }).click();
  await expect(card.getByText(/Saved: Test Host/)).toBeVisible();
  expect(posts[0]).toMatchObject({
    x: "@testhost",
    source: { title: "WR Rankings", url: "https://www.youtube.com/watch?v=abcdefghijk" },
  });
  expect(posts[0].rows.map((r: any) => [r.name, r.positionRank, r.clipSeconds])).toEqual([
    ["Marcus Testwell", 1, 1500],
    ["Bo Sample", 4, 300],
    ["Cy Example", 3, 90],
  ]);
});
