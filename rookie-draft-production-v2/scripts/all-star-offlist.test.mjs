// Unit tests for reading bowl invite tables and the off-list rule.
import assert from "node:assert/strict";
import { isXLoginPage } from "../lib/all-star-games.ts";
import {
  DEFAULT_OFFLIST_POLICY,
  displayName,
  parseInvitePosts,
  parseInviteTables,
  parseTrackerPage,
  headlineAccepts,
  sameInvitee,
  planInvite,
  readPolicies,
  skillPosition,
} from "../lib/all-star-offlist.ts";

// Same layout as shrinersbowl.com/roster/: heading, then logo | College | First Name | Last Name | Position.
const tr = c => "<tr><td><img src='x.png'></td>" + c.map(x => `<td>${x}</td>`).join("") + "</tr>";
const shrine = `<p>all-time roster going back to 1925</p><h2>2027 Team Rosters</h2><h3>Player Acceptances</h3><table><thead><tr><th></th><th>College</th><th>First Name</th><th>Last Name</th><th>Position</th></tr></thead><tbody>${[
  ["SMU", "Kevin", "Jennings", "QB"],
  ["UAB", "Marlin", "Dean", "EDGE"],
  ["Youngstown State", "Beau", "Brungard", "OW"],
  ["Rhode Island", "Marquis", "Buchanan", "WR"],
  ["Arizona", "Jay&#8217;Vion", "Cole", "CB"],
]
  .map(tr)
  .join("")}</tbody></table>`;
const rows = parseInviteTables(shrine, 2027);
assert.deepEqual(
  rows.map(r => [r.name, r.college, r.position]),
  [
    ["Kevin Jennings", "SMU", "QB"],
    ["Marlin Dean", "UAB", ""],
    ["Beau Brungard", "Youngstown State", "?"],
    ["Marquis Buchanan", "Rhode Island", "WR"],
    ["Jay'Vion Cole", "Arizona", ""],
  ],
);

// Last year's table never counts, even on a page that also mentions 2027.
assert.equal(parseInviteTables(shrine.replace("2027 Team", "2026 Team"), 2027).length, 0);
assert.equal(parseInviteTables("<h1>2027</h1>" + shrine.replace("2027 Team", "2026 Team"), 2027).length, 0);

// Senior Bowl: capitals, "Pos", extra blank columns, different school spelling. Also the markdown a text reader returns.
const senior = parseInviteTables(
  "# 2027 Accepted Invites\n| Logo | School | First Name | Last Name | Weight | Pos |\n| --- | --- | --- | --- | --- | --- |\n| ![](a.png) | Brigham Young | TERRANCE | CARTER JR |  | TE |\n| | Virginia | MCKALE | BOLEY | | OL |",
  2027,
);
assert.deepEqual(
  senior.map(r => [r.name, r.college, r.position]),
  [
    ["Terrance Carter Jr", "BYU", "TE"],
    ["McKale Boley", "Virginia", ""],
  ],
);
assert.equal(displayName("TJ DOTTERY"), "TJ Dottery");
assert.equal(displayName("ISAIAH SATEGNA III"), "Isaiah Sategna III");
assert.equal(skillPosition("WR/KR"), "WR");
assert.equal(skillPosition("DB/S"), "");
assert.equal(skillPosition("ER"), "");
assert.equal(skillPosition("PT"), "");

// X posts.
const posts = parseInvitePosts(
  "Invitation Accepted [@GoJacksFB](https://x.com/GoJacksFB) QB Chase Mason ([@Chase_Mason11](https://x.com/Chase_Mason11)) is locked in. Officially Accepted! QB Jayden Maiava from USC is headed to the 2027 Panini Senior Bowl",
);
assert.deepEqual(
  posts.map(r => [r.name, r.college]),
  [
    ["Chase Mason", ""],
    ["Jayden Maiava", "USC"],
  ],
);

const P = (id, name, position, college, draft_class = 2027) => ({ id, name, position, college, draft_class });
const players = [
  P(1, "Kevin Jennings", "QB", "SMU"),
  P(2, "Beau Brungard", "QB", "Youngstown State"),
  P(3, "James Jones", "RB", "New Mexico State"),
  P(4, "Nico Late", "QB", "UCLA", 2028),
  P(5, "Terrance Carter Jr.", "TE", "Texas Tech"),
  P(6, "Emmanuel Smith", "WR", "Iowa"),
];
const plan = (row, policy = "ADD", archived = []) =>
  planInvite({ rawPosition: row.position, via: "website", ...row }, { draftClass: 2027, policy, players, archived });
assert.equal(plan(rows[0]).status, "ON_LIST");
assert.equal(plan(rows[2]).playerId, 2, "a mislabelled position still matches someone on the list");
assert.equal(plan(rows[1]).status, "IGNORE");
assert.equal(plan(rows[3], "ADD").status, "ADD");
assert.equal(plan(rows[3], "SKIP").status, "SKIP");
assert.equal(plan({ ...rows[3], via: "twitter" }).status, "REVIEW", "X alone never adds a player");
assert.equal(
  plan(rows[3], "ADD", [{ player_name: "Marquis Buchanan", college: "Rhode Island" }]).status,
  "REVIEW",
  "archived players are not re-added",
);
assert.equal(
  plan({ name: "James Jones", college: "Duke", position: "" }).status,
  "IGNORE",
  "a defender with the same name is someone else",
);
assert.equal(plan({ name: "Nico Late", college: "UCLA", position: "QB" }).status, "REVIEW");
assert.equal(plan({ name: "Terrance Carter", college: "Texas Tech", position: "TE" }).playerId, 5);
assert.equal(
  plan({ name: "Manny Smith", college: "Iowa", position: "WR" }).playerId,
  6,
  "nicknames go to review, not a duplicate",
);
assert.equal(plan({ name: "New Guy", college: "Iowa", position: "?" }).status, "REVIEW");

assert.deepEqual(DEFAULT_OFFLIST_POLICY, {
  "senior-bowl": "ADD",
  "shrine-bowl": "ADD",
  "hula-bowl": "SKIP",
  "american-bowl": "SKIP",
});
assert.equal(readPolicies('{"hula-bowl":"ADD"}')["hula-bowl"], "ADD");
assert.equal(readPolicies("broken")["senior-bowl"], "ADD");
// Invite trackers: a table, or one line per player.
const dc = parseTrackerPage(
  "<title>2027 Hula Bowl Invites</title><h2>2027 Hula Bowl Invites</h2><table><tr><td>Pos.</td><td>Name</td><td>School</td></tr><tr><td>RB</td><td>Kenji Christian</td><td>UConn</td></tr><tr><td>OT</td><td>Tristan Bounds</td><td>Arizona</td></tr></table>",
  2027,
);
assert.deepEqual(
  dc.map(r => [r.name, r.college, r.position, r.via]),
  [
    ["Kenji Christian", "UConn", "RB", "tracker"],
    ["Tristan Bounds", "Arizona", "", "tracker"],
  ],
);
const aafHtml =
  "<title>Hula Bowl 2027 Invite Tracker</title><p>Dec 12, 2026</p><h5>POSITION | PLAYER | YEAR</h5><ul><li><p>RB <a href='x'>Gavin Sawchuk</a>, Northwestern, rSr, 5110, 200, 4.50e</p></li><li><p>WR Easton Messer, FAU, rS,r, 5086, 192, 4.45e</p></li></ul><p>A Story, With Commas, no size</p>";
assert.deepEqual(
  parseTrackerPage(aafHtml, 2027).map(r => [r.name, r.college, r.position]),
  [
    ["Gavin Sawchuk", "Northwestern", "RB"],
    ["Easton Messer", "Florida Atlantic", "WR"],
  ],
);
assert.equal(parseTrackerPage(aafHtml.replace("2027", "2026"), 2027).length, 0, "last year's tracker never counts");
assert.ok(
  sameInvitee(
    { name: "Caden Veltkamp", position: "QB", college: "FAU" },
    { name: "Caden Veltcamp", position: "QB", college: "Florida Atlantic" },
  ),
);

// News headlines.
const te = { name: "Gabe Burkle", position: "TE" };
assert.ok(headlineAccepts("Penn State TE Gabe Burkle Accepts Invite to American Bowl", "American Bowl", te));
assert.ok(!headlineAccepts("Penn State TE Gabe Burkle Accepts Invite to American Bowl", "Hula Bowl", te));
assert.ok(!headlineAccepts("TE Gabe Burkle accepts Navy All-American Bowl invite", "American Bowl", te));
assert.ok(!headlineAccepts("Should Gabe Burkle accept an American Bowl invite?", "American Bowl", te));
assert.ok(
  !headlineAccepts("LB James Jones accepts Hula Bowl invite", "Hula Bowl", { name: "James Jones", position: "RB" }),
);

// X's sign-in page is not a successful read.
assert.ok(isXLoginPage("## Log in or sign up for X See what's happening"));
assert.ok(!isXLoginPage("Log in or sign up for X [14h](https://x.com/Hula_Bowl/status/213) Welcome to Hula Bowl!!!"));
console.log("All-star off-list tests passed");
