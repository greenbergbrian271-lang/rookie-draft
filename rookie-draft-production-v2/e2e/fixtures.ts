// Made-up data for browser tests. Player names are fictional; the one game is a public ESPN schedule entry.
import type { Page, Request } from "@playwright/test";

export const PASSWORD = "e2e-test-password";
const CLASS = 2027;

export const PLAYERS = [
  {
    id: 901,
    name: "Marcus Testwell",
    position: "WR",
    college: "Army",
    draft_class: CLASS,
    scouting_status: "WATCHED",
    watch_order: 1,
    headshot_url: null,
    jersey_number: "4",
  },
  {
    id: 902,
    name: "Dante Fixture",
    position: "RB",
    college: "Navy",
    draft_class: CLASS,
    scouting_status: "WATCHED",
    watch_order: 2,
    headshot_url: null,
    jersey_number: "22",
  },
  {
    id: 903,
    name: "Caleb Mockridge",
    position: "QB",
    college: "Army",
    draft_class: CLASS,
    scouting_status: "UNWATCHED",
    watch_order: 3,
    headshot_url: null,
    jersey_number: "8",
  },
];

const boardRow = (p: any, rank: number, grade: number, tier: number, gap: number | null) => ({
  ...p,
  gamesWatched: 2,
  scoutingGrade: grade,
  scoutingGradeOrigin: "FILM",
  productionGrade: grade - 5,
  analyticalGrade: grade - 8,
  preDraftGrade: grade,
  finalGrade: grade,
  authoritativeGrade: grade,
  gradeSource: "Pre-Draft",
  draftResult: null,
  draftTeam: null,
  sourceGrade: grade,
  multiplier: 1,
  handcuffAdjustment: 0,
  handcuffPlayers: [],
  boardGrade: grade,
  overallRank: rank,
  positionRank: 1,
  tier,
  tierGapBefore: gap,
});
export const BOARD = {
  view: { key: "base", label: "Base", tePremium: false, draftClass: CLASS },
  rows: [
    boardRow(PLAYERS[0], 1, 91.2, 1, null),
    boardRow(PLAYERS[1], 2, 86.4, 2, 4.8),
    boardRow(PLAYERS[2], 3, 85.9, 2, null),
  ],
};

export function profileFor(id: number) {
  const p = PLAYERS.find(x => x.id === id) || PLAYERS[0];
  return {
    player: { ...p, positionRank: p.position + "1" },
    grades: {
      values: {},
      scouting: 90,
      production: 85,
      analytical: 80,
      final: 88,
      pre: 88,
      draftResult: null,
      draftTeam: "",
      overallRank: 1,
      boardPositionRank: 1,
    },
    gradeFactors: { film: [], production: [], analytical: [] },
    evaluations: [],
    notesSummary: "Test summary.",
    notesSummaryMeta: { text: "Test summary.", status: "fresh", noteCount: 0 },
    timeline: [],
    teamPlayers: [],
    schedule: [],
    scheduleSeason: 2026,
    teamLogo: "",
    transferHistory: [],
    historicalSnapshot: null,
    stats: { categories: [] },
    bio: {},
  };
}

// One upcoming game (Navy at Army) so the homepage shows a Watch Later button. Kickoff is always tomorrow.
export function collegeSchedule() {
  const kickoff = new Date(Date.now() + 24 * 3600 * 1000);
  kickoff.setUTCHours(20, 0, 0, 0);
  const team = (id: string, location: string, name: string, abbr: string) => ({
    id,
    location,
    name,
    displayName: `${location} ${name}`,
    shortDisplayName: location,
    abbreviation: abbr,
    logo: "",
  });
  const status = {
    clock: 0,
    displayClock: "0:00",
    period: 0,
    type: {
      id: "1",
      name: "STATUS_SCHEDULED",
      state: "pre",
      completed: false,
      description: "Scheduled",
      detail: "Scheduled",
      shortDetail: "Scheduled",
    },
  };
  return {
    source: "cached-ESPN",
    fresh: false,
    rankings: [],
    poll: "",
    changes: [],
    refreshedAt: new Date().toISOString(),
    rosterByTeam: {},
    events: [
      {
        id: "401999001",
        date: kickoff.toISOString(),
        name: "Navy Midshipmen at Army Black Knights",
        shortName: "NAVY @ ARMY",
        status,
        competitions: [
          {
            id: "401999001",
            date: kickoff.toISOString(),
            status,
            broadcasts: [],
            neutralSite: false,
            competitors: [
              { id: "349", homeAway: "home", score: "0", team: team("349", "Army", "Black Knights", "ARMY") },
              { id: "2426", homeAway: "away", score: "0", team: team("2426", "Navy", "Midshipmen", "NAVY") },
            ],
          },
        ],
      },
    ],
  };
}

const RESPONSES: Record<string, (url: URL, req: Request) => any> = {
  "/api/nflse": () => ({
    values: {
      901: { rank: 7, projection: "Top 10", archetype: "X WR", replaces: null },
      902: { rank: 150, projection: "Round 5", archetype: null, replaces: "UDFA" },
    },
  }),
  "/api/draft-class": () => ({
    activeDraftClass: CLASS,
    lockedDraftClasses: [2020, 2021, 2022, 2023, 2024, 2025, 2026],
    analysisSeason: 2025,
  }),
  "/api/players": () => PLAYERS,
  "/api/final-board/live": () => BOARD,
  "/api/player-profile": url => profileFor(Number(url.searchParams.get("id"))),
  "/api/college-football": () => collegeSchedule(),
  "/api/watch-list": () => [],
  "/api/game-notes": () => [],
  "/api/dynasty-rosters": () => ({ rosters: [] }),
  "/api/nfl-players": () => [],
  "/api/nfl-football": () => ({ events: [] }),
  "/api/nfl-fantasy-points": () => ({ points: {} }),
  "/api/integrations": () => ({}),
};

/** Answers every /api request with made-up data except sign-in, which goes to the real server. Returns a log of requests. */
export async function mockApi(page: Page) {
  const calls: { method: string; path: string; body: any }[] = [];
  await page.route("**/api/**", async route => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.pathname.startsWith("/api/auth/")) return route.continue();
    let body: any = null;
    try {
      body = req.postDataJSON();
    } catch {}
    calls.push({ method: req.method(), path: url.pathname, body });
    if (req.method() !== "GET") return route.fulfill({ json: { ok: true } });
    const handler = RESPONSES[url.pathname];
    return route.fulfill({ json: handler ? handler(url, req) : {} });
  });
  return calls;
}

/** Signs in through the real login endpoint (cookie lands in the browser context). */
export async function signIn(page: Page) {
  const r = await page.request.post("/api/auth/login", { data: { password: PASSWORD } });
  if (!r.ok()) throw new Error("Test sign-in failed: " + r.status());
}
