import assert from "node:assert/strict";
import { capDecimals, grade2, num2 } from "../lib/format-number.ts";
// Never more than 2 decimals, and never any added.
for (const [input, want] of [
  [289.0714285714286, "289.07"],
  ["251.35714285714286", "251.36"],
  [94.00000000000003, "94"],
  [260, "260"],
  ["260", "260"],
  [8.5, "8.5"],
  ["62.5714%", "62.57%"],
  ["1,204.5678", "1,204.57"],
  ["6-2", "6-2"],
  ["1.08, Falcons", "1.08, Falcons"],
  ["", ""],
  [null, ""],
  ["-0.001", "0"],
])
  assert.equal(input == null ? capDecimals(input) : capDecimals(input), want, String(input));
assert.equal(num2(102.38946875), "102.39");
assert.equal(num2(92), "92");
assert.equal(num2(null), "—");
assert.equal(grade2(95), "95.00");
assert.equal(grade2(94.3), "94.30");
assert.equal(grade2(102.38946875), "102.39");
assert.equal(grade2(-0.001), "0.00");
assert.equal(grade2(null), "—");
console.log("format-number: ok");
