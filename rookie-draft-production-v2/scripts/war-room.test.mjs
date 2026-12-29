// The War Room used to be a standalone page. These results were recorded by running that page's own code, so the rebuilt
// version has to reproduce every score, match count and unit grade exactly.
import assert from "node:assert/strict";
import fs from "node:fs";
import { DEFAULT_WEIGHTS, ENVIRONMENTS, TEAMS } from "../lib/war-room/data.ts";
import { buildModel, capitalAt, latestGradedSeason, mergeWeights, roundFor } from "../lib/war-room/model.ts";
const golden = JSON.parse(fs.readFileSync(new URL("./fixtures/war-room-golden.json", import.meta.url), "utf8"));
const scores = m =>
  Object.fromEntries(TEAMS.map(t => [t, ["QB", "RB", "WR", "TE"].map(p => +m.env[t][p].score.toFixed(6))]));
assert.deepEqual(scores(buildModel({})), golden.base, "built-in grades");
const graded = buildModel({ rows: golden.rows });
assert.deepEqual(scores(graded), golden.graded, "imported grades");
assert.deepEqual([graded.matched, graded.total, graded.unmatched], [golden.matched, golden.total, golden.unmatched]);
for (const t of TEAMS) {
  const d = graded.depth[t],
    u = [d.summary.weapons, d.summary.rb, d.summary.wr, d.summary.te, d.overallPassBlock, d.overallRunBlock];
  u.forEach((v, i) => assert.ok(Math.abs(v - golden.units[t][i]) < 1e-9, t + " unit " + i));
}
// The original counted a blank grade as 0, sinking the whole team. A blank now keeps the built-in grade.
const blank = buildModel({
  rows: [{ playerName: "Trent Williams", teamName: "SF", position: "T", passBlock: 80, runBlock: null }],
});
assert.deepEqual(blank.depth["49ers"].ol[0], ["LT", "Trent Williams", 80, 92.8]);
const weights = mergeWeights({ QB: { quality: 0.4 } });
assert.deepEqual(scores(buildModel({ rows: golden.rows, weights })), golden.reweighted, "edited weights");
assert.equal(DEFAULT_WEIGHTS.QB.quality, 0.225, "editing never changes the defaults");
const manual = buildModel({ manual: { Bills: { quality: 0, security: 10, rookiePlaytime: true } } });
assert.deepEqual(
  [manual.env.Bills.QB.quality, manual.env.Bills.QB.security, manual.env.Bills.QB.rookiePlaytime],
  [0, 10, true],
);
assert.equal(ENVIRONMENTS.Bills.QB.rookiePlaytime, false);
assert.equal(capitalAt(1, "QB"), 10);
assert.equal(capitalAt(999, "QB"), 0);
assert.deepEqual([32, 33, 100, 101, 220, 221].map(roundFor), [1, 2, 3, 4, 6, 7]);
assert.equal(latestGradedSeason(new Date(2027, 0, 10)), 2025);
assert.equal(latestGradedSeason(new Date(2027, 1, 10)), 2026);
console.log("War Room parity tests passed");
