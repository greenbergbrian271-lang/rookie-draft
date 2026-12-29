// A made-up locked class (2024) for the past-year tests.
import type { Page } from "@playwright/test";
import { BOARD, mockApi, signIn } from "./fixtures";

const make = (id: number, name: string, position: string, college: string, draft_class = 2024) => ({
  id,
  name,
  position,
  college,
  draft_class,
  scouting_status: "WATCHED",
  watch_order: id,
  headshot_url: null,
  jersey_number: null,
});
export const ARCHIVE = [
  make(701, "Owen Archiveson", "QB", "Army"),
  make(702, "Theo Bygone", "QB", "Navy"),
  make(721, "Ellis Oldfield", "RB", "Navy", 2021),
  make(722, "Rory Yesteryear", "WR", "Army", 2021),
];
export const LONG_NOTE = Array.from({ length: 30 }, (_, i) => `Line ${i + 1} of the archived note.`).join("\n");
const snapshot = (p: any, final: number) => ({
  name: p.name,
  college: p.college,
  commentary: `Post Navy: ${LONG_NOTE}`,
  gameLabel: null,
  grades: {
    "Scouting Grade": final,
    "Analytical Grade": 80,
    "Pre-Draft Grade": final,
    "Draft Adjusted Final Grade": final,
  },
  fields: [
    { group: "Scouting", label: "Arm Strength", value: 77 },
    { group: "Scouting", label: "Expected Role", value: "Starter" },
  ],
});

/** Signs in and opens the site on a past class, the way the year picker leaves it. */
export async function openArchive(page: Page, year: number) {
  const calls = await mockApi(page);
  await signIn(page);
  await page.addInitScript(y => {
    localStorage.setItem("rookie-draft.active-default", "2027");
    if (!localStorage.getItem("rookie-draft.class")) localStorage.setItem("rookie-draft.class", String(y));
  }, year);
  await page.route("**/api/players", r =>
    r.request().method() === "GET" ? r.fulfill({ json: ARCHIVE }) : r.fallback(),
  );
  await page.route("**/api/final-board/live*", r =>
    r.fulfill({ json: { ...BOARD, rows: BOARD.rows.slice(0, 2).map((b, i) => ({ ...b, ...ARCHIVE[i] })) } }),
  );
  await page.route("**/api/historical-scouting*", r =>
    r.fulfill({
      json: { rows: ARCHIVE.slice(0, 2).map((p, i) => ({ player: p, snapshot: snapshot(p, 90 - i * 5) })) },
    }),
  );
  return calls;
}
