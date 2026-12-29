import { test, expect, type Page } from "@playwright/test";
import { mockApi, signIn } from "./fixtures";

const RETURNING = [
  { id: 911, name: "Reed Samplewood", position: "QB", college: "Army", draft_class: 2027, markedOn: "2026-12-11" },
  { id: 912, name: "Owen Placeholder", position: "WR", college: "Navy", draft_class: 2027, markedOn: "2026-12-12" },
];
const UNDECIDED = (id: number) => ({
  playerId: id,
  decision: "UNDECIDED",
  confidence: "None",
  summary: "No change found.",
  evidence: [],
});
const FOUND = {
  playerId: 911,
  decision: "DECLARED",
  confidence: "Medium",
  summary: 'On3 (2026-12-16): "Army QB Reed Samplewood declares for NFL Draft"',
  evidence: [
    {
      outlet: "On3",
      url: "https://www.on3.com/x",
      headline: "Army QB Reed Samplewood declares for NFL Draft",
      date: "2026-12-16",
      claim: "",
      kind: "news",
      grounded: true,
    },
  ],
};

async function open(page: Page, news: any) {
  const calls = await mockApi(page);
  await signIn(page);
  await page.route("**/api/draft-declarations/decided*", r =>
    r.fulfill({
      json: {
        declared: [],
        returning: RETURNING.map(p => ({
          playerId: p.id,
          name: p.name,
          position: p.position,
          college: p.college,
          toDraftClass: 2028,
          sources: [],
        })),
      },
    }),
  );
  await page.route("**/api/draft-declarations/recheck*", r => {
    const step = new URL(r.request().url()).searchParams.get("step");
    return step === "news"
      ? r.fulfill(news)
      : r.fulfill({
          json:
            step === "sources"
              ? { tracker: { ok: true }, priority: { sources: [] }, results: [] }
              : { players: RETURNING },
        });
  });
  await page.goto("/final-draft-board");
  await page
    .getByRole("button", { name: /GM Tools/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /Draft Declarations/ })
    .or(page.getByRole("menuitem", { name: /Draft Declarations/ }))
    .first()
    .click();
  return calls;
}

test("Re-check returning players: a changed mind is shown with its source and only applied on approval", async ({
  page,
}) => {
  const calls = await open(page, { json: { results: [FOUND, UNDECIDED(912)] } });
  const writes = () => calls.filter(c => c.method !== "GET" && c.path === "/api/draft-declarations/overturn");
  await page.getByRole("button", { name: /View Decided Players/ }).click();
  await page.getByRole("button", { name: /^Returning/ }).click();
  await page.getByRole("button", { name: "Check for changed minds" }).click();
  await expect(page.getByText("1 returning player may be declaring")).toBeVisible();
  await expect(page.getByRole("link", { name: "On3" })).toBeVisible();
  await expect(page.getByText("Owen Placeholder")).toBeHidden();
  expect(writes()).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("found.png") });
  await page.getByRole("button", { name: "Apply 1 decision" }).click();
  await expect(page.getByText("Declared · back in 2027")).toBeVisible();
  expect(writes().map(c => c.body)).toEqual([
    {
      playerId: 911,
      draftClass: 2027,
      to: "DECLARED",
      sources: [
        { outlet: "On3", url: "https://www.on3.com/x", headline: "Army QB Reed Samplewood declares for NFL Draft" },
      ],
    },
  ]);
});

test("Re-check returning players: says so plainly when nobody changed, and never when the check failed", async ({
  page,
}) => {
  await open(page, { json: { results: [UNDECIDED(911), UNDECIDED(912)] } });
  await page.screenshot({ path: test.info().outputPath("home.png") });
  await page.getByRole("button", { name: /Re-check Returning Players/ }).click();
  await expect(page.getByText("No changed minds found")).toBeVisible();
  await expect(page.getByText("2 checked")).toBeVisible();
  await page.route("**/api/draft-declarations/recheck*step=news*", r =>
    r.fulfill({ status: 500, json: { error: "down" } }),
  );
  await page.getByRole("button", { name: "Back to options" }).click();
  await page.getByRole("button", { name: /Re-check Returning Players/ }).click();
  await expect(page.getByText(/could be checked, so this is not a result/)).toBeVisible();
  await expect(page.getByText("No changed minds found")).toBeHidden();
});
