import assert from "node:assert/strict";
import { assignLineup, buildWaiverPlan, suggestBid, simulateChop, teamSd } from "../lib/in-season-waivers.ts";
import { buildWeatherAlerts, weatherFlag, hasKickedOff, byeWeeks } from "../lib/in-season-schedule.ts";
import { optimizeLineup, buildLineupAlerts } from "../lib/in-season-optimizer.ts";
import { buildManagerCards } from "../lib/in-season-managers.ts";
import {
  buildAlerts,
  buildLineup,
  buildRootingGuide,
  buildStandings,
  byeSlots,
  findMine,
  sortLeagues,
  playoffFormat,
  regularSeasonRecords,
  bracketGames,
  opponentMatchup,
  noGameText,
  inPlayoffs,
  NISKAYUNA_LEAGUE_ID,
  weekKey,
  effectiveWindow,
  guillotineStatus,
  guillotineBoard,
  irEligible,
  livePlayerProjection,
  matchupProjected,
  projectedOutcome,
} from "../lib/in-season.ts";

const player = (id, position, over = {}) => ({
  id,
  name: "P" + id,
  position,
  team: "BUF",
  status: "Active",
  injuryStatus: "",
  ...over,
});
const team = (rosterId, wins, losses, pf, over = {}) => ({
  rosterId,
  owner: "owner" + rosterId,
  players: ["1"],
  starters: [],
  points: pf,
  pointsAgainst: pf - 10,
  maxPoints: pf + 100,
  wins,
  losses,
  ties: 0,
  waiverBudget: null,
  ...over,
});

// league ordering: Dynasty, Redraft, Guillotine; eliminated last within a type
const order = sortLeagues([
  { type: "Guillotine", eliminated: false, name: "G" },
  { type: "Redraft", eliminated: false, name: "R" },
  { type: "Dynasty", eliminated: true, name: "D2" },
  { type: "Dynasty", eliminated: false, name: "D1" },
  { type: "Guillotine", eliminated: true, name: "G2" },
]).map(l => l.name);
assert.deepEqual(order, ["D1", "D2", "R", "G", "G2"]);

// bye slots follow bracket size
assert.deepEqual([4, 5, 6, 7, 8, 12].map(byeSlots), [0, 3, 2, 1, 0, 4]);

// standings expose PF / PA / Max PF and sort by record then PF
const league = {
  id: "L",
  type: "Dynasty",
  eliminated: false,
  ok: true,
  name: "League",
  status: "in_season",
  week: 7,
  playoffTeams: 2,
  rosterPositions: ["QB", "RB", "FLEX", "BN", "BN"],
  fetchedAt: "",
  teams: [team("1", 5, 2, 700, { isMine: true }), team("2", 6, 1, 650), team("3", 2, 5, 500), team("4", 2, 5, 520)],
  windows: {
    1: { classification: "Contender", windowScore: 80, powerRank: 1 },
    2: { classification: "Stuck in the Middle", windowScore: 50, powerRank: 2 },
  },
  matchups: [
    { rosterId: "1", matchupId: 1, points: 0 },
    { rosterId: "3", matchupId: 1, points: 0 },
    { rosterId: "2", matchupId: 2, points: 0 },
    { rosterId: "4", matchupId: 2, points: 0 },
  ],
};
const rows = buildStandings(league);
assert.deepEqual(
  rows.map(r => r.team.rosterId),
  ["2", "1", "4", "3"],
);
assert.equal(rows[1].pf, 700);
assert.equal(rows[1].pa, 690);
assert.equal(rows[1].max, 800);
assert.equal(rows[0].window.classification, "Stuck in the Middle");

// rooting guide: contender roots for the weaker team, rebuilder for the stronger, no window falls back to the playoff race
const guide = buildRootingGuide(league);
assert.equal(guide.mode, "contender");
assert.equal(guide.items[0].mine, true);
const other = guide.items.find(i => !i.mine);
assert.equal(other.rootFor, "owner4");
assert.equal(other.rootAgainst, "owner2");
const rebuild = buildRootingGuide({
  ...league,
  windows: { 1: { classification: "Rebuilder", windowScore: 20, powerRank: 4 } },
});
assert.equal(rebuild.mode, "rebuilder");
assert.equal(rebuild.items.find(i => !i.mine).rootFor, "owner2");
const noWindow = buildRootingGuide({ ...league, windows: undefined, windowError: "boom" });
assert.equal(noWindow.mode, "playoff-race");
assert.match(noWindow.note, /unavailable/);
assert.equal(
  buildRootingGuide({
    ...league,
    type: "Redraft",
    windows: { 1: { classification: "Rebuilder", windowScore: 1, powerRank: 4 } },
  }).mode,
  "playoff-race",
);

// lineup slots line up with roster_positions and the bench excludes starters, IR and taxi
const mine = team("1", 5, 2, 700, {
  isMine: true,
  players: ["1", "2", "3", "4", "5", "6"],
  starters: ["1", "2", "0"],
  reserve: ["5"],
  taxi: ["6"],
  playerDetails: [
    player("1", "QB"),
    player("2", "RB", { injuryStatus: "Out" }),
    player("3", "WR"),
    player("4", "RB"),
    player("5", "TE", { injuryStatus: "IR" }),
    player("6", "WR"),
  ],
});
const lineup = buildLineup({ ...league, teams: [mine] }, mine, undefined);
assert.deepEqual(
  lineup.starters.map(s => [s.label, s.id]),
  [
    ["QB", "1"],
    ["RB", "2"],
    ["FLEX", null],
  ],
);
assert.deepEqual(
  lineup.bench.map(p => p.id),
  ["4", "3"],
);
assert.deepEqual(
  lineup.reserve.map(p => p.id),
  ["5"],
);
assert.deepEqual(
  lineup.taxi.map(p => p.id),
  ["6"],
);

// alerts across leagues: one alert per player, Auto-Sub only where the league allows it, best players first, IR respects open slots
const aMine = team("1", 5, 2, 700, {
  isMine: true,
  players: ["1", "2", "3", "4", "5", "6", "7"],
  starters: ["1", "2", "0"],
  reserve: ["5"],
  playerDetails: [
    player("1", "QB"),
    player("2", "RB", { injuryStatus: "Questionable", name: "Star RB" }),
    player("3", "WR"),
    player("4", "RB", { name: "Bench RB" }),
    player("5", "TE", { injuryStatus: "IR" }),
    player("6", "WR", { injuryStatus: "IR", name: "Hurt WR" }),
    player("7", "WR", { injuryStatus: "Out", name: "Out WR" }),
  ],
});
const base = {
  ...league,
  rosterPositions: ["QB", "RB", "FLEX", "BN", "BN"],
  teams: [aMine],
  projections: {
    4: { pts: 11, opp: "CHI", date: "2026-11-01" },
    3: { pts: 14, opp: "CHI", date: "2026-11-01" },
    2: { pts: 18, opp: "CHI", date: "2026-11-01" },
  },
  playerSeason: { 2: { pts: 150, gp: 7 } },
};
const withSubs = {
  ...base,
  id: "A",
  name: "With subs",
  settings: { max_subs: 3, reserve_slots: 2, reserve_allow_out: 1 },
};
const noSubs = { ...base, id: "B", name: "No subs", settings: { max_subs: 0, reserve_slots: 2, reserve_allow_out: 1 } };
const alerts = buildAlerts([
  withSubs,
  noSubs,
  { ...base, id: "E", eliminated: true, settings: {} },
  { ...base, id: "O", status: "pre_draft", settings: {} },
]);
assert.equal(alerts.filter(a => a.playerId === "2").length, 1, "one alert per player across leagues");
const star = alerts.find(a => a.playerId === "2");
assert.deepEqual(star.leagues.map(l => l.id).sort(), ["A", "B"]);
assert.equal(star.alternatives.find(x => x.leagueId === "A").action, "auto-sub");
assert.equal(star.alternatives.find(x => x.leagueId === "B").action, "swap");
assert.equal(star.alternatives[0].options[0].name, "Bench RB");
assert.ok(alerts.some(a => a.kind === "empty" && /Empty FLEX/.test(a.title)));
assert.equal(alerts[0].quality >= alerts[alerts.length - 1].quality, true, "sorted by quality, best first");
// IR: IR is full (2 slots, 1 used -> 1 open); a full IR gives no suggestion
const irAlerts = buildAlerts([{ ...base, settings: { reserve_slots: 1, reserve_allow_out: 1 } }]).filter(
  a => a.kind === "ir",
);
assert.equal(irAlerts.length, 0, "no IR move when IR is full");
assert.ok(buildAlerts([withSubs]).some(a => a.kind === "ir" && a.playerId === "6"));
assert.equal(irEligible({ settings: { reserve_allow_out: 0 } }, { injuryStatus: "Out" }), false);

// Tuesday weekly reset (Eastern)
assert.equal(weekKey(new Date("2026-10-29T15:00:00Z")), "2026-10-27");
assert.equal(weekKey(new Date("2026-11-03T12:00:00Z")), "2026-11-03");
assert.equal(weekKey(new Date("2026-11-03T03:00:00Z")), "2026-10-27");

// declared intent overrides the computed window and clears the "middle" nag
const middle = {
  ...league,
  week: 8,
  playoffWeekStart: 15,
  windows: { 1: { classification: "Stuck in the Middle", windowScore: 40, powerRank: 5 } },
};
assert.ok(buildAlerts([middle]).some(a => a.kind === "intent"));
assert.ok(!buildAlerts([middle], { L: "Rebuild" }).some(a => a.kind === "intent"));
assert.ok(!buildAlerts([{ ...middle, week: 7 }]).some(a => a.kind === "intent"));
assert.ok(!buildAlerts([{ ...middle, week: 15 }]).some(a => a.kind === "intent"));
assert.equal(effectiveWindow(middle, middle.teams[0], { L: "Contend" }).classification, "Contender");
assert.equal(buildRootingGuide(middle, { L: "Rebuild" }).mode, "rebuilder");

// avg per week from weekly scores; guillotine rank
const withWeeks = { ...league, weeklyScores: { 1: [100, 100, 100, 100, 100, 100, 100], 2: [50, 50] } };
assert.equal(buildStandings(withWeeks).find(r => r.team.rosterId === "1").avg, 100);
const g = {
  ...league,
  type: "Guillotine",
  teams: [team("1", 0, 0, 0, { isMine: true }), team("2", 0, 0, 0), team("3", 0, 0, 0)],
  matchups: [
    { rosterId: "1", matchupId: 1, points: 0, projected: 100 },
    { rosterId: "2", matchupId: 2, points: 0, projected: 90 },
    { rosterId: "3", matchupId: 3, points: 0, projected: 110 },
  ],
};
const gs = guillotineStatus(g, "1");
assert.equal(gs.rank, 2);
assert.equal(gs.of, 3);
assert.equal(gs.zone, "danger");
assert.equal(Math.round(gs.marginToLow), 10);
assert.equal(findMine({ ...league, teams: [mine] }).rosterId, "1");

// manager cards: shared leagues, trade tendencies, exposure
const mk = (id, name) => ({
  ...league,
  id,
  name,
  type: "Dynasty",
  settings: { waiver_budget: 100 },
  teams: [
    { ...team("1", 5, 2, 700, { isMine: true, ownerId: "me", owner: "me" }) },
    {
      ...team("2", 4, 3, 650, {
        ownerId: "x",
        owner: "Xavier",
        teamName: "X Team",
        players: ["9", "8"],
        playerDetails: [player("9", "WR", { age: 24 }), player("8", "RB", { age: 27 })],
      }),
    },
  ],
  matchups: [
    { rosterId: "1", matchupId: 1, points: 0 },
    { rosterId: "2", matchupId: 1, points: 0 },
  ],
});
const L1 = mk("L1", "League One"),
  L2 = mk("L2", "League Two");
L1.teams[0].players = ["8"];
L1.teams[0].playerDetails = [player("8", "RB")];
const trade = n => ({
  season: "2026",
  week: n,
  created: n,
  owners: ["x", "y"],
  got: { x: ["a"] },
  gave: { x: ["b"] },
  picksIn: {},
  picksOut: { x: [{ season: "2027", round: 1 }] },
});
const tx = [
  {
    leagueId: "L1",
    seasons: ["2026", "2025"],
    trades: [trade(1), trade(2), trade(3)],
    moves: { x: { claims: 6, freeAgents: 1, faabSpent: 70 } },
    players: { a: { name: "Vet", position: "RB", age: 30 }, b: { name: "Kid", position: "WR", age: 22 } },
  },
  { leagueId: "L2", seasons: ["2026"], trades: [], moves: {}, players: {} },
];
const cards = buildManagerCards([L1, L2], tx);
assert.equal(cards.length, 1);
assert.equal(cards[0].name, "Xavier");
assert.equal(cards[0].leagues.length, 2);
assert.equal(cards[0].tradeCount, 3);
assert.equal(cards[0].picksOut, 3);
const labels = cards[0].tags.map(t => t.label);
assert.ok(labels.includes("Active trader"));
assert.ok(labels.includes("Sells picks"));
assert.ok(labels.includes("Buys veterans"));
assert.ok(cards[0].facingMeThisWeek === undefined && cards[0].leagues[0].facingMeThisWeek === true);
assert.equal(cards[0].exposure.length, 2);
assert.deepEqual(
  cards[0].sharedPlayers.map(p => p.id),
  ["8"],
);

// live projection: finished games count actual points, today's games the higher of actual/projection, future games the projection
const proj = {
  projections: {
    a: { pts: 10, opp: "X", date: "2026-10-29" },
    b: { pts: 10, opp: "X", date: "2026-10-30" },
    c: { pts: 10, opp: "X", date: "2026-11-01" },
  },
};
const noon = new Date("2026-10-30T16:00:00Z");
assert.equal(livePlayerProjection(proj, "a", 3, noon), 3);
assert.equal(livePlayerProjection(proj, "b", 3, noon), 10);
assert.equal(livePlayerProjection(proj, "b", 14, noon), 14);
assert.equal(livePlayerProjection(proj, "c", 0, noon), 10);
assert.equal(livePlayerProjection(proj, "zz", 4, noon), 4);
assert.equal(matchupProjected(proj, { starters: ["a", "c"], startersPoints: { a: 25, c: 0 } }, noon), 35);

// guillotine zones (Sleeper style): lowest projection = chop, next 3 = danger, everyone above = safe; ranked by projection not points
const mkG = (projs, pts = {}) => ({
  ...league,
  type: "Guillotine",
  teams: projs.map((_, i) => team(String(i + 1), 0, 0, 0, { isMine: i === 0 })),
  matchups: projs.map((p, i) => ({ rosterId: String(i + 1), matchupId: i + 1, points: pts[i] || 0, projected: p })),
});
const board = guillotineBoard(mkG([130, 100, 140, 90, 120, 110, 150, 80], { 3: 99 }));
assert.deepEqual(
  board.map(r => r.rosterId),
  ["7", "3", "1", "5", "6", "2", "4", "8"],
);
assert.deepEqual(
  board.map(r => r.zone),
  ["safe", "safe", "safe", "safe", "danger", "danger", "danger", "chop"],
);
assert.equal(guillotineStatus(mkG([130, 100, 140, 90, 120, 110, 150, 80]), "1").rank, 3);

// projected outcome verdicts
const vs = (a, b) => ({
  ...league,
  matchups: [
    { rosterId: "1", matchupId: 1, points: 0, projected: a },
    { rosterId: "3", matchupId: 1, points: 0, projected: b },
  ],
});
assert.equal(projectedOutcome(vs(120, 110), "1").verdict, "win");
assert.equal(projectedOutcome(vs(100, 110), "1").verdict, "lose");
assert.equal(projectedOutcome(vs(110.5, 110), "1").verdict, "toss-up");
assert.equal(projectedOutcome({ ...league, matchups: [] }, "1").verdict, "none");

// ---- Niskayuna playoff format: 8 of 10 make it; 1-4 double elimination, 5-8 single elimination ----
const recs = [
  [6, 1, 1019],
  [5, 2, 980],
  [4, 3, 1071],
  [4, 3, 913],
  [4, 3, 882],
  [3, 4, 891],
  [3, 4, 850],
  [3, 4, 834],
  [2, 5, 790],
  [1, 6, 685],
];
const nisk = {
  ...league,
  id: NISKAYUNA_LEAGUE_ID,
  type: "Redraft",
  playoffTeams: 4,
  settings: { playoff_teams: 4 },
  windows: undefined,
  teams: recs.map(([w, l, pf], i) => team(String(i + 1), w, l, pf, { ownerId: "o" + (i + 1), isMine: i === 7 })),
  matchups: recs.map((_, i) => ({ rosterId: String(i + 1), matchupId: Math.floor(i / 2) + 1, points: 0 })),
};
const nf = playoffFormat(nisk);
assert.deepEqual(
  [nf.teams, nf.topTier, nf.kind, nf.custom],
  [8, 4, "niskayuna", true],
  "Sleeper says 4 teams, the league's own rules say 8",
);
assert.equal(playoffFormat({ ...nisk, id: "other" }).teams, 4);
assert.deepEqual(nf.weeks, { round1: 15, round2: 16, final: 17 });
assert.equal(nf.regularSeasonEnd, 14);
const stand = buildStandings(nisk);
// commissioner's seeds on the real final 2026 standings
{
  // in seed order: Bear Down? is seed 1 although CSanbots (seed 2) has more points
  const ids = ["4", "1", "6", "9", "8", "2", "3", "5", "7", "10"];
  const real = [
    [10, 4, 1871.22],
    [10, 4, 1923.04],
    [9, 5, 1870.1],
    [8, 6, 1867.46],
    [8, 6, 1656.36],
    [7, 7, 1770.8],
    [7, 7, 1757.12],
    [5, 9, 1796.78],
    [4, 10, 1539.88],
    [2, 12, 1515.24],
  ];
  const wk = {
    15: [100, 100, 101.5, 101.5, 90, 110, 80, 95, 70, 60],
    16: [119, 120, 119.5, 90, 0, 125, 0, 92, 50, 75],
    17: [117, 0, 119, 121, 0, 118, 0, 0, 40, 30],
  };
  const mk = last => ({
    ...nisk,
    week: last + 1,
    lastScoredLeg: last,
    teams: real.map(([w, l, pf], i) => team(ids[i], w, l, pf, { ownerId: "o" + ids[i], isMine: i === 0 })),
    matchups: [],
    weeklyScores: Object.fromEntries(
      real.map((_, i) => [ids[i], [...Array(14).fill(100), wk[15][i], wk[16][i], wk[17][i]].slice(0, last)]),
    ),
  });
  assert.deepEqual(
    buildStandings(mk(14)).map(x => x.team.rosterId),
    ids,
  );
  assert.equal(buildStandings(mk(13))[0].team.rosterId, "1", "before the season ends, points for breaks the tie");
  assert.equal(buildStandings(mk(17))[0].weeks, 14, "playoff weeks stay out of the regular-season average");
  const weeks = [1, 2].map(week => ({
    week,
    matchups: [
      { roster_id: 1, matchup_id: 1, points: 100 },
      { roster_id: 2, matchup_id: 1, points: week === 1 ? 90 : 110 },
    ],
  }));
  assert.deepEqual(regularSeasonRecords(weeks, 2, 2).get("1"), { wins: 1, losses: 1, ties: 0, pf: 200, pa: 200 });
  assert.equal(regularSeasonRecords(weeks, 3, 2), null, "a missing week is not guessed");
}
// rooting guide uses the 8-team / top-4 format: a bubble team (seed 8) pays attention to seeds 3-4 above and 9-10 below
const nGuide = buildRootingGuide(nisk);
assert.match(nGuide.detail, /8 teams make the playoffs/);
assert.match(nGuide.detail, /double-elimination/);
// ---- playoff weeks: opponents come from Sleeper's bracket, byes have none, and the rooting guide stops ----
{
  // One League, Week 15 2026, as Sleeper returned it
  const win = [
      { m: 1, r: 1, t1: 7, t2: 6 },
      { m: 2, r: 1, t1: 5, t2: 1 },
      { m: 3, r: 2, t1: 10, t2: null },
      { m: 4, r: 2, t1: 4, t2: null },
      { p: 5, m: 5, r: 2, t1: null, t2: null },
    ],
    lose = [
      { m: 1, r: 1, t1: 9, t2: 3 },
      { m: 2, r: 1, t1: 2, t2: 8 },
    ];
  const g = bracketGames(win, lose, 1);
  assert.equal(g.get("7"), g.get("6"));
  assert.equal(g.get("9"), g.get("3"));
  assert.notEqual(g.get("7"), g.get("9"), "game 1 of each bracket stays separate");
  assert.equal(g.has("4"), false, "seed 2 has a bye");
  assert.equal(g.has("10"), false);
  assert.equal(bracketGames(win, lose, 2), null, "not filled in yet");
  assert.equal(bracketGames(null, null, 1), null);
  const po = {
    ...league,
    id: "P",
    type: "Dynasty",
    week: 15,
    playoffTeams: 6,
    playoffWeekStart: 15,
    settings: {},
    windows: undefined,
    teams: [14, 11, 9, 8, 8, 6, 6, 5, 3, 0].map((w, i) =>
      team(String(i + 1), w, 14 - w, 1000 - i, { isMine: i === 1 }),
    ),
    matchups: Array.from({ length: 10 }, (_, i) => ({
      rosterId: String(i + 1),
      matchupId: i < 2 ? null : Math.floor(i / 2),
      points: 0,
      projected: 100,
    })),
  };
  assert.equal(opponentMatchup(po, "2"), undefined, "two bye teams are not each other's opponent");
  assert.equal(projectedOutcome(po, "2").verdict, "none");
  assert.equal(opponentMatchup(po, "3").rosterId, "4");
  assert.equal(noGameText(po, "2"), "First-round bye");
  assert.equal(noGameText(po, "9"), "Season over: no game this week");
  assert.equal(noGameText({ ...po, week: 16 }, "4"), "No playoff game this week");
  assert.equal(inPlayoffs(po), true);
  assert.equal(inPlayoffs({ ...po, week: 14 }), false);
  const rg = buildRootingGuide(po);
  assert.equal(rg.items.length, 0);
  assert.match(rg.headline, /seeds are locked/);
  assert.ok(buildRootingGuide({ ...po, week: 14 }).items.length > 0);
}
// ---- lineup optimizer ----
const NOW = new Date("2026-10-30T16:00:00Z");
const mkP = (id, pos, extra = {}) => ({
  id,
  name: "P" + id,
  position: pos,
  team: "BUF",
  status: "Active",
  injuryStatus: "",
  ...extra,
});
const ROSTER = [
  mkP("q1", "QB"),
  mkP("q2", "QB"),
  mkP("r1", "RB"),
  mkP("r2", "RB"),
  mkP("r3", "RB"),
  mkP("w1", "WR"),
  mkP("w2", "WR"),
  mkP("t1", "TE"),
];
const VAL = { q1: 20, q2: 18, r1: 15, r2: 14, r3: 12, w1: 13, w2: 11, t1: 9 };
const optProj = Object.fromEntries(
  Object.entries(VAL).map(([id, pts]) => [id, { pts, opp: "CHI", date: "2026-11-01" }]),
);
const optLeague = (starters, over = {}, projOver = {}) => ({
  ...league,
  id: "O",
  rosterPositions: ["QB", "RB", "WR", "FLEX", "SUPER_FLEX", "BN", "BN"],
  projections: { ...optProj, ...projOver },
  teams: [
    team("1", 5, 2, 700, {
      isMine: true,
      players: ROSTER.map(p => p.id),
      starters,
      playerDetails: over.details || ROSTER,
      reserve: [],
      taxi: [],
    }),
  ],
  matchups: [{ rosterId: "1", matchupId: 1, points: 0, starters, startersPoints: over.pts || {} }],
});
const t1 = optLeague(["q1", "r1", "w1", "t1", "r3"]);
const res = optimizeLineup(t1, t1.teams[0], t1.matchups[0], NOW);
assert.equal(res.currentTotal, 69);
assert.equal(res.suggestedTotal, 80);
assert.equal(res.delta, 11);
assert.deepEqual(res.suggested.starters.map(r => r.id).sort(), ["q1", "q2", "r1", "r2", "w1"].sort());
assert.equal(res.changes.length, 2);
assert.ok(res.changes.every(c => c.delta > 0));
assert.equal(res.swaps.length, 2);
assert.equal(
  Math.round(res.swaps.reduce((a, x) => a + x.delta, 0) * 100) / 100,
  res.delta,
  "swap deltas add up to the total gain",
);
assert.equal(res.suggested.starters[0].id, "q1", "players keep their current slots where possible");
// already optimal
const best = optLeague(["q1", "r1", "w1", "r2", "q2"]);
assert.equal(optimizeLineup(best, best.teams[0], best.matchups[0], NOW).optimal, true);
// every suggested player is eligible for the slot he is in
const SLOT_OK = { QB: ["QB"], RB: ["RB"], WR: ["WR"], FLEX: ["RB", "WR", "TE"], SUPER_FLEX: ["QB", "RB", "WR", "TE"] };
res.suggested.starters.forEach(r =>
  assert.ok(SLOT_OK[r.slot].includes(r.player.position), r.slot + " " + r.player.position),
);
// an Out starter is excluded and counts for nothing
const hurtRoster = ROSTER.map(p => (p.id === "r1" ? { ...p, injuryStatus: "Out" } : p));
const hurt = optLeague(["q1", "r1", "w1", "r2", "q2"], { details: hurtRoster });
const hr = optimizeLineup(hurt, hurt.teams[0], hurt.matchups[0], NOW);
assert.ok(!hr.suggested.starters.some(r => r.id === "r1"));
assert.equal(hr.swaps[0].outFlagged, true);
assert.ok(hr.delta > 0);
// a player whose game is already over stays put, and a played bench player cannot be started
const lockedLeague = optLeague(
  ["q1", "r1", "w1", "t1", "r3"],
  { pts: { q1: 21, r1: 10, w1: 8, t1: 2, r3: 0 } },
  { r1: { pts: 15, opp: "X", date: "2026-10-29" }, r2: { pts: 14, opp: "X", date: "2026-10-29" } },
);
const lk = optimizeLineup(lockedLeague, lockedLeague.teams[0], lockedLeague.matchups[0], NOW);
assert.equal(lk.suggested.starters[1].id, "r1", "played starter is locked in his slot");
assert.ok(!lk.suggested.starters.some(r => r.id === "r2"), "played bench player cannot be started");
assert.equal(lk.lockedCount, 1);
// alert only when a non-injury change clears the threshold; hurt-starter swaps are left to the player alert
assert.equal(buildLineupAlerts([t1], 1, NOW).length, 1);
assert.equal(buildLineupAlerts([best], 1, NOW).length, 0);
assert.equal(buildLineupAlerts([hurt], 1, NOW).length, 0);

// ---- waivers: lineup assignment, recommendations, FAAB bids ----
assert.equal(
  assignLineup(
    ["QB", "RB", "FLEX"],
    [
      { id: "a", position: "QB", value: 20 },
      { id: "b", position: "RB", value: 10 },
      { id: "c", position: "RB", value: 12 },
      { id: "d", position: "WR", value: 9 },
      { id: "e", position: "RB", value: 5 },
    ],
  ).total,
  42,
);
const WSLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN", "BN", "BN"];
const wRoster = [
  mkP("q", "QB"),
  mkP("r1", "RB"),
  mkP("r2", "RB"),
  mkP("w1", "WR"),
  mkP("w2", "WR"),
  mkP("t", "TE"),
  mkP("x1", "RB"),
  mkP("x2", "WR"),
  mkP("hurt", "WR", { injuryStatus: "Out" }),
  mkP("kid", "WR"),
];
const wProj = {
  q: [20, 20, 20],
  r1: [15, 15, 15],
  r2: [12, 12, 12],
  w1: [13, 13, 13],
  w2: [11, 11, 11],
  t: [8, 8, 8],
  x1: [7, 7, 7],
  x2: [4, 4, 4],
  hurt: [0, 0, 0],
  kid: [1, 1, 1],
};
const wTeam = (extra = {}) => ({
  ...team("1", 5, 2, 700, {
    isMine: true,
    players: wRoster.map(p => p.id),
    playerDetails: wRoster,
    reserve: [],
    taxi: [],
  }),
  ...extra,
});
const wLeague = { ...league, rosterPositions: WSLOTS };
const outlook = (over = {}) => ({
  leagueId: "L",
  weeks: [9, 10, 11],
  rules: {
    budget: 200,
    used: 50,
    remaining: 150,
    clearDays: 2,
    daily: false,
    bidMin: 1,
    tradeDeadlineWeek: 11,
    rosterCapacity: 10,
  },
  processing: null,
  myProjections: wProj,
  candidates: [
    {
      id: "cw",
      name: "Pickup WR",
      position: "WR",
      team: "BUF",
      age: 24,
      injury: "",
      proj: [16, 16, 16],
      trend: 250000,
    },
    { id: "cs", name: "Scrub RB", position: "RB", team: "CHI", age: 30, injury: "", proj: [3, 3, 3], trend: 0 },
  ],
  bids: { n: 30, median: 10, p25: 3, p75: 25, p90: 50, max: 90, byPosition: {}, recent: [] },
  ...over,
});
const planFull = buildWaiverPlan(wLeague, wTeam(), outlook());
assert.equal(planFull.openSpots, 0);
assert.equal(planFull.recommendations.length, 1, "only the pickup who improves the lineup is suggested");
const r0 = planFull.recommendations[0];
assert.equal(r0.add.id, "cw");
assert.equal(r0.drop.id, "kid", "drops the least useful healthy player, never the injured one");
assert.ok(Math.abs(r0.total - 27) < 0.01, "16 projected replaces the 7-point FLEX for three weeks: +9 x 3 = 27");
assert.equal(r0.startsAt, "WR");
assert.ok(
  r0.bid.low >= 25 && r0.bid.high <= 50 && r0.bid.affordable,
  "strong, popular add prices at the 75th-90th percentile",
);
// open roster spot: nothing needs to be dropped
const planOpen = buildWaiverPlan(wLeague, wTeam(), outlook({ rules: { ...outlook().rules, rosterCapacity: 12 } }));
assert.equal(planOpen.recommendations[0].drop, null);
assert.equal(planOpen.openSpots, 2);
// dynasty: a valued asset on the bench is protected even if he scores nothing
const dyn = buildWaiverPlan(wLeague, wTeam(), outlook({ ktc: { kid: 4000 } }));
assert.notEqual(dyn.recommendations[0].drop.id, "kid");
// nothing worth adding
assert.ok(
  buildWaiverPlan(
    wLeague,
    wTeam(),
    outlook({
      candidates: [
        { id: "cs", name: "Scrub RB", position: "RB", team: "CHI", age: 30, injury: "", proj: [3, 3, 3], trend: 0 },
      ],
    }),
  ).empty,
);
// no FAAB left
assert.equal(
  suggestBid(
    8,
    0,
    "WR",
    0,
    { n: 30, median: 10, p25: 3, p75: 25, p90: 50, max: 90, byPosition: {}, recent: [] },
    { ...outlook().rules, remaining: 0 },
  ).affordable,
  false,
);
// little bid history falls back to a share of remaining budget
const noHist = suggestBid(8, 0, "WR", 0, null, outlook().rules);
assert.match(noHist.basis, /too little bid history/);
assert.ok(noHist.high <= outlook().rules.remaining);
// a priced-out claim is flagged
assert.equal(
  suggestBid(
    8,
    0,
    "WR",
    0,
    { n: 30, median: 100, p25: 80, p75: 120, p90: 150, max: 200, byPosition: {}, recent: [] },
    { ...outlook().rules, remaining: 20 },
  ).affordable,
  false,
);

// ---- guillotine chop odds ----
const odds = simulateChop(
  [
    { id: "a", mean: 130, sd: 15 },
    { id: "b", mean: 120, sd: 15 },
    { id: "c", mean: 110, sd: 15 },
    { id: "d", mean: 100, sd: 15 },
    { id: "e", mean: 90, sd: 15 },
  ],
  4000,
  3,
);
assert.equal(
  Math.round(odds.reduce((a, o) => a + o.lowest, 0) * 1000) / 1000,
  1,
  "exactly one team is lowest per simulation",
);
assert.ok(odds[4].lowest > odds[0].lowest, "the lowest projection is the most likely to be chopped");
assert.deepEqual(
  simulateChop(
    [
      { id: "a", mean: 130, sd: 15 },
      { id: "b", mean: 100, sd: 15 },
    ],
    500,
    9,
  ),
  simulateChop(
    [
      { id: "a", mean: 130, sd: 15 },
      { id: "b", mean: 100, sd: 15 },
    ],
    500,
    9,
  ),
  "same seed, same answer",
);
assert.equal(teamSd([100, 100], 18), 18);
assert.ok(teamSd([90, 110, 100, 120, 80]) > 10);

// ---- schedule: kickoff locks, byes, weather alerts ----
const mkGame = (over = {}) => ({
  week: 8,
  kickoff: "2026-11-01T18:00Z",
  opponent: "CHI",
  home: true,
  indoor: false,
  state: "pre",
  weather: { text: "Snow showers", temp: 28 },
  city: "Orchard Park",
  ...over,
});
assert.equal(hasKickedOff(mkGame(), new Date("2026-11-01T17:59:00Z")), false);
assert.equal(hasKickedOff(mkGame(), new Date("2026-11-01T18:01:00Z")), true);
assert.equal(hasKickedOff(mkGame({ state: "post" }), new Date("2026-10-31T00:00:00Z")), true);
assert.equal(weatherFlag(mkGame()).severity, "high");
assert.equal(weatherFlag(mkGame({ indoor: true })), null);
assert.equal(weatherFlag(mkGame({ weather: { text: "Partly sunny", temp: 68 } })), null);
assert.equal(weatherFlag(mkGame({ weather: { text: "Cloudy", temp: 20 } })).label, "20°F cold");
const sched = {
  BUF: { 8: mkGame(), 9: null, 10: mkGame({ week: 10 }) },
  CHI: { 8: mkGame({ home: false, opponent: "BUF" }) },
};
assert.deepEqual(byeWeeks(sched, "BUF", [8, 9, 10]), [9]);
const wxLeague = {
  ...league,
  id: "W1",
  name: "Weather League",
  status: "in_season",
  rosterPositions: ["QB", "RB", "BN"],
  projections: { p1: { pts: 18, opp: "CHI", date: "2026-11-01" }, p2: { pts: 12, opp: "CHI", date: "2026-11-01" } },
  teams: [
    team("1", 5, 2, 700, {
      isMine: true,
      players: ["p1", "p2"],
      starters: ["p1", "p2"],
      playerDetails: [mkP("p1", "QB", { team: "BUF" }), mkP("p2", "RB", { team: "BUF" })],
    }),
  ],
  matchups: [{ rosterId: "1", matchupId: 1, points: 0, starters: ["p1", "p2"], startersPoints: {} }],
};
const wx = buildWeatherAlerts(
  [wxLeague, { ...wxLeague, id: "W2", name: "Second League" }],
  sched,
  8,
  new Date("2026-10-31T12:00:00Z"),
);
assert.equal(wx.length, 1, "one alert per game, not per player or league");
assert.equal(wx[0].leagues.length, 2);
assert.equal(wx[0].details.length, 2);
assert.match(wx[0].title, /CHI at BUF/);
assert.equal(
  buildWeatherAlerts([wxLeague], sched, 8, new Date("2026-11-01T19:00:00Z")).length,
  0,
  "no weather alert once the game has kicked off",
);
console.log("in-season unit checks passed");

// ---- guillotine claim sheet: impossible claims, open roster spot, manual bids, win vs lands ----
import {
  buildClaimSheet,
  orderedPairs,
  buildMatrix,
  winAt,
  reachableClaims,
  OPEN,
} from "../lib/in-season-guillotine.ts";
{
  // The real week-10 claims (targets: Lamb, Nabers, Tuten, Kittle, Gordon, Williams, Corum; drops: Shaheed, Kamara, Sutton, Meyers; one open roster spot, $82).
  const claims = rows =>
    reachableClaims(
      rows.map(x => ({ t: x[1], d: x[2], bid: x[3] })),
      82,
      1,
      7,
    ).possible;
  const sheet = [
    ["Lamb open", 0, -1, 81],
    ["Nabers open", 1, -1, 81],
    ["Nabers Shaheed", 1, 0, 1],
    ["Tuten open", 2, -1, 61],
    ["Tuten Shaheed", 2, 0, 36],
    ["Tuten Kamara", 2, 1, 21],
    ["Kittle open", 3, -1, 41],
    ["Kittle Shaheed", 3, 0, 12],
    ["Kittle Kamara", 3, 1, 10],
    ["Gordon open", 4, -1, 26],
    ["Gordon Shaheed", 4, 0, 16],
    ["Gordon Sutton", 4, 2, 13],
    ["Gordon Meyers", 4, 3, 10],
    ["Williams open", 5, -1, 19],
    ["Williams Shaheed", 5, 0, 11],
    ["Williams Kamara", 5, 1, 3],
    ["Williams Sutton", 5, 2, 1],
    ["Williams Meyers", 5, 3, 3],
    ["Corum open", 6, -1, 3],
    ["Corum Shaheed", 6, 0, 2],
    ["Corum Kamara", 6, 1, 1],
  ];
  const ok = claims(sheet);
  const bad = sheet.filter((_, i) => !ok[i]).map(x => x[0]);
  for (const name of [
    "Tuten Shaheed",
    "Tuten Kamara",
    "Kittle Kamara",
    "Gordon Sutton",
    "Gordon Meyers",
    "Williams Meyers",
  ])
    assert.ok(bad.includes(name), name + " should be impossible");
  for (const name of ["Lamb open", "Nabers Shaheed", "Tuten open", "Kittle Shaheed", "Williams Kamara", "Corum Kamara"])
    assert.ok(!bad.includes(name), name + " should be possible");
  // every claim he actually placed is possible
  const placed = [
    ["Lamb", 0, -1, 81],
    ["Nabers", 1, -1, 81],
    ["Tuten", 2, -1, 61],
    ["Kittle", 3, -1, 41],
    ["Gordon", 4, -1, 26],
    ["Williams", 5, -1, 19],
    ["Corum", 6, -1, 3],
    ["KittleS", 3, 0, 12],
    ["GordonS", 4, 0, 11],
    ["WilliamsS", 5, 0, 11],
    ["GordonK", 4, 1, 2],
    ["WilliamsK", 5, 1, 2],
    ["NabersS", 1, 0, 1],
    ["WilliamsSu", 5, 2, 1],
    ["CorumS", 6, 0, 1],
    ["CorumSu", 6, 2, 1],
  ];
  assert.ok(claims(placed).every(Boolean), "all 16 placed claims are possible");
  // without an open spot, a #1 claim that takes everything leaves #2's fallback impossible
  assert.equal(
    reachableClaims(
      [
        { t: 0, d: 0, bid: 82 },
        { t: 1, d: 0, bid: 82 },
        { t: 1, d: 1, bid: 56 },
      ],
      82,
      0,
      2,
    ).possible[2],
    false,
  );
  // with $81 on #1, #2's fallback is possible at $1
  assert.equal(
    reachableClaims(
      [
        { t: 0, d: 0, bid: 81 },
        { t: 1, d: 0, bid: 81 },
        { t: 1, d: 1, bid: 1 },
      ],
      82,
      0,
      2,
    ).possible[2],
    true,
  );
}
{
  const mk = (id, position, proj) => ({
    id,
    name: "P" + id,
    position,
    team: "BUF",
    injury: "",
    age: 25,
    proj,
    byeWeeks: [],
  });
  const info = {
    r1: mk("r1", "WR", [10, 10, 10]),
    r2: mk("r2", "WR", [9, 9, 9]),
    r3: mk("r3", "WR", [8, 8, 8]),
    a: mk("a", "WR", [25, 25, 25]),
    b: mk("b", "WR", [22, 22, 22]),
    c: mk("c", "WR", [20, 20, 20]),
  };
  const slots = ["WR", "WR"],
    roster = ["r1", "r2", "r3"];
  const curve = [
    { bid: 3, win: 0.1 },
    { bid: 20, win: 0.3 },
    { bid: 50, win: 0.45 },
    { bid: 79, win: 0.46 },
    { bid: 100, win: 0.46 },
    { bid: 150, win: 0.5 },
    { bid: 250, win: 0.9 },
    { bid: 550, win: 1 },
  ];
  const easy = [
    { bid: 3, win: 0.5 },
    { bid: 20, win: 0.8 },
    { bid: 50, win: 0.95 },
    { bid: 550, win: 1 },
  ];
  const targets = [
    { id: "a", curve, p50: 150, p75: 200, p90: 230 },
    { id: "b", curve: easy, p50: 20, p75: 40, p90: 60 },
    { id: "c", curve: easy, p50: 5, p75: 10, p90: 20 },
  ];
  const mx = buildMatrix(slots, roster, info, ["a", "b", "c"]);
  const run = (locked, open = 0) =>
    buildClaimSheet({
      slots,
      roster,
      info,
      targets,
      pairs: orderedPairs(mx, ["a", "b", "c"], ["r3", "r2", "r1"], -99, 60, open),
      budget: 82,
      ladder: true,
      locked,
      bidMin: 1,
      openSpots: open,
    });
  // no open spot, #1 takes all $82: #2's fallback cannot exist
  const full = run();
  assert.ok(!full.rows.some(r => r.add === "b" && r.drop === "r2"));
  // typing $81 for #1 leaves $1: #2's fallback returns at $1
  const edited = run({ "a|r3": 81 });
  assert.equal(edited.rows.find(r => r.add === "a" && r.drop === "r3").bid, 81);
  const second = edited.rows.find(r => r.add === "b" && r.drop === "r2");
  assert.equal(second.bid, 1);
  assert.equal(second.capped, 1);
  // open spot: every player's first claim drops nobody
  const open = run(undefined, 1);
  for (const id of ["a", "b", "c"])
    assert.equal(open.rows.find(r => r.add === id).drop, OPEN, id + " first claim is the open spot");
  // a claim can never land more often than it can win
  open.rows.forEach(r => assert.ok(r.hit <= r.win + 0.06, `${r.add}/${r.drop} lands ${r.hit} > win ${r.win}`));
  assert.equal(
    Math.round(edited.rows.find(r => r.add === "a" && r.drop === "r3").win * 100),
    Math.round(winAt(curve, 81) * 100),
  );
}

// ---- Playoffs page, your lineups ----
{
  const { playoffWeeks, optimalLineup, weekValue, buildPlayoffPlan, qualification } =
    await import("../lib/in-season-playoffs.ts");
  const mk = over => ({
    id: "L",
    type: "Dynasty",
    eliminated: false,
    ok: true,
    name: "L",
    status: "in_season",
    week: 13,
    fetchedAt: "",
    playoffWeekStart: 15,
    settings: { playoff_round_type: 0, trade_deadline: 12 },
    ...over,
  });
  // playoff weeks: Niskayuna is hardcoded; standard follows rounds and round type
  assert.deepEqual(playoffWeeks(mk({ id: NISKAYUNA_LEAGUE_ID })), [15, 16, 17]);
  assert.deepEqual(playoffWeeks(mk({ playoffTeams: 6 })), [15, 16, 17]);
  assert.deepEqual(playoffWeeks(mk({ playoffTeams: 4 })), [15, 16]);
  assert.deepEqual(playoffWeeks(mk({ playoffTeams: 4, settings: { playoff_round_type: 1 } })), [15, 16, 17]);
  assert.equal(playoffWeeks(mk({ playoffTeams: 4, playoffWeekStart: 0, settings: {} })), null);

  // weekValue: projection, bye, estimate (only when the schedule confirms a game), none
  const payload = {
    season: "2026",
    week: 13,
    weeks: [15],
    fallbackWeek: 14,
    fetchedAt: "",
    schedule: { BUF: { 15: { opp: "NE", home: true } }, KC: { 15: null }, MIA: { 15: { opp: "NYJ", home: false } } },
    leagues: { L: { leagueId: "L", points: { a: { 15: 20, 14: 18 }, b: { 14: 12 }, c: { 14: 9 }, d: {} } } },
  };
  const pl = (id, position, team, over = {}) => ({
    id,
    name: "P" + id,
    position,
    team,
    status: "Active",
    injuryStatus: "",
    ...over,
  });
  assert.deepEqual(weekValue(payload, "L", pl("a", "RB", "BUF"), 15), {
    pts: 20,
    basis: "projection",
    opp: "NE",
    home: true,
  });
  assert.equal(weekValue(payload, "L", pl("c", "RB", "KC"), 15).basis, "bye");
  assert.deepEqual(
    [weekValue(payload, "L", pl("b", "RB", "BUF"), 15).basis, weekValue(payload, "L", pl("b", "RB", "BUF"), 15).pts],
    ["estimate", 12],
  );
  assert.equal(weekValue(payload, "L", pl("d", "RB", "MIA"), 15).basis, "none");
  assert.equal(
    weekValue({ ...payload, schedule: null }, "L", pl("b", "RB", "BUF"), 15).basis,
    "none",
    "no schedule, no estimate",
  );

  // optimal lineup: best total, byes never start, flex takes the best leftover, dedicated slots are filled first
  const slots = ["QB", "RB", "RB", "FLEX"];
  const roster = [
    pl("q", "QB", "BUF"),
    pl("r1", "RB", "BUF"),
    pl("r2", "RB", "BUF"),
    pl("r3", "RB", "BUF"),
    pl("w1", "WR", "BUF"),
    pl("r4", "RB", "KC"),
  ];
  const val = { q: 20, r1: 15, r2: 12, r3: 11, w1: 13, r4: 30 };
  const v = p =>
    p.team === "KC"
      ? { pts: 0, basis: "bye", opp: null, home: null }
      : { pts: val[p.id], basis: "projection", opp: null, home: null };
  const best = optimalLineup(slots, roster, v);
  assert.equal(best.total, 20 + 15 + 12 + 13);
  assert.deepEqual(
    best.rows.map(r => r.player && r.player.id),
    ["q", "r1", "r2", "w1"],
  );
  assert.ok(!best.rows.some(r => r.player && r.player.id === "r4"), "bye RB is not started");
  // a lineup with nobody eligible leaves the slot empty instead of inventing a player
  assert.equal(optimalLineup(["QB", "TE"], [pl("q", "QB", "BUF")], v).rows[1].player, null);

  // a full plan: my team vs the playoff field, with a bye weakness
  const tm = (rosterId, wins, players, over = {}) => ({
    rosterId,
    owner: "o" + rosterId,
    players: players.map(p => p.id),
    playerDetails: players,
    starters: [],
    points: wins * 100,
    wins,
    losses: 7 - wins,
    ties: 0,
    waiverBudget: null,
    ...over,
  });
  const mineRoster = [pl("q", "QB", "BUF"), pl("r1", "RB", "KC"), pl("r2", "RB", "BUF"), pl("w1", "WR", "BUF")];
  const otherA = [pl("oq", "QB", "BUF"), pl("or1", "RB", "BUF"), pl("or2", "RB", "BUF"), pl("ow", "WR", "BUF")];
  const otherB = [pl("pq", "QB", "BUF"), pl("pr1", "RB", "BUF"), pl("pr2", "RB", "BUF"), pl("pw", "WR", "BUF")];
  const lg = mk({
    playoffTeams: 2,
    settings: { playoff_round_type: 1, trade_deadline: 12 },
    rosterPositions: ["QB", "RB", "RB", "WR", "BN"],
    teams: [tm("1", 6, mineRoster, { isMine: true }), tm("2", 7, otherA), tm("3", 1, otherB)],
  });
  const pts = { q: 20, r1: 14, r2: 9, w1: 12, oq: 22, or1: 15, or2: 14, ow: 13, pq: 5, pr1: 5, pr2: 5, pw: 5 };
  const pay2 = {
    season: "2026",
    week: 13,
    weeks: [15, 16],
    fallbackWeek: 14,
    fetchedAt: "",
    schedule: {
      BUF: { 15: { opp: "NE", home: true }, 16: { opp: "NE", home: true } },
      KC: { 15: null, 16: { opp: "DEN", home: true } },
    },
    leagues: {
      L: {
        leagueId: "L",
        points: Object.fromEntries(Object.entries(pts).map(([id, x]) => [id, { 14: x, 15: x, 16: x }])),
      },
    },
  };
  assert.equal(qualification(lg).status, "in");
  const plan = buildPlayoffPlan(lg, pay2);
  assert.deepEqual(
    plan.weeks.map(w => w.week),
    [15, 16],
  );
  const w15 = plan.weeks[0],
    w16 = plan.weeks[1];
  assert.equal(w15.byeStarters.map(p => p.id).join(), "r1", "r1 is on bye in week 15");
  assert.equal(w15.total, 20 + 9 + 12, "week 15 lineup leaves the bye RB out and an RB slot empty");
  assert.equal(w15.lineup.filter(r => !r.player).length, 1);
  assert.ok(w15.byeCost >= 14 - 0.01, "bye cost is what r1 would have scored");
  assert.equal(w16.total, 20 + 14 + 9 + 12);
  assert.equal(w15.fieldSize, 2);
  assert.equal(w15.fieldRank, 2, "the other playoff team projects higher");
  assert.ok(
    plan.weaknesses.some(w => w.id === "bye:15" && w.severity === "high"),
    "empty slot from a bye is a high-severity weakness",
  );
  assert.equal(plan.tradeDeadlineWeek, 12);
  // never invents data: no payload means 0-point lineup and a data note
  const none = buildPlayoffPlan(lg, null);
  assert.equal(none.weeks[0].total, 0);
  assert.ok(none.dataNotes.length > 0);
}

// ---- Playoffs page, your lineups: injuries, IR, bubble teams, position group detail ----
{
  const { compareWeek, groupVsOpponents, projectedOpponent, buildPlayoffPlan, longTermFlag } =
    await import("../lib/in-season-playoffs.ts");
  const pl = (id, position, over = {}) => ({
    id,
    name: "P" + id,
    position,
    team: "BUF",
    status: "Active",
    injuryStatus: "",
    ...over,
  });
  // only long-term statuses count
  assert.equal(longTermFlag(pl("a", "RB", { injuryStatus: "Questionable" })), null);
  assert.equal(longTermFlag(pl("a", "RB", { injuryStatus: "Doubtful" })), null);
  assert.equal(longTermFlag(pl("a", "RB", { injuryStatus: "IR" })).label, "IR");
  assert.equal(longTermFlag(pl("a", "RB", { injuryStatus: "Out" })).label, "Out");

  const tm = (rosterId, wins, players, over = {}) => ({
    rosterId,
    owner: "o" + rosterId,
    players: players.map(p => p.id),
    playerDetails: players,
    starters: [],
    points: wins * 100,
    wins,
    losses: 10 - wins,
    ties: 0,
    waiverBudget: null,
    ...over,
  });
  const mine = [
    pl("q", "QB"),
    pl("r1", "RB", { injuryStatus: "Questionable" }),
    pl("r2", "RB"),
    pl("ir", "RB", { injuryStatus: "IR" }),
  ];
  const a = [pl("aq", "QB"), pl("ar1", "RB"), pl("ar2", "RB")];
  const b = [pl("bq", "QB"), pl("br1", "RB"), pl("br2", "RB")];
  const far = [pl("fq", "QB"), pl("fr1", "RB"), pl("fr2", "RB")];
  const lg = {
    id: "L",
    type: "Dynasty",
    eliminated: false,
    ok: true,
    name: "L",
    status: "in_season",
    week: 13,
    fetchedAt: "",
    playoffTeams: 2,
    playoffWeekStart: 15,
    settings: { playoff_round_type: 1 },
    rosterPositions: ["QB", "RB", "RB", "BN"],
    teams: [tm("1", 8, mine, { isMine: true, reserve: ["ir"] }), tm("2", 9, a), tm("3", 7, b), tm("4", 2, far)],
  };
  const pts = {
    q: 20,
    r1: 15,
    r2: 10,
    ir: 12,
    aq: 22,
    ar1: 16,
    ar2: 14,
    bq: 10,
    br1: 6,
    br2: 5,
    fq: 30,
    fr1: 30,
    fr2: 30,
  };
  const pay = {
    season: "2026",
    week: 13,
    weeks: [15, 16],
    fallbackWeek: 14,
    fetchedAt: "",
    schedule: { BUF: { 15: { opp: "NE", home: true }, 16: { opp: "NE", home: true } } },
    leagues: {
      L: {
        leagueId: "L",
        points: Object.fromEntries(Object.entries(pts).map(([id, x]) => [id, { 14: x, 15: x, 16: x }])),
      },
    },
  };
  const plan = buildPlayoffPlan(lg, pay);
  // Questionable starter is not flagged; the IR player is called out and kept out of the lineup
  assert.ok(
    plan.weeks.every(w => w.flagged.length === 0),
    "questionable starters are not flagged",
  );
  assert.ok(
    plan.weaknesses.some(w => w.id === "ir" && /P ir|Pir/.test(w.detail)),
    "IR player is listed",
  );
  assert.ok(!plan.weeks[0].lineup.some(r => r.player && r.player.id === "ir"));
  // Field: playoff teams (2 of 4 = rosters 2 and 1) plus the bubble team (7 wins, within a win of the last team in at 8); the 2-win team is out
  const rbGroup = plan.groups.find(g => g.group === "RB");
  assert.deepEqual(rbGroup.teams.map(t => t.rosterId).sort(), ["1", "2", "3"]);
  assert.equal(rbGroup.teams.find(t => t.rosterId === "3").bubble, true);
  assert.equal(rbGroup.teams.find(t => t.rosterId === "2").bubble, false);
  // Ranked by projected RB points per week: team 2 (16+14=30), me (15+10=25), team 3 (6+5=11)
  assert.deepEqual(
    rbGroup.teams.map(t => [t.rosterId, t.rank, t.avg]),
    [
      ["2", 1, 30],
      ["1", 2, 25],
      ["3", 3, 11],
    ],
  );
  assert.equal(rbGroup.teams[1].isMine, true);
  assert.deepEqual(
    rbGroup.teams[0].players.map(p => p.name),
    ["Par1", "Par2"],
  );
  assert.equal(plan.weeks[0].fieldSize, 3);
  // Projected opponent: the most likely one that week, given I am still playing; byes and multi-team finals are handled
  const G = o => ({ id: "g", round: 0, title: "", kind: "game", ...o }),
    T = (rosterId, reach, side = 0) => ({ rosterId, side, reach, win: 0 });
  const gs = [
    G({ weeks: [15], kind: "bye", teams: [T("1", 1)], pairs: [] }),
    G({
      weeks: [16],
      teams: [T("1", 1), T("2", 0.3, 1), T("3", 0.7, 1)],
      pairs: [
        { a: "1", b: "3", p: 0.7, aWin: 0.6 },
        { a: "1", b: "2", p: 0.3, aWin: 0.5 },
      ],
    }),
    G({
      weeks: [17],
      teams: [T("2", 0.5), T("4", 0.5), T("1", 0.5, 1)],
      pairs: [
        { a: "2", b: "1", p: 0.4, aWin: 0.75 },
        { a: "4", b: "1", p: 0.1, aWin: 0.5 },
        { a: "2", b: "4", p: 0.5, aWin: 0.5 },
      ],
    }),
    G({
      weeks: [18],
      kind: "pool",
      teams: [T("3", 0.2), T("2", 0.9), { ...T("1", 0.8), win: 0.2 }, T("4", 0.6), T("5", 0.5)],
      pairs: [],
    }),
  ];
  assert.deepEqual(projectedOpponent(gs, "1", 15), { kind: "bye" });
  assert.deepEqual(projectedOpponent(gs, "1", 16), { kind: "opponent", rosterId: "3", p: 0.7, winP: 0.6 });
  assert.deepEqual(projectedOpponent(gs, "1", 17), { kind: "opponent", rosterId: "2", p: 0.8, winP: 0.25 });
  assert.deepEqual(projectedOpponent(gs, "1", 18), { kind: "pool", winP: 0.25, rosterIds: ["2", "4", "5"] });
  assert.equal(projectedOpponent(gs, "9", 16), null);
  // Week 16 best lineups: me 20+15+10=45, team 2 22+16+14=52, team 3 10+6+5=21
  const w16 = plan.weeks[1];
  assert.equal(compareWeek(w16, gs, "1").diff, 24);
  assert.equal(compareWeek(w16, gs, "1", () => -2).diff, 22, "a win boost for the opponent is subtracted");
  assert.deepEqual(compareWeek({ ...w16, week: 18 }, gs, "1"), {
    kind: "pool",
    rosterId: "2",
    p: 1,
    winP: 0.25,
    total: 52,
    boost: 0,
    diff: -7,
  });
  // RB: week 16 25 vs 11; the bye week is left out of the average
  assert.equal(
    groupVsOpponents(
      { ...rbGroup, weeks: rbGroup.weeks.slice(0, 2) },
      plan.weeks.slice(0, 2),
      plan.weeks.slice(0, 2).map(w => compareWeek(w, gs, "1")),
    ),
    14,
  );
  // Once the regular season is scored, the bubble team is out: compare only with teams that made it
  const locked = buildPlayoffPlan({ ...lg, week: 15, lastScoredLeg: 14 }, pay);
  assert.equal(plan.seedsLocked, false);
  assert.equal(locked.seedsLocked, true);
  assert.deepEqual(
    locked.groups.find(g => g.group === "RB").teams.map(t => t.rosterId),
    ["2", "1"],
  );
  assert.equal(locked.weeks[0].fieldSize, 2);
}
