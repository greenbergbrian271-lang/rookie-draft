// What moved on the board and why. Players are made up.
import assert from "node:assert/strict";
import { arrowCount, compareBoards, explain, glossaryChanges, mergeEdits, pickBaseline } from "../lib/board-moves.ts";

// Which save to compare with, and a plain sentence when there isn't one yet.
const days = ["2027-01-01", "2027-01-02", "2027-01-05"].map(day => ({ day, savedAt: day + "T23:00:00Z" }));
assert.match(pickBaseline([], "week", "2027-01-02", null).message, /Nothing has been saved/);
assert.equal(
  pickBaseline(days, "week", "2027-01-07", null).message,
  "Not enough history for a week yet. The first save was Jan 1, so weekly moves start Jan 8.",
);
assert.equal(pickBaseline(days, "week", "2027-01-08", null).day.day, "2027-01-01");
assert.equal(pickBaseline(days, "week", "2027-01-11", null).day.day, "2027-01-02"); // Jan 4 was missed
assert.match(pickBaseline(days, "month", "2027-01-20", null).message, /monthly moves start Jan 31/);
assert.match(pickBaseline(days, "visit", "2027-01-07", null).message, /first visit/);
assert.match(pickBaseline(days, "visit", "2027-01-07", "2027-01-01T12:00:00Z").message, /before the first save/);
assert.equal(pickBaseline(days, "visit", "2027-01-07", "2027-01-05T12:00:00Z").day.day, "2027-01-02");

assert.deepEqual([1, -4, 5, -9, 10, 40].map(arrowCount), [1, 1, 2, 2, 3, 3]);

const p = (id, overallRank, boardGrade, extra = {}) => ({
  id,
  name: "Player " + id,
  position: "WR",
  positionRank: overallRank,
  overallRank,
  boardGrade,
  sourceGrade: boardGrade,
  multiplier: 1,
  handcuffAdjustment: 0,
  scoutingGrade: boardGrade,
  productionGrade: 70,
  analyticalGrade: 70,
  gradeSource: "Pre-Draft",
  scoutingGradeOrigin: "FILM",
  ...extra,
});
const edit = (playerId, category, before, after, at = "2027-01-04T15:00:00Z", auto = false) => ({
  playerId: String(playerId),
  category,
  before,
  after,
  at,
  auto,
});

// 3 jumps to first. 1 and 2 only get pushed down. 4 leaves, 5 is new, 6 comes back, 7 loses his grade.
const before = [p(1, 1, 90), p(2, 2, 88), p(3, 3, 80), p(4, 4, 75), p(7, 5, 70)],
  now = [p(3, 1, 91), p(1, 2, 90), p(2, 3, 88), p(5, 4, 76), p(6, 5, 74), { ...p(7, null, null), boardGrade: null }];
const { moves, changes } = compareBoards({
  now,
  before,
  edits: [edit(3, "Route Running", "7", "8")],
  arrivals: new Map([
    ["5", { firstDay: "2027-01-03", earlier: false }],
    ["6", { firstDay: null, earlier: true }],
  ]),
  departures: new Map([["4", { text: "Returned to school.", hasCard: true }]]),
});
assert.deepEqual(moves, { 3: { spots: 2 }, 5: { spots: 0, tag: "New" }, 6: { spots: 0, tag: "Back" } });
assert.deepEqual(Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.map(x => x.id)])), {
  risers: ["3"],
  fallers: [],
  added: ["5", "6"],
  left: ["4", "7"],
  pushed: ["1", "2"],
});
assert.deepEqual(changes.risers[0].why, ["Grade edits: Route Running 7 → 8 (Jan 4)."]);
assert.deepEqual(changes.added[0].why, ["First saved on the board Jan 3."]);
assert.equal(changes.left[0].why[0], "Returned to school.");
// Nothing recorded about why he left: say so.
const unknown = compareBoards({ now: [], before: [p(4, 1, 75)] }).changes.left[0];
assert.match(unknown.why[0], /Nothing is logged/);
assert.equal(unknown.hasCard, false);
// His grade rose but he still dropped: other players did that.
const against = compareBoards({ now: [p(2, 1, 92), p(1, 2, 90.5)], before: [p(1, 1, 90), p(2, 2, 88)] });
assert.deepEqual(
  against.changes.pushed.map(x => x.id),
  ["1"],
);
assert.equal(against.moves[1], undefined);

// Reasons.
const none = { edits: [], glossaryEffect: null, glossaryNames: [] },
  a = p(1, 5, 80);
assert.deepEqual(explain(a, { ...p(1, 6, 79), analyticalGrade: 65, scoutingGrade: 80 }, none), [
  "Analytical grade went 70.00 → 65.00.",
  "No edit is logged for him.",
]);
assert.deepEqual(explain(a, { ...a, multiplier: 1.05, boardGrade: 84 }, none), [
  "Glossary change: the WR multiplier went 1 → 1.05.",
]);
assert.deepEqual(explain(a, { ...a, handcuffAdjustment: 3, handcuffPlayers: ["Test Starter"], boardGrade: 83 }, none), [
  "Handcuff bonus +3.00 added (Test Starter).",
]);
assert.deepEqual(explain({ ...a, handcuffAdjustment: 3, handcuffPlayers: ["Test Starter"] }, a, none), [
  "Handcuff bonus +3.00 removed (was for Test Starter).",
]);
// A glossary weight that explains the whole move, and one that explains only part of it.
const names = ["Catching 15% → 20%"];
assert.deepEqual(explain(a, p(1, 4, 80.5), { edits: [], glossaryEffect: 0.5, glossaryNames: names }), [
  "Glossary change moved his grade +0.50 (Catching 15% → 20%).",
]);
assert.ok(
  explain(a, p(1, 4, 82), { edits: [], glossaryEffect: 0.5, glossaryNames: names }).includes(
    "No edit is logged for him.",
  ),
);
assert.deepEqual(explain(a, { ...p(1, 2, 88), gradeSource: "Final", draftResult: "Pick 12, Bears" }, none), [
  "NFL draft result added: Pick 12, Bears.",
]);
assert.match(explain({ ...a, scoutingGradeOrigin: "NO_GAMES_MODEL_FALLBACK" }, p(1, 2, 88), none)[0], /from film/);
assert.deepEqual(
  explain(a, p(1, 2, 88), { ...none, edits: [edit(1, "All Star Game?", null, "Senior Bowl", undefined, true)] }),
  ["Updated automatically: All Star Game blank → Senior Bowl (Jan 4)."],
);

// Several edits to one trait read as one. An edit that was undone isn't a reason.
assert.deepEqual(
  mergeEdits([
    edit(1, "Hands", "6", "9", "2027-01-02T00:00:00Z"),
    edit(1, "Hands", "9", "7", "2027-01-03T00:00:00Z"),
    edit(1, "Speed", "6", "8", "2027-01-02T00:00:00Z"),
    edit(1, "Speed", "8", "6", "2027-01-03T00:00:00Z"),
  ]).map(e => [e.category, e.before, e.after]),
  [["Hands", "6", "7"]],
);
// Multiplier rows (4 to 8) are explained from the player's own multiplier, so they aren't listed twice.
const g = Array.from({ length: 12 }, (_, i) => ["Row " + (i + 1), "1"]),
  h = g.map((r, i) => (i === 3 || i === 10 ? [r[0], "2"] : r));
assert.deepEqual(glossaryChanges(g, h), ["Row 11 1 → 2"]);
assert.deepEqual(
  glossaryChanges([["A"], ["Catching", "Does he?"], [null, "10%"]], [["A"], ["Catching", "Does he?"], [null, "20%"]]),
  ["Catching 10% → 20%"],
);
console.log("Board moves tests passed");
