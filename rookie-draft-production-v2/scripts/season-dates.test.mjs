// Season dates, and the Provisional tag's rules.
import assert from "node:assert/strict";
import {
  cfbSeasonStart,
  cfbSeasonThursdays,
  dateKey,
  footballSeasonYear,
  inNflSeason,
  nflSeasonStart,
  weeksSince,
} from "../lib/season-dates.ts";
import { provisionalNote } from "../lib/final-board.ts";

// 2026 matches the dates that used to be typed in by hand.
assert.equal(dateKey(nflSeasonStart(2026)), "20260909");
assert.equal(dateKey(cfbSeasonStart(2026)), "20260826");
assert.equal(cfbSeasonThursdays(2026).first.toISOString(), "2026-08-27T16:00:00.000Z");
assert.equal(cfbSeasonThursdays(2026).last.toISOString(), "2026-12-17T16:00:00.000Z");
// Later years move with Labor Day, and always start on a Wednesday.
assert.equal(dateKey(nflSeasonStart(2027)), "20270908");
assert.equal(dateKey(cfbSeasonStart(2027)), "20270825");
for (let y = 2020; y < 2045; y++)
  for (const d of [nflSeasonStart(y), cfbSeasonStart(y)]) assert.equal(d.getDay(), 3, String(d));

// January and February still belong to the season that is finishing.
assert.equal(footballSeasonYear(new Date(2027, 0, 3)), 2026);
assert.equal(footballSeasonYear(new Date(2027, 2, 1)), 2027);
assert.equal(footballSeasonYear(new Date(2027, 7, 20)), 2027);
assert.equal(weeksSince(nflSeasonStart(2026), new Date(2027, 0, 3), 25), 16);
assert.equal(weeksSince(nflSeasonStart(2027), new Date(2027, 2, 1), 25), 0);
assert.ok(inNflSeason("20270103") && inNflSeason("20270214") && inNflSeason("20270909") && inNflSeason("20260909"));
assert.ok(!inNflSeason("20270821") && !inNflSeason("20260908"));

// Provisional: only while no game is logged, and it says what is missing.
assert.equal(provisionalNote({ position: "WR", scoutingGradeOrigin: "FILM", hasFilmGrade: true }), null);
assert.equal(provisionalNote({ position: "WR", scoutingGradeOrigin: "MISSING" }), null);
assert.match(
  provisionalNote({ position: "WR", scoutingGradeOrigin: "NO_GAMES_MODEL_FALLBACK", hasFilmGrade: false }),
  /Production and Analytical.*enter film grades/,
);
assert.match(
  provisionalNote({ position: "QB", scoutingGradeOrigin: "NO_GAMES_QB_ANALYTICAL", hasFilmGrade: true }),
  /Analytical Grade.*log a game/,
);
console.log("Season date and Provisional tag tests passed");
