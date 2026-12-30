// Returning, still watching: when he moves, and which games hold him. Players are made up.
import assert from "node:assert/strict";
import { blockingGames, moveDate, moveIsDue } from "../lib/returning-watch-rules.ts";

assert.equal(moveDate(2027), "2027-02-01");
assert.equal(moveDate(2028), "2028-02-01");
assert.equal(moveIsDue(2027, new Date("2027-02-01T04:59:00Z")), false); // 11:59 PM Jan 31, Eastern
assert.equal(moveIsDue(2027, new Date("2027-02-01T05:01:00Z")), true);
assert.equal(moveIsDue(2027, new Date("2027-04-15T12:00:00Z")), true);

const p = { name: "Marcus Testwell", college: "Iowa" },
  iowa = ["Iowa", "Iowa Hawkeyes"];
const game = (id, away, home, status, extra = {}) => ({
  id,
  title: `${away} vs ${home} - Jan 1, 2027`,
  away_team: away,
  home_team: home,
  notes: "",
  kickoff: "",
  game_status: status,
  ...extra,
});
const held = (games, aliases = iowa) => blockingGames(p, games, aliases).map(g => g.id);

assert.deepEqual(held([game(1, "Iowa", "Notre Dame", "NEED_TO_GRADE")]), [1]);
assert.deepEqual(held([game(2, "Iowa Hawkeyes", "Notre Dame Fighting Irish", "IN_PROGRESS")]), [2]);
assert.deepEqual(held([game(3, "Iowa", "Notre Dame", "COMPLETED")]), []);
// Another school with a similar name doesn't hold him.
assert.deepEqual(
  held([game(4, "Iowa State", "Texas", "NEED_TO_GRADE"), game(5, "Iowa State Cyclones", "Texas", "NEED_TO_GRADE")]),
  [],
);
// Older rows have no status, only the Need to Grade flag.
assert.deepEqual(
  held([game(6, "Iowa", "Ohio", null, { need_to_grade: 1 }), game(7, "Iowa", "Ohio", null, { need_to_grade: 0 })]),
  [6],
);
// Named in a game's notes, such as an all-star game.
assert.deepEqual(
  held([game(8, "National", "American", "NEED_TO_GRADE", { notes: "WR **Marcus Testwell** ran by everyone" })]),
  [8],
);
// Team names saved with the game count too.
assert.deepEqual(
  held([
    game(9, "", "", "NEED_TO_GRADE", {
      title: "Rose Bowl",
      matchup_snapshot: JSON.stringify({ teams: [{ displayName: "Iowa Hawkeyes" }] }),
    }),
  ]),
  [9],
);
// If ESPN's team list can't be read, he waits rather than moving early.
assert.deepEqual(held([game(10, "Iowa Hawkeyes", "Texas", "NEED_TO_GRADE")], null), [10]);
console.log("Returning, still watching tests passed");
