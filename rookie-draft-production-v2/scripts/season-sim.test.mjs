import assert from "node:assert/strict";
import {
  simulateSeason,
  bracketOrder,
  roundWeeksFor,
  formatOdds,
  scoringModel,
  mostLikely,
} from "../lib/season-sim.ts";

assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
assert.deepEqual(roundWeeksFor(6, 0), [1, 1, 1]);
assert.deepEqual(roundWeeksFor(6, 1), [1, 1, 2]);
assert.deepEqual(roundWeeksFor(4, 2), [2, 2]);
assert.equal(formatOdds(0.0132), "1.3%");
assert.equal(formatOdds(0), "0.0%");
assert.equal(formatOdds(1), "100.0%");
assert.equal(formatOdds(0.0001), "<0.1%");
assert.equal(formatOdds(0.99999), ">99.9%");

const m = scoringModel({ a: [100, 120, 110], b: [90, 95] });
assert.ok(m.mean.a > m.mean.b);
assert.ok(m.sd.a > 0);

const T = (id, w, l, pf, mean = 110) => ({ rosterId: id, name: id, wins: w, losses: l, ties: 0, pf, mean, sd: 20 });
const teams = [
  T("1", 10, 3, 1500),
  T("2", 9, 4, 1450),
  T("3", 8, 5, 1400),
  T("4", 7, 6, 1380),
  T("5", 7, 6, 1300),
  T("6", 6, 7, 1350),
  T("7", 5, 8, 1250),
  T("8", 4, 9, 1200),
  T("9", 3, 10, 1150),
  T("10", 2, 11, 1100),
];
const games = [
  { week: 14, a: "1", b: "10" },
  { week: 14, a: "2", b: "9" },
  { week: 14, a: "3", b: "8" },
  { week: 14, a: "4", b: "7" },
  { week: 14, a: "5", b: "6" },
];
const base = {
  teams,
  games,
  remainingWeeks: [14],
  actual: {},
  current: null,
  medianGame: false,
  playoffs: { kind: "standard", teams: 6, startWeek: 15, roundWeeks: [1, 1, 1] },
  draftOrder: true,
  runs: 20000,
  seed: 7,
};
const r = simulateSeason(base);
const by = Object.fromEntries(r.teams.map(t => [t.rosterId, t]));
// probabilities sum correctly
const sum = k => r.teams.reduce((a, t) => a + t[k], 0);
assert.ok(Math.abs(sum("playoffs") - 6) < 1e-9);
assert.ok(Math.abs(sum("bye") - 2) < 1e-9);
assert.ok(Math.abs(sum("title") - 1) < 1e-9);
assert.ok(Math.abs(sum("final") - 2) < 1e-9);
// clinched / eliminated with one week left
assert.equal(by["1"].playoffs, 1);
assert.equal(by["10"].playoffs, 0);
assert.equal(by["9"].playoffs, 0);
// team 1 locked into the 1 seed? 10-3 vs 9-4: 2 can tie at 10-4 but team 1 PF lead is big -> 1 seed when both win; still >0.9 bye
assert.ok(by["1"].bye > 0.99);
// draft: 10 at 2-11 vs 9 at 3-10 -> team 10 picks first unless it wins and 9 loses and PF flips; mostly slot 1
assert.ok(by["10"].draftSlotDist[0] > 0.6);
assert.equal(mostLikely(by["10"].draftSlotDist).n, 1);
// every team's slot distribution sums to 1
for (const t of r.teams) assert.ok(Math.abs(t.draftSlotDist.reduce((a, b) => a + b, 0) - 1) < 1e-9);
// conditional odds: win helps
assert.ok(by["6"].ifWin.playoffs >= by["6"].ifLose.playoffs);
// deterministic for the same seed
assert.deepEqual(
  simulateSeason(base).teams.map(t => t.title),
  r.teams.map(t => t.title),
);
// regular season over: seeds locked, actual playoff score decides a finished round
const done = simulateSeason({
  ...base,
  games: [],
  remainingWeeks: [],
  actual: { 15: { 3: 150, 6: 80, 4: 70, 5: 140 } },
  runs: 5000,
});
const d = Object.fromEntries(done.teams.map(t => [t.rosterId, t]));
assert.equal(d["6"].title, 0);
assert.equal(d["4"].title, 0);
assert.equal(d["3"].final + d["2"].final > 0, true);
assert.equal(d["1"].seedDist[0], 1);
// niskayuna format
const nk = simulateSeason({ ...base, playoffs: { kind: "niskayuna", startWeek: 15 }, runs: 5000 });
assert.ok(Math.abs(nk.teams.reduce((a, t) => a + t.final, 0) - 4) < 1e-9);
assert.ok(Math.abs(nk.teams.reduce((a, t) => a + t.bye, 0) - 4) < 1e-9);
// niskayuna rules with every playoff score known: seed 1 (10-3) beats seed 4 (7-6) on the +3 boost, wins the bonus game, and takes the final on +5
const nd = simulateSeason({
  ...base,
  games: [],
  remainingWeeks: [],
  playoffs: { kind: "niskayuna", startWeek: 15 },
  runs: 10,
  actual: {
    15: { 1: 100, 4: 102, 2: 120, 3: 90, 5: 100, 8: 80, 6: 100, 7: 80 },
    16: { 1: 110, 2: 110.5, 4: 130, 3: 125, 5: 90, 6: 128 },
    17: { 1: 116, 2: 120, 4: 119, 6: 118 },
  },
});
const ndb = Object.fromEntries(nd.teams.map(t => [t.rosterId, t]));
assert.deepEqual(
  ["1", "2", "3", "4", "6"].map(k => ndb[k].final),
  [1, 1, 0, 1, 1],
  "last-chance games are head-to-head: 6 beats 3 even with the +2 boost",
);
assert.equal(ndb["1"].title, 1);
// bracket games: pairings, boosts, bonus game, last chance, final and bowl come out of the same runs
const g = Object.fromEntries(nd.games.map(x => [x.id, x]));
const duel = x => [x.pairs[0].a, x.pairs[0].b, x.pairs[0].aWin];
assert.deepEqual(
  nd.games.map(x => x.id),
  ["u1", "u2", "l1", "l2", "bonus", "c1", "c2", "final", "bowl"],
);
assert.deepEqual(
  [duel(g.u1), duel(g.u2), duel(g.l1), duel(g.l2)],
  [
    ["1", "4", 1],
    ["2", "3", 1],
    ["5", "8", 1],
    ["6", "7", 1],
  ],
);
assert.deepEqual(
  [duel(g.bonus), duel(g.c1), duel(g.c2)],
  [
    ["1", "2", 1],
    ["4", "5", 1],
    ["3", "6", 0],
  ],
);
assert.deepEqual(g.final.teams.map(t => t.rosterId).sort(), ["1", "2", "4", "6"]);
assert.equal(g.final.teams.find(t => t.rosterId === "1").win, 1);
assert.deepEqual([g.bowl.pairs[0].a, g.bowl.pairs[0].b, g.bowl.weeks], ["9", "10", [15, 16, 17]]);
// standard bracket: odds add up, agree with the title odds, and byes are marked
const sb = simulateSeason({ ...base, games: [], remainingWeeks: [], runs: 20000 });
const sg = Object.fromEntries(sb.games.map(x => [x.id, x]));
assert.deepEqual(
  sb.games.map(x => x.kind),
  ["bye", "game", "bye", "game", "game", "game", "game"],
);
assert.deepEqual(
  sb.games.map(x => x.title),
  ["Quarterfinals", "Quarterfinals", "Quarterfinals", "Quarterfinals", "Semifinals", "Semifinals", "Championship"],
);
for (const x of sb.games) {
  assert.ok(Math.abs(x.teams.reduce((a, t) => a + t.win, 0) - 1) < 1e-9);
  if (x.kind === "game") assert.ok(Math.abs(x.pairs.reduce((a, q) => a + q.p, 0) - 1) < 1e-9);
}
for (const t of sb.teams) {
  const f = sg.r2g0.teams.filter(q => q.rosterId === t.rosterId);
  assert.ok(Math.abs(f.reduce((a, q) => a + q.win, 0) - t.title) < 1e-9);
  assert.ok(Math.abs(f.reduce((a, q) => a + q.reach, 0) - t.final) < 1e-9);
}
assert.deepEqual(
  [...new Set(sg.r1g0.pairs.map(q => q.b))].sort(),
  ["4", "5"],
  "fixed bracket: seed 1 gets the 4 v 5 winner",
);
// re-seeding: seed 1 plays the worst seed left, so it can also meet 6, and never 3 in the semifinals
const rs = simulateSeason({
  ...base,
  games: [],
  remainingWeeks: [],
  runs: 20000,
  playoffs: { kind: "standard", teams: 6, startWeek: 15, roundWeeks: [1, 1, 1], reseed: true },
});
const r1 = rs.games.find(x => x.id === "r1g0");
assert.deepEqual([...new Set(r1.pairs.map(q => q.a))], ["1"]);
assert.deepEqual([...new Set(r1.pairs.map(q => q.b))].sort(), ["4", "5", "6"]);
const rf = simulateSeason({
  ...base,
  games: [],
  remainingWeeks: [],
  runs: 20,
  playoffs: { kind: "standard", teams: 6, startWeek: 15, roundWeeks: [1, 1, 1], reseed: true },
  actual: { 15: { 3: 90, 6: 120, 4: 130, 5: 100 } },
});
assert.deepEqual(
  rf.games.filter(x => x.round === 1).map(x => [x.pairs[0].a, x.pairs[0].b]),
  [
    ["1", "6"],
    ["2", "4"],
  ],
);
// before seeds are set a team can be on either side of a game, and its wins are still counted once
for (const x of r.games) {
  assert.ok(Math.abs(x.teams.reduce((a, t) => a + t.win, 0) - 1) < 1e-9);
  for (const t of x.teams) assert.ok(t.win <= t.reach + 1e-9);
}
// official seeds override record and points for
const os = simulateSeason({
  ...base,
  games: [],
  remainingWeeks: [],
  seeds: ["2", "1", "3", "4", "5", "6", "7", "8", "9", "10"],
  runs: 50,
});
assert.equal(os.teams.find(t => t.rosterId === "2").seedDist[0], 1);
// median game adds a second result per week
const med = simulateSeason({ ...base, medianGame: true, runs: 2000 });
assert.ok(
  Math.abs(med.teams.reduce((a, t) => a + t.expectedWins, 0) - (teams.reduce((a, t) => a + t.wins, 0) + 10)) < 1e-6,
);
console.log("season-sim tests passed");
