import assert from "node:assert/strict";
import { __test } from "../lib/league-history.ts";
const { follow, summarize, scoreTrade } = __test;
// Trade A (2024): roster 1 gets player P1 + 2025 1st (orig 2); roster 2 gets player P2.
// Roster 1 later trades P1 to roster 3 for P3 (still on roster 1); the 2025 1st is used on R1 who is later dropped.
const trades = [
  {
    id: "B",
    ts: 300,
    wk: 202409,
    season: 2024,
    week: 9,
    rosters: [1, 3],
    got: new Map([
      [1, [{ kind: "player", id: "P3" }]],
      [3, [{ kind: "player", id: "P1" }]],
    ]),
    gave: new Map([
      [1, 1],
      [3, 1],
    ]),
  },
  {
    id: "A",
    ts: 100,
    wk: 202402,
    season: 2024,
    week: 2,
    rosters: [1, 2],
    got: new Map([
      [
        1,
        [
          { kind: "player", id: "P1" },
          { kind: "pick", season: 2025, round: 1, orig: 2 },
        ],
      ],
      [2, [{ kind: "player", id: "P2" }]],
    ]),
    gave: new Map([
      [1, 1],
      [2, 2],
    ]),
  },
];
const ix = {
  key: "k",
  leagueId: "L",
  name: "League",
  seasons: [2024, 2025],
  trades,
  tradeById: new Map(trades.map(t => [t.id, t])),
  playerMoves: new Map([
    [
      "P1",
      [
        { ts: 100, wk: 202402, season: 2024, type: "trade", to: 1, from: 2, tradeId: "A" },
        { ts: 300, wk: 202409, season: 2024, type: "trade", to: 3, from: 1, tradeId: "B" },
      ],
    ],
    ["P3", [{ ts: 300, wk: 202409, season: 2024, type: "trade", to: 1, from: 3, tradeId: "B" }]],
    [
      "R1",
      [
        { ts: 500, wk: 202500, season: 2025, type: "draft", to: 1, from: null, label: "rookie pick 1.04" },
        { ts: 700, wk: 202506, season: 2025, type: "free_agent", to: null, from: 1 },
      ],
    ],
    ["P4", [{ ts: 900, wk: 202510, season: 2025, type: "waiver", to: 1, from: null, bid: 5 }]],
    ["P2", [{ ts: 100, wk: 202402, season: 2024, type: "trade", to: 2, from: 1, tradeId: "A" }]],
  ]),
  pickMoves: new Map([["2025:1:2", [{ ts: 100, tradeId: "A", from: 2, to: 1 }]]]),
  draftByPick: new Map([["2025:1:2", { playerId: "R1", by: 1, label: "1.04", ts: 500, season: 2025, startup: false }]]),
  draftedSeasons: new Set([2025]),
  currentRoster: new Map([
    [1, new Set(["P0", "P4", "P3"])],
    [2, new Set()],
    [3, new Set(["P1"])],
  ]),
  nameAt: new Map([
    [
      2024,
      new Map([
        [1, "Old1"],
        [2, "Two"],
        [3, "Three"],
      ]),
    ],
    [
      2025,
      new Map([
        [1, "New1"],
        [2, "Two"],
        [3, "Three"],
      ]),
    ],
  ]),
  currentName: new Map([
    [1, "New1"],
    [2, "Two"],
    [3, "Three"],
  ]),
  mine: new Set([1]),
  players: {
    P1: { full_name: "Player One", position: "WR" },
    P2: { full_name: "Player Two", position: "RB" },
    P3: { full_name: "Player Three", position: "QB" },
    R1: { full_name: "Rookie One", position: "TE" },
  },
  waivers: [{ ts: 600, season: 2025, roster: 1, playerId: "P3", bid: 40, type: "waiver" }],
  futurePicks: new Map([[1, [{ season: 2027, round: 1, orig: 2 }]]]),
  warnings: [],
  // Roster 1 started P1 weeks 3-9 (10 pts each; week 1 was before the trade), P3 week 10 (20) and R1 2025 week 2 (5); roster 2 started P2 week 5 (8).
  started: new Map([
    ["1:P1", [{ wk: 202401, pts: 99 }, ...[3, 4, 5, 6, 7, 8, 9].map(w => ({ wk: 202400 + w, pts: 10 }))]],
    ["1:P3", [{ wk: 202410, pts: 20 }]],
    ["1:R1", [{ wk: 202502, pts: 5 }]],
    ["2:P2", [{ wk: 202405, pts: 8 }]],
    ["3:P1", [{ wk: 202410, pts: 7 }]],
  ]),
  ktcPlayer: id => ({ P3: 4000, P1: 3000 })[id] ?? null,
  ktcPick: () => 1000,
};
const p1 = follow(ix, { kind: "player", id: "P1" }, 1, 100, 0, new Set(), 202402);
assert.equal(p1.status, "traded");
assert.equal(p1.trade.got[0].asset.label, "Player Three");
assert.equal(p1.trade.got[0].status, "kept");
assert.deepEqual(p1.trade.partners, ["Three"]);
const pick = follow(ix, { kind: "pick", season: 2025, round: 1, orig: 2 }, 1, 100, 0, new Set(), 202402);
assert.equal(pick.status, "drafted");
assert.match(pick.note, /Rookie One \(1\.04\)/);
assert.equal(pick.next.status, "dropped");
// Points / value roll up the tree: P1 scored 70 for roster 1 before being flipped for P3 (20 pts, still held, 4000 KTC).
assert.equal(p1.points, 70);
assert.equal(p1.total.points, 90);
assert.equal(p1.total.value, 4000);
assert.equal(pick.total.points, 5);
assert.equal(pick.total.value, 0);
const p2 = follow(ix, { kind: "player", id: "P2" }, 2, 100, 0, new Set());
assert.equal(p2.status, "gone");
const sum = summarize(ix);
assert.equal(sum.trades[0].id, "B");
assert.equal(sum.trades[1].sides[0].name, "Old1");
assert.equal(sum.trades[1].sides[0].currentName, "New1");
assert.equal(sum.picks[0].result.player, "Rookie One");
assert.equal(sum.picks[0].result.now, "gone");
const m1 = sum.managers.find(m => m.rosterId === 1);
assert.deepEqual(m1.eras, [
  { name: "Old1", from: 2024, to: 2024 },
  { name: "New1", from: 2025, to: 2025 },
]);
assert.deepEqual(
  m1.roster.map(p => p.name),
  ["Player Three", "Player P4", "Player P0"],
); // arrival order, unknown last
assert.equal(m1.trades, 2);
assert.equal(m1.origins.traded, 1);
assert.equal(m1.faabSpent, 40);
assert.equal(m1.futurePicks[0].via, "Two");
// Packaged later with an outside piece: only half of the return counts.
trades[0].gave.set(1, 2);
const half = follow(ix, { kind: "player", id: "P1" }, 1, 100, 0, new Set(), 202402);
assert.equal(half.trade.share, 0.5);
assert.equal(half.total.points, 80);
assert.equal(half.total.value, 2000);
trades[0].gave.set(1, 1);
// Trade A: roster 1 got 95 pts / 4000 KTC; roster 2 got 8 pts / 0 KTC.
const a = sum.trades.find(t => t.id === "A").score;
const s1 = a.sides.find(x => x.rosterId === 1),
  s2 = a.sides.find(x => x.rosterId === 2);
assert.equal(s1.points, 95);
assert.equal(s1.value, 4000);
assert.equal(s1.result, "won");
assert.equal(s2.result, "lost");
assert.match(a.verdict, /Old1 won on production and value/);
assert.equal(m1.tradeRecord.won, 2);
assert.equal(m1.tradeRecord.lost, 0);
// Split decision and early trades
const split = scoreTrade(
  [
    { rosterId: 1, points: 300, value: 1000 },
    { rosterId: 2, points: 100, value: 5000 },
  ],
  new Map([
    [1, "A"],
    [2, "B"],
  ]),
);
assert.equal(split.verdict, "A won on production, B on value");
const early = scoreTrade(
  [
    { rosterId: 1, points: 3, value: 0 },
    { rosterId: 2, points: 2, value: 0 },
  ],
  new Map(),
);
assert.equal(early.verdict, "Too early to tell");
assert.equal(early.sides[0].result, "pending");
const even = scoreTrade(
  [
    { rosterId: 1, points: 100, value: 1000 },
    { rosterId: 2, points: 105, value: 980 },
  ],
  new Map(),
);
assert.equal(even.verdict, "Even trade");
assert.equal(even.sides[0].result, "even");
// Minor and FAAB trades are left out of the records; a trade with a 1st never is.
const two = (p, v) => [
    { rosterId: 1, points: p, value: v },
    { rosterId: 2, points: 0, value: 0 },
  ],
  names = new Map([
    [1, "A"],
    [2, "B"],
  ]),
  pickIn = round => ({ kind: "pick", round });
assert.equal(scoreTrade(two(120, 500), names, [pickIn(5), pickIn(4)]).leftOut, "minor");
assert.equal(scoreTrade(two(120, 500), names, [pickIn(1), pickIn(4)]).leftOut, null);
assert.equal(scoreTrade(two(260, 0), names, [pickIn(3)]).leftOut, null);
assert.equal(scoreTrade(two(0, 2500), names, [pickIn(3)]).leftOut, null);
assert.equal(scoreTrade(two(10, 0), names, [pickIn(3)]).leftOut, null, "too early to tell is not the same as minor");
assert.equal(scoreTrade(two(900, 5000), names, [pickIn(1), { kind: "faab" }]).leftOut, "faab");
console.log("league-history tests passed");
