import assert from "node:assert/strict";
import {archetypeFromNflse,findReportsPath,matchPlayers,parseNflseBoard,parseReports,projectionFromRank} from "../lib/nflse.ts";

// Draft projection cutoffs, as Brian set them.
assert.deepEqual([1,5,6,10,11,32,33,100,101,178,179,256,257].map(projectionFromRank),
  ["Top 5","Top 5","Top 10","Top 10","First Round","First Round","Day 2","Day 2","Early Day 3","Early Day 3","Late Day 3","Late Day 3","UDFA"]);
assert.equal(archetypeFromNflse("TE","F-TE"),"Move TE / Big Slot");assert.equal(archetypeFromNflse("TE","Y-TE"),"Blocking TE");
assert.equal(archetypeFromNflse("WR","SLOT WR"),"Slot WR");assert.equal(archetypeFromNflse("RB","RB"),null);

const filler=Array.from({length:120},(_,i)=>({name:"Filler Player"+String.fromCharCode(97+i%26)+String.fromCharCode(97+Math.floor(i/26)),sourcePosition:"RB",school:"Navy",predictiveRank:300+i}));
const extra=[{name:"Sam Same",sourcePosition:"WR",school:"Army",predictiveRank:4,advancedPosition:"X-WR"},{name:"Sam Same",sourcePosition:"WR",school:"Navy",predictiveRank:90,advancedPosition:"Z-WR"},
  {name:"Joe Solo Jr.",sourcePosition:"TE",school:"Army",predictiveRank:40,advancedPosition:"Y-TE"},{name:"Gone Guy",sourcePosition:"WR",school:"Army",predictiveRank:9,inactive:true},
  {name:"No Rank",sourcePosition:"WR",school:"Army",predictiveRank:null},{name:"Edge Man",sourcePosition:"EDGE",school:"Army",predictiveRank:2}];
const board=parseNflseBoard({label:"NFLSE 2027 predictive big board",version:"v",players:[...filler,...extra]});
assert.equal(board.draftClass,2027);assert.equal(board.players.length,123,"inactive, unranked and non-fantasy players are skipped");

const p=(id,name,position,college)=>({id,name,position,college});
const r=matchPlayers([p(1,"Sam Same","WR","Navy"),p(2,"Sam Same","WR","Baylor"),p(3,"Joe Solo","TE","Army"),p(4,"Joe Solo","WR","Army"),p(5,"Not There","QB","Army")],board.players);
assert.deepEqual(r.matches.map(m=>[m.playerId,m.nflse.rank,m.projection,m.archetype]),[[1,90,"Day 2","Z WR"],[3,40,"Day 2","Blocking TE"]]);
assert.deepEqual(r.ambiguous.map(a=>a.player.id),[2],"two players with the same name and no school match are never guessed");
assert.deepEqual(r.unmatched.map(x=>x.id),[4,5],"position must match");

// A short or unlabeled board must be refused, so it can't replace the last good copy.
assert.throws(()=>parseNflseBoard({label:"NFLSE 2027",players:extra}),/ignored/);
assert.throws(()=>parseNflseBoard({label:"Big board",players:filler}),/draft class/);
assert.throws(()=>parseNflseBoard({}),/format/);
// Analyst ranks: raw overall, plus a re-rank among QB/RB/WR/TE only. Unranked stays empty, never 0.
const ranked=parseNflseBoard({label:"NFLSE 2027",players:[...filler,{id:"a",name:"Al Pha",sourcePosition:"WR",predictiveRank:1,trevorRank:4,trevorPositionRank:2,connorRank:null},{id:"b",name:"Be Ta",sourcePosition:"QB",predictiveRank:2,trevorRank:9,trevorPositionRank:1,connorRank:30,nflseRank:12}]}).players;
const by=id=>ranked.find(p=>p.id===id);
assert.deepEqual(by("a").trevor,{overall:4,position:2,fantasy:1});assert.equal(by("a").connor,null);
assert.deepEqual(by("b").trevor,{overall:9,position:1,fantasy:2});assert.deepEqual(by("b").connor,{overall:30,position:null,fantasy:1});assert.equal(by("b").bigBoard.fantasy,1);

// Reports: placeholders count as no report, and only YouTube links are kept.
const reports=parseReports({a:{trevor:"Good player.",connor:"Connor's scouting notes coming soon",sources:[{host:"Trevor",episode:"WR show",date:"Jul 20, 2026",passage:"00:39:05–00:40:46",url:"https://www.youtube.com/watch?v=x&t=1s"},{host:"Trevor",url:"javascript:alert(1)"}]},b:{trevor:"Scouting notes coming soon.",connor:""}});
assert.deepEqual(reports,{a:{trevor:{text:"Good player.",clips:[{episode:"WR show",date:"Jul 20, 2026",time:"39:05",url:"https://www.youtube.com/watch?v=x&t=1s"}]},connor:{text:null,clips:[]}}});
assert.equal(findReportsPath("var k=`6fd6977ad3cfb808`,A,j;j||=fetch(`/scouting/${k}.json`,{})"),"/scouting/6fd6977ad3cfb808.json");
assert.equal(findReportsPath("fetch(`/api/scouting`)"),null);
console.log("NFLSE test passed");
