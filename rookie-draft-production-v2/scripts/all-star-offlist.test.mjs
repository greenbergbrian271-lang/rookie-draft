// Unit tests for reading bowl invite tables and the off-list rule.
import assert from "node:assert/strict";
import {DEFAULT_OFFLIST_POLICY,displayName,parseInvitePosts,parseInviteTables,planInvite,readPolicies,skillPosition} from "../lib/all-star-offlist.ts";

// Same layout as shrinersbowl.com/roster/: heading, then logo | College | First Name | Last Name | Position.
const tr=c=>"<tr><td><img src='x.png'></td>"+c.map(x=>`<td>${x}</td>`).join("")+"</tr>";
const shrine=`<p>all-time roster going back to 1925</p><h2>2027 Team Rosters</h2><h3>Player Acceptances</h3><table><thead><tr><th></th><th>College</th><th>First Name</th><th>Last Name</th><th>Position</th></tr></thead><tbody>${[
  ["SMU","Kevin","Jennings","QB"],["UAB","Marlin","Dean","EDGE"],["Youngstown State","Beau","Brungard","OW"],["Rhode Island","Marquis","Buchanan","WR"],["Arizona","Jay&#8217;Vion","Cole","CB"]
].map(tr).join("")}</tbody></table>`;
const rows=parseInviteTables(shrine,2027);
assert.deepEqual(rows.map(r=>[r.name,r.college,r.position]),[["Kevin Jennings","SMU","QB"],["Marlin Dean","UAB",""],["Beau Brungard","Youngstown State","?"],["Marquis Buchanan","Rhode Island","WR"],["Jay'Vion Cole","Arizona",""]]);

// Last year's table never counts, even on a page that also mentions 2027.
assert.equal(parseInviteTables(shrine.replace("2027 Team","2026 Team"),2027).length,0);
assert.equal(parseInviteTables("<h1>2027</h1>"+shrine.replace("2027 Team","2026 Team"),2027).length,0);

// Senior Bowl: capitals, "Pos", extra blank columns, different school spelling. Also the markdown a text reader returns.
const senior=parseInviteTables("# 2027 Accepted Invites\n| Logo | School | First Name | Last Name | Weight | Pos |\n| --- | --- | --- | --- | --- | --- |\n| ![](a.png) | Brigham Young | TERRANCE | CARTER JR |  | TE |\n| | Virginia | MCKALE | BOLEY | | OL |",2027);
assert.deepEqual(senior.map(r=>[r.name,r.college,r.position]),[["Terrance Carter Jr","BYU","TE"],["McKale Boley","Virginia",""]]);
assert.equal(displayName("TJ DOTTERY"),"TJ Dottery");
assert.equal(displayName("ISAIAH SATEGNA III"),"Isaiah Sategna III");
assert.equal(skillPosition("WR/KR"),"WR");
assert.equal(skillPosition("DB/S"),"");

// X posts.
const posts=parseInvitePosts("Invitation Accepted [@GoJacksFB](https://x.com/GoJacksFB) QB Chase Mason ([@Chase_Mason11](https://x.com/Chase_Mason11)) is locked in. Officially Accepted! QB Jayden Maiava from USC is headed to the 2027 Panini Senior Bowl");
assert.deepEqual(posts.map(r=>[r.name,r.college]),[["Chase Mason",""],["Jayden Maiava","USC"]]);

const P=(id,name,position,college,draft_class=2027)=>({id,name,position,college,draft_class});
const players=[P(1,"Kevin Jennings","QB","SMU"),P(2,"Beau Brungard","QB","Youngstown State"),P(3,"James Jones","RB","New Mexico State"),P(4,"Nico Late","QB","UCLA",2028),P(5,"Terrance Carter Jr.","TE","Texas Tech"),P(6,"Emmanuel Smith","WR","Iowa")];
const plan=(row,policy="ADD",archived=[])=>planInvite({rawPosition:row.position,via:"website",...row},{draftClass:2027,policy,players,archived});
assert.equal(plan(rows[0]).status,"ON_LIST");
assert.equal(plan(rows[2]).playerId,2,"a mislabelled position still matches someone on the list");
assert.equal(plan(rows[1]).status,"IGNORE");
assert.equal(plan(rows[3],"ADD").status,"ADD");
assert.equal(plan(rows[3],"SKIP").status,"SKIP");
assert.equal(plan({...rows[3],via:"twitter"}).status,"REVIEW","X alone never adds a player");
assert.equal(plan(rows[3],"ADD",[{player_name:"Marquis Buchanan",college:"Rhode Island"}]).status,"REVIEW","archived players are not re-added");
assert.equal(plan({name:"James Jones",college:"Duke",position:""}).status,"IGNORE","a defender with the same name is someone else");
assert.equal(plan({name:"Nico Late",college:"UCLA",position:"QB"}).status,"REVIEW");
assert.equal(plan({name:"Terrance Carter",college:"Texas Tech",position:"TE"}).playerId,5);
assert.equal(plan({name:"Manny Smith",college:"Iowa",position:"WR"}).playerId,6,"nicknames go to review, not a duplicate");
assert.equal(plan({name:"New Guy",college:"Iowa",position:"?"}).status,"REVIEW");

assert.deepEqual(DEFAULT_OFFLIST_POLICY,{"senior-bowl":"ADD","shrine-bowl":"ADD","hula-bowl":"SKIP","american-bowl":"SKIP"});
assert.equal(readPolicies('{"hula-bowl":"ADD"}')["hula-bowl"],"ADD");
assert.equal(readPolicies("broken")["senior-bowl"],"ADD");
console.log("All-star off-list tests passed");
