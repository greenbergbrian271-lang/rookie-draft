import assert from "node:assert/strict";
import {__test} from "../lib/league-history.ts";
const {follow,summarize}=__test;
// Trade A (2024): roster 1 gets player P1 + 2025 1st (orig 2); roster 2 gets player P2.
// Roster 1 later trades P1 to roster 3 for P3 (still on roster 1); the 2025 1st is used on R1 who is later dropped.
const trades=[
  {id:"B",ts:300,season:2024,week:9,rosters:[1,3],got:new Map([[1,[{kind:"player",id:"P3"}]],[3,[{kind:"player",id:"P1"}]]])},
  {id:"A",ts:100,season:2024,week:2,rosters:[1,2],got:new Map([[1,[{kind:"player",id:"P1"},{kind:"pick",season:2025,round:1,orig:2}]],[2,[{kind:"player",id:"P2"}]]])},
];
const ix={key:"k",leagueId:"L",name:"League",seasons:[2024,2025],trades,tradeById:new Map(trades.map(t=>[t.id,t])),
  playerMoves:new Map([
    ["P1",[{ts:100,season:2024,type:"trade",to:1,from:2,tradeId:"A"},{ts:300,season:2024,type:"trade",to:3,from:1,tradeId:"B"}]],
    ["P3",[{ts:300,season:2024,type:"trade",to:1,from:3,tradeId:"B"}]],
    ["R1",[{ts:500,season:2025,type:"draft",to:1,from:null,label:"rookie pick 1.04"},{ts:700,season:2025,type:"free_agent",to:null,from:1}]],
    ["P4",[{ts:900,season:2025,type:"waiver",to:1,from:null,bid:5}]],
    ["P2",[{ts:100,season:2024,type:"trade",to:2,from:1,tradeId:"A"}]],
  ]),
  pickMoves:new Map([["2025:1:2",[{ts:100,tradeId:"A",from:2,to:1}]]]),
  draftByPick:new Map([["2025:1:2",{playerId:"R1",by:1,label:"1.04",ts:500,season:2025,startup:false}]]),
  draftedSeasons:new Set([2025]),currentRoster:new Map([[1,new Set(["P0","P4","P3"])],[2,new Set()],[3,new Set(["P1"])]]),
  nameAt:new Map([[2024,new Map([[1,"Old1"],[2,"Two"],[3,"Three"]])],[2025,new Map([[1,"New1"],[2,"Two"],[3,"Three"]])]]),
  currentName:new Map([[1,"New1"],[2,"Two"],[3,"Three"]]),mine:new Set([1]),
  players:{P1:{full_name:"Player One",position:"WR"},P2:{full_name:"Player Two",position:"RB"},P3:{full_name:"Player Three",position:"QB"},R1:{full_name:"Rookie One",position:"TE"}},
  waivers:[{ts:600,season:2025,roster:1,playerId:"P3",bid:40,type:"waiver"}],futurePicks:new Map([[1,[{season:2027,round:1,orig:2}]]]),warnings:[]};
const p1=follow(ix,{kind:"player",id:"P1"},1,100,0,new Set());
assert.equal(p1.status,"traded");assert.equal(p1.trade.got[0].asset.label,"Player Three");assert.equal(p1.trade.got[0].status,"kept");
assert.deepEqual(p1.trade.partners,["Three"]);
const pick=follow(ix,{kind:"pick",season:2025,round:1,orig:2},1,100,0,new Set());
assert.equal(pick.status,"drafted");assert.match(pick.note,/Rookie One \(1\.04\)/);assert.equal(pick.next.status,"dropped");
const p2=follow(ix,{kind:"player",id:"P2"},2,100,0,new Set());assert.equal(p2.status,"gone");
const sum=summarize(ix);
assert.equal(sum.trades[0].id,"B");assert.equal(sum.trades[1].sides[0].name,"Old1");assert.equal(sum.trades[1].sides[0].currentName,"New1");
assert.equal(sum.picks[0].result.player,"Rookie One");assert.equal(sum.picks[0].result.now,"gone");
const m1=sum.managers.find(m=>m.rosterId===1);
assert.deepEqual(m1.eras,[{name:"Old1",from:2024,to:2024},{name:"New1",from:2025,to:2025}]);
assert.deepEqual(m1.roster.map(p=>p.name),["Player Three","Player P4","Player P0"]); // arrival order, unknown last
assert.equal(m1.trades,2);assert.equal(m1.origins.traded,1);assert.equal(m1.faabSpent,40);assert.equal(m1.futurePicks[0].via,"Two");
console.log("league-history tests passed");
