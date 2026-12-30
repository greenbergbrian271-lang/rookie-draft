// Unit tests for the KTC value feed, draft slot owners, and the free news search.
import assert from "node:assert/strict";
import { parseKtcFeed, standardFromTePlus, tePremiumValue } from "../lib/ktc-feed.ts";
import { noRookieDraft, projectedOrder, showsProjection, slotOwner, withSlotOwners } from "../lib/draft-slots.ts";
import {
  callFor,
  classifyHeadline,
  callNow,
  headlineNames,
  judgeNews,
  judgeReversal,
  parseNewsFeed,
} from "../lib/draft-declarations-news.ts";

// --- KTC feed ---
const now = Date.parse("2026-12-16T12:00:00Z"),
  today = "2026-12-16T08:00:00Z";
const filler = Array.from({ length: 220 }, (_, i) => ({
  full_name: "Filler Player" + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)),
  position: "WR",
  sf_trade_value: 1000 - i,
  date: today,
}));
const feed = [
  { full_name: "Marvin Harrison", position: "WR", team: "ARI", sf_trade_value: 5000, date: today },
  { full_name: "Brock Bowers", position: "TE", team: "LV", sf_trade_value: 8000, date: today },
  { full_name: "New Tightend", position: "TE", sf_trade_value: 4000, date: today },
  { full_name: "Chig Okonkwo", position: "TE", sf_trade_value: 2700, date: today },
  { full_name: "Zonovan Knight", position: "RB", sf_trade_value: 1700, date: today },
  { full_name: "Gabe Davis", position: "WR", sf_trade_value: 550, date: today },
  { full_name: "Derius Davis", position: "WR", sf_trade_value: 440, date: today },
  { full_name: "2027 Mid 1st", position: "PI", sf_trade_value: 5510, date: today },
  { full_name: "2026 Pick 2.07", position: "PI", sf_trade_value: 0, date: null },
  { full_name: "Retired Guy", position: "RB", sf_trade_value: 900, date: "2026-02-17T00:00:00Z" },
  ...filler,
];
const reference = {
  fetchedAt: "2026-11-23T00:00:00Z",
  source: "KeepTradeCut",
  players: [
    {
      name: "Marvin Harrison Jr.",
      position: "WR",
      team: "ARI",
      value: 5100,
      tepValue: 5100,
      ktcId: 7,
      slug: "marvin-harrison-jr-7",
    },
    { name: "Brock Bowers", position: "TE", team: "LV", value: 8000, tepValue: 8800 },
    { name: "Chigoziem Okonkwo", position: "TE", value: 3000, tepValue: 3300 },
    { name: "Bam Knight", position: "RB", value: 1840, tepValue: 1840 },
    { name: "Gabriel Davis", position: "WR", value: 637, tepValue: 637 },
  ],
};
const players = parseKtcFeed(feed, reference, now),
  by = n => players.find(p => p.name === n);
assert.deepEqual(
  [by("Marvin Harrison Jr.").value, by("Marvin Harrison Jr.").slug],
  [5000, "marvin-harrison-jr-7"],
  "keeps KTC's name so history stays continuous",
);
assert.equal(by("Marvin Harrison Jr.").tepValue, 5000, "only tight ends get the premium");
// Real Nov 16 pairs that are not curve points: [standard, TE+, TE++].
for (const [std, plus, pp] of [
  [4986, 5576, 6108],
  [2800, 3214, 3547],
  [1263, 1634, 1857],
  [5225, 5804, 6355],
  [534, 877, 1047],
]) {
  assert.ok(Math.abs(tePremiumValue(std) / pp - 1) < 0.01, "TE++ for " + std + " = " + tePremiumValue(std));
  assert.ok(
    Math.abs(standardFromTePlus(plus) / std - 1) < 0.015,
    "standard from " + plus + " = " + standardFromTePlus(plus),
  );
}
assert.equal(tePremiumValue(9500), 9999);
assert.ok(
  by("Chigoziem Okonkwo") && by("Bam Knight") && by("Gabriel Davis") && by("Derius Davis"),
  "nicknames resolve to KTC's name",
);
assert.equal(by("2027 Mid 1st").position, "RDP");
assert.equal(by("Retired Guy"), undefined);
assert.equal(by("2026 Pick 2.07"), undefined);
assert.throws(() => parseKtcFeed(feed, reference, now + 10 * 86400000), /hasn't updated since 2026-12-16/);
assert.throws(() => parseKtcFeed(feed.slice(0, 20), reference, now), /only had/);

// --- Draft slots (One League, 2026: Sleeper's list endpoint has no slot_to_roster_id) ---
const listed = { draft_id: "1", draft_order: { u1: 1 }, slot_to_roster_id: null, season: "2026", status: "complete" };
const full = await withSlotOwners(listed, async () => ({ slot_to_roster_id: { 1: 8, 2: 1 }, draft_order: { u1: 1 } }));
assert.equal(slotOwner(full, [], 1), 8);
assert.equal(slotOwner(full, [], 2), 1);
assert.equal(
  slotOwner(
    await withSlotOwners(listed, async () => {
      throw new Error("down");
    }),
    [{ roster_id: 5, owner_id: "u1" }],
    1,
  ),
  5,
  "falls back to draft_order",
);
const team = (roster_id, wins, losses, fpts) => ({ roster_id, settings: { wins, losses, fpts } });
assert.deepEqual(
  projectedOrder([team(1, 9, 5, 10), team(2, 3, 11, 10), team(3, 6, 8, 20), team(4, 6, 8, 10)]).map(x => x.rosterId),
  [2, 4, 3, 1],
);
assert.equal(showsProjection(listed, { season: "2026" }), true);
assert.equal(showsProjection({ season: "2027", status: "pre_draft" }, { season: "2027" }), false);

const restarted = { season: "2026", status: "pre_draft" };
assert.equal(
  showsProjection(restarted, { season: "2026" }, "drew-ross"),
  true,
  "D+R held no 2026 draft, so it shows the 2027 projection",
);
assert.equal(showsProjection(restarted, { season: "2026" }, "one-league"), false);
assert.equal(
  showsProjection({ season: "2027", status: "pre_draft" }, { season: "2027" }, "drew-ross"),
  false,
  "D+R's real 2027 draft takes over once the league rolls over",
);
assert.equal(noRookieDraft("drew-ross", 2025), null);

// --- Headlines ---
const cases = {
  RETURNING: [
    "Keshaun Singleton returning to Auburn for one final season",
    "Auburn re-signs leading receiver Keshaun Singleton",
    "Auburn football keeps leading receiver Keshaun Singleton for 2027 season",
    "Auburn brings back Keshaun Singleton, Eric Winters for 2027",
    "Kansas State QB Avery Johnson plans to enter the transfer portal",
    "Jayden Maiava forgoes NFL Draft, will return to USC",
    "Arch Manning will not enter 2027 NFL Draft",
  ],
  DECLARED: [
    "Ohio State WR Jeremiah Smith declares for 2027 NFL Draft",
    "LSU TE Trey'Dez Green declaring for NFL draft",
    "Texas A&M RB to enter 2027 NFL Draft",
    "Clemson's T.J. Moore forgoes senior season, turns pro",
  ],
  null: [
    "What does Keshaun Singleton’s return mean for Auburn in 2027?",
    "Auburn MUST Do Whatever It Takes to Keep Keshaun Singleton",
    "Keshaun Singleton 2028 NFL Mock Draft Profile",
    "Auburn Star WR Keshaun Singleton Makes Decision for 2027 Season",
    "Nick Singleton returns to practice ahead of bowl game",
    "Ryan Williams returning to lineup vs. Georgia",
    "Should Dante Moore declare for the NFL Draft",
    "Alabama looks to portal after WR Ryan Williams expected to declare for draft",
    "Why Carson Beck could enter the NFL Draft",
  ],
};
for (const [want, titles] of Object.entries(cases))
  for (const t of titles) assert.equal(String(classifyHeadline(t)), want, t);
// Real headlines from Dec 2026 that the first version got wrong.
for (const [name, t] of [
  ["Arch Manning", "Arch Manning Loses the Sling, Keeps Focus on CFP Amid NFL Questions"],
  ["CJ Carr", "Notre Dame QB CJ Carr’s best career move: 2027 NFL Draft vs. 2 transfer portal destinations"],
  ["Josh Hoover", "Indiana quarterback Josh Hoover discusses returning to starting spot for win over Purdue"],
  ["Byrum Brown", "Byrum Brown's Agent Hints at Possible 6th Year, Return to Auburn in 2027"],
  ["Marcel Reed", "What Marcel Reed said after report claimed Texas A&M QB is headed to transfer portal"],
  ["Gunner Stockton", "'He's a throwback player': Gunner Stockton gives his all to help Georgia keep SEC crown"],
  ["Gunner Stockton", "Gunner Stockton Returns to the Stage That Changed His Georgia Career"],
  ["Dylan Raiola", "Dante Moore returning to Oregon: What it means for Ducks, Dylan Raiola and 2027 NFL Draft"],
  ["Dylan Raiola", "Dante Moore returning to Oregon: Ducks, Dylan Raiola react"],
  [
    "Jeremiah Smith",
    "Jeremiah Smith Keeps Door Open for Ohio State Return at Heisman Trophy Ceremony amid NFL Draft Buzz",
  ],
  [
    "DeSean Bishop",
    "Vols insider shares the latest on whether running back DeSean Bishop will return to Tennessee in 2027",
  ],
  ["Gio Lopez", "Gio Lopez's transfer to Wake Forest from Bill Belichick's UNC pays off"],
  ["Dylan Riley", "Mountaintop View 12-11-26: Dylan Riley, Wyoming Football, SDSU Transfer Portal, Maddux Madsen"],
])
  assert.equal(callFor(t, name).call, null, t);
for (const [name, t] of [
  ["Devon Dampier", "Devon Dampier announces return for 2027 season, does not declare for NFL Draft"],
  ["Devon Dampier", "Utah QB Devon Dampier announces return: Heisman runner-up coming back to Utes in 2027"],
  ["Cutter Boley", "BREAKING: ASU QB Cutter Boley Enters The Transfer Portal, Not in Attendance at ASU Bowl Practices"],
  ["Sedrick Alexander", "Vanderbilt Running Back Sedrick Alexander Announces Transfer Portal Plans"],
  ["Jeremiah McClellan", "Oregon WR Jeremiah McClellan confirms return for 2027 season"],
  ["Dorian Thomas", "Cal Football TE Dorian Thomas Intends to Enter Transfer Portal"],
])
  assert.equal(callFor(t, name).call, "RETURNING", t);
assert.deepEqual(
  callFor("Carnell Tate declares for NFL Draft, joining Jeremiah Smith", "Jeremiah Smith"),
  { call: "DECLARED", direct: false },
  "someone else declared: never saved automatically",
);
assert.equal(headlineNames("Auburn re-signs Keshaun Singleton for 2027", "Keshaun Singleton"), true);
assert.equal(headlineNames("Mark Fletcher Jr. returning to Miami", "Mark Fletcher Jr."), true);
assert.equal(headlineNames("Singleton returning to Auburn", "Keshaun Singleton"), false);

const item = (title, host, date = "2026-12-13") => ({
  title,
  outlet: host,
  host,
  url: "https://news.google.com/x",
  date,
});
const opts = {
  trusted: h => ["on3.com", "247sports.com"].includes(h),
  namesSchool: t => /ohio state/i.test(t),
  since: "2026-11-15",
};
const judge = (...items) => judgeNews(items, "Jeremiah Smith", opts);
const says = "Ohio State WR Jeremiah Smith declares for NFL Draft";
assert.equal(judge(item(says, "on3.com"), item(says, "247sports.com")).confidence, "High");
assert.equal(judge(item(says, "on3.com")).confidence, "Medium");
assert.equal(
  judge(item("Jeremiah Smith declares for NFL Draft", "on3.com")).confidence,
  "Low",
  "no school named: review",
);
assert.equal(judge(item(says, "randomblog.com")), null);
assert.equal(judge(item(says, "on3.com", "2025-12-20")), null, "last cycle's news never counts");
const split = judge(
  item(says, "on3.com", "2026-12-20"),
  item("Jeremiah Smith returning to Ohio State for 2027", "247sports.com", "2026-12-10"),
);
assert.deepEqual([split.decision, split.confidence], ["DECLARED", "Low"]);

// --- Re-check of Returning players: changes of mind ---
for (const [want, t] of [
  ["DECLARED", "Kansas State QB Avery Johnson declares for 2027 NFL Draft after entering transfer portal"],
  ["DECLARED", "After entering transfer portal, Avery Johnson declares for NFL Draft"],
  ["DECLARED", "Avery Johnson withdraws from portal, enters NFL Draft"],
  ["DECLARED", "Avery Johnson changes mind, declares for NFL Draft instead of returning to Kansas State"],
  ["RETURNING", "Avery Johnson returning to Kansas State after declaring for NFL Draft"],
  ["RETURNING", "Avery Johnson returning to Kansas State instead of entering NFL Draft"],
  ["RETURNING", "Avery Johnson plans to enter the transfer portal"],
  ["null", "Should Avery Johnson declare for the NFL Draft after entering the portal?"],
  ["null", "Avery Johnson expected to declare for NFL Draft"],
])
  assert.equal(String(callNow(t, "Avery Johnson").call), want, t);
const recheck = (markedOn, ...items) => judgeReversal(items, "Jeremiah Smith", { ...opts, markedOn });
const stays = "Jeremiah Smith returning to Ohio State for 2027";
assert.equal(recheck("2026-12-11", item(stays, "on3.com", "2026-12-10")), null, "still returning: no change");
assert.equal(
  recheck("2026-12-11", item(stays, "on3.com", "2026-12-10"), item(says, "on3.com", "2026-12-20")).confidence,
  "Medium",
  "the old return headline doesn't count against a change of mind",
);
assert.equal(
  recheck("2026-12-11", item(says, "on3.com", "2026-12-20"), item(says, "247sports.com", "2026-12-20")).confidence,
  "High",
);
assert.equal(
  recheck("2026-12-11", item(says, "on3.com", "2026-12-05"), item(stays, "on3.com", "2026-12-10")),
  null,
  "declared, came back, then marked Returning: settled",
);
assert.equal(
  recheck("2026-12-11", item(says, "on3.com", "2026-12-05")).confidence,
  "Low",
  "declare headline older than the Returning call",
);
assert.equal(
  recheck("2026-12-11", item(says, "on3.com", "2026-12-20"), item(stays, "on3.com", "2026-12-21")).confidence,
  "Low",
  "a later headline disagrees",
);
assert.equal(recheck("2026-12-11", item(says, "randomblog.com", "2026-12-20")), null);

const xml = `<rss><channel><item><title>Auburn&apos;s A &amp; B - On3</title><link>https://news.google.com/rss/articles/1</link><pubDate>Sun, 13 Dec 2026 19:01:46 GMT</pubDate><source url="https://www.on3.com">On3</source></item></channel></rss>`;
assert.deepEqual(parseNewsFeed(xml), [
  {
    title: "Auburn's A & B",
    outlet: "On3",
    host: "on3.com",
    url: "https://news.google.com/rss/articles/1",
    date: "2026-12-13",
  },
]);
console.log("Feed tests passed");

// An offer to come back is a rumor, not his decision.
{
  const { callFor: call } = await import("../lib/draft-declarations-news.ts");
  assert.equal(
    call(
      "Ex-star says Example State is putting together a historic offer for Jordan Testman to return",
      "Jordan Testman",
    ).call,
    null,
  );
}
