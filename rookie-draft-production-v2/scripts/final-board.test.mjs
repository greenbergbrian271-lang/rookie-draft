// Unit tests for Final Draft Board tiering.
import assert from "node:assert/strict";
import { finalBoardTierBreaks, FINAL_BOARD_MAX_TIER_SIZE } from "../lib/final-board.ts";

const sizes = grades => {
  const b = [0, ...finalBoardTierBreaks(grades), grades.length];
  return b.slice(1).map((x, i) => x - b[i]);
};

// 1) A 2.5+ point drop always starts a new tier, even for a single player.
assert.deepEqual(sizes([95, 92, 91.9, 91.8]), [1, 3]);

// 2) A long run with no big drop is split at its biggest internal drop, never above the max size.
const dense = Array.from({ length: 40 }, (_, i) => 80 - i * 0.4);
dense.splice(20, 0);
const denseWithGap = dense.map((g, i) => (i >= 17 ? g - 1.2 : g)); // biggest drop sits between #17 and #18
const s = sizes(denseWithGap);
assert.ok(
  s.every(n => n <= FINAL_BOARD_MAX_TIER_SIZE),
  "no tier exceeds the max size: " + s,
);
assert.ok(finalBoardTierBreaks(denseWithGap).includes(17), "splits at the biggest drop");

// 3) Split pieces are never smaller than 3 players (hard 2.5+ breaks can still be smaller).
assert.ok(
  sizes(dense).every(n => n >= 3),
  "split tiers keep at least 3 players: " + sizes(dense),
);

// 4) Small boards and empty boards are handled.
assert.deepEqual(finalBoardTierBreaks([]), []);
assert.deepEqual(sizes([70, 69.5, 69]), [3]);

console.log("final-board tier tests passed");

// 5) The handcuff bonus names the roster player(s) behind it.
import { buildFinalBoardRows } from "../lib/final-board.ts";
{
  const roster = {
    startingCoverage: [{ slot: "RB", name: "Atlanta Falcons", team: "" }],
    benchCoverage: [{ slot: "Bench", name: "Detroit Lions", team: "" }],
    starters: [
      { slot: "RB", name: "Bijan Robinson", team: "Atlanta Falcons" },
      { slot: "FLEX", name: "Drake London", team: "Atlanta Falcons" },
    ],
    benchPlayers: [{ slot: "WR", name: "Jameson Williams", team: "Detroit Lions" }],
    players: [
      { name: "Bijan Robinson", position: "RB" },
      { name: "Drake London", position: "WR" },
      { name: "Jameson Williams", position: "WR" },
    ],
  };
  const grade = (id, position, draftTeam) => ({
    id,
    name: "P" + id,
    position,
    college: "",
    draft_class: 2027,
    scoutingGrade: 80,
    preDraftGrade: 80,
    finalGrade: null,
    authoritativeGrade: 80,
    draftTeam,
  });
  const rows = buildFinalBoardRows(
    [grade(1, "RB", "Atlanta Falcons"), grade(2, "WR", "Detroit Lions"), grade(3, "TE", "Chicago Bears")],
    { tePremium: false },
    roster,
    undefined,
  );
  const by = Object.fromEntries(rows.map(r => [r.id, r]));
  assert.deepEqual(by[1].handcuffPlayers, ["Bijan Robinson"], "starter at the same position only");
  assert.deepEqual(by[2].handcuffPlayers, ["Jameson Williams"], "bench coverage names bench player");
  assert.deepEqual(by[3].handcuffPlayers, [], "no bonus, no names");
  console.log("final-board handcuff name tests passed");
}
