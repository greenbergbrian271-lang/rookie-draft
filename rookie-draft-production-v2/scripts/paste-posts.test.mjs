// Pasted X posts: splitting them up, finding players, and making the same calls as the automatic checks. Players are made up.
import assert from "node:assert/strict";
import { readPastedPosts, splitPosts } from "../lib/draft-declarations-paste.ts";

const p = (id, name, position, college) => ({ id, name, position, college });
const PLAYERS = [
  p(1, "Marcus Testwell", "WR", "Army"),
  p(2, "Dante Fixture Jr.", "RB", "Navy"),
  p(3, "CJ Mockridge", "QB", "Texas Tech"),
  p(4, "Owen Sampleton", "TE", "Air Force"),
];
const read = text => {
  const r = readPastedPosts(text, PLAYERS);
  return Object.fromEntries(r.findings.map(f => [f.playerId, f]));
};
const call = (text, id) => [read(text)[id]?.decision, read(text)[id]?.confidence];

assert.deepEqual(call("NEWS: Army WR Marcus Testwell has declared for the 2027 NFL Draft.", 1), ["DECLARED", "High"]);
assert.deepEqual(call("Navy RB Dante Fixture is returning to school for his senior year", 2), ["RETURNING", "High"]);
// Initials written either way, and the news in the sentence after his name.
assert.deepEqual(call("Texas Tech QB C.J. Mockridge just told ESPN.\n\nHe's returning for another season.", 3), [
  "RETURNING",
  "Medium",
]);
// The period in "Jr." doesn't end the sentence.
assert.deepEqual(call("Navy RB Dante Fixture Jr. has declared for the 2027 NFL Draft", 2), ["DECLARED", "High"]);
// The portal is Returning, never Declared.
const portal = read("Air Force TE Owen Sampleton plans to enter the @TransferPortal, he tells @On3sports")[4];
assert.equal(portal.decision, "RETURNING");
assert.match(portal.summary, /portal/i);
// Named, but no clear call: left for him.
assert.deepEqual(call("Marcus Testwell had 140 yards and two scores for Army.", 1), ["UNDECIDED", "None"]);
// First names alone never match.
assert.deepEqual(read("Marcus is declaring for the NFL Draft"), {});

// Several posts copied from a profile, with headings and a link.
const feed = `Pete Example
@PeteExample
·
Dec 28
Army WR Marcus Testwell is entering the 2027 NFL Draft, he tells ESPN.
https://x.com/PeteExample/status/1234567890?s=20
Hayes Sample
@HayesSample
·
3h
BREAKING: Navy RB Dante Fixture Jr. will return to school.

He ran for 1,100 yards.`;
assert.equal(splitPosts(feed).length, 2);
const f = read(feed);
assert.equal(f[1].decision, "DECLARED");
assert.deepEqual(
  [f[1].evidence[0].outlet, f[1].evidence[0].url],
  ["@PeteExample on X", "https://x.com/PeteExample/status/1234567890"],
);
assert.equal(f[2].decision, "RETURNING");
assert.equal(f[2].evidence[0].outlet, "@HayesSample on X");

// One post about two players keeps their calls apart.
const two = read("Army's Marcus Testwell declared for the NFL Draft.\nNavy's Dante Fixture is returning to school.");
assert.deepEqual([two[1].decision, two[2].decision], ["DECLARED", "RETURNING"]);
// Posts that disagree go back to him with both shown.
const clash = read("Marcus Testwell declares for the NFL Draft\n\n\nMarcus Testwell is returning to school at Army")[1];
assert.equal(clash.decision, "UNDECIDED");
assert.equal(clash.evidence.length, 2);
// A link on its own has no text to read.
assert.equal(readPastedPosts("https://x.com/PeteExample/status/1234567890", PLAYERS).posts, 0);
console.log("Pasted post tests passed");
