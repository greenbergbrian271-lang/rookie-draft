import assert from "node:assert/strict";
import {
  allSheetPriorReports,
  sheetPriorReportsFor,
  sheetPriorReportsForClass,
} from "../lib/historical-prior-reports.ts";

// 2027 class: 28 players archived from the 2026 workbook's "2027 QBs/RBs/WRs/TEs" tabs.
const into2027 = allSheetPriorReports().filter(r => r.toDraftClass === 2027);
assert.equal(into2027.length, 28);
assert.ok(into2027.every(r => r.fromDraftClass === 2026 && r.sourceSheet.startsWith("2027 ")));

// Went back to school twice: both sheet reports, newest first.
assert.deepEqual(
  sheetPriorReportsFor("Nic Anderson", 2027).map(r => r.fromDraftClass),
  [2026, 2025],
);
// A 2027 report never shows on a 2026 player.
assert.deepEqual(
  sheetPriorReportsFor("Nic Anderson", 2026).map(r => r.fromDraftClass),
  [2025],
);

// Matches by name even after a position change (Feagin RB -> TE) and in later classes (Hasz now 2028).
const players = [
  { id: 212, name: "Kaden Feagin", draft_class: 2027 },
  { id: 209, name: "Luke Hasz", draft_class: 2028 },
];
assert.equal(sheetPriorReportsForClass(players.slice(0, 1), 2027, players).length, 1);
assert.equal(sheetPriorReportsForClass(players.slice(1), 2028, players)[0].fromDraftClass, 2026);

// Two site players who could own the same sheet report: skip rather than guess.
const dupes = [
  { id: 1, name: "Arch Manning", draft_class: 2027 },
  { id: 2, name: "Arch Manning", draft_class: 2028 },
];
assert.equal(sheetPriorReportsForClass(dupes.slice(0, 1), 2027, dupes).length, 0);

console.log("Sheet prior-year lookback checks passed");
