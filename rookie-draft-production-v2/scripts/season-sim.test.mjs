import assert from "node:assert/strict";
import {simulateSeason,bracketOrder,roundWeeksFor,formatOdds,scoringModel,mostLikely} from "../lib/season-sim.ts";

assert.deepEqual(bracketOrder(8),[1,8,4,5,2,7,3,6]);
assert.deepEqual(roundWeeksFor(6,0),[1,1,1]);assert.deepEqual(roundWeeksFor(6,1),[1,1,2]);assert.deepEqual(roundWeeksFor(4,2),[2,2]);
assert.equal(formatOdds(0.0132),"1.3%");assert.equal(formatOdds(0),"0.0%");assert.equal(formatOdds(1),"100.0%");assert.equal(formatOdds(0.0001),"<0.1%");assert.equal(formatOdds(0.99999),">99.9%");

const m=scoringModel({a:[100,120,110],b:[90,95]});
assert.ok(m.mean.a>m.mean.b);assert.ok(m.sd.a>0);

const T=(id,w,l,pf,mean=110)=>({rosterId:id,name:id,wins:w,losses:l,ties:0,pf,mean,sd:20});
const teams=[T("1",10,3,1500),T("2",9,4,1450),T("3",8,5,1400),T("4",7,6,1380),T("5",7,6,1300),T("6",6,7,1350),T("7",5,8,1250),T("8",4,9,1200),T("9",3,10,1150),T("10",2,11,1100)];
const games=[{week:14,a:"1",b:"10"},{week:14,a:"2",b:"9"},{week:14,a:"3",b:"8"},{week:14,a:"4",b:"7"},{week:14,a:"5",b:"6"}];
const base={teams,games,remainingWeeks:[14],actual:{},current:null,medianGame:false,playoffs:{kind:"standard",teams:6,startWeek:15,roundWeeks:[1,1,1]},draftOrder:true,runs:20000,seed:7};
const r=simulateSeason(base);
const by=Object.fromEntries(r.teams.map(t=>[t.rosterId,t]));
// probabilities sum correctly
const sum=k=>r.teams.reduce((a,t)=>a+t[k],0);
assert.ok(Math.abs(sum("playoffs")-6)<1e-9);assert.ok(Math.abs(sum("bye")-2)<1e-9);assert.ok(Math.abs(sum("title")-1)<1e-9);assert.ok(Math.abs(sum("final")-2)<1e-9);
// clinched / eliminated with one week left
assert.equal(by["1"].playoffs,1);assert.equal(by["10"].playoffs,0);assert.equal(by["9"].playoffs,0);
// team 1 locked into the 1 seed? 10-3 vs 9-4: 2 can tie at 10-4 but team 1 PF lead is big -> 1 seed when both win; still >0.9 bye
assert.ok(by["1"].bye>0.99);
// draft: 10 at 2-11 vs 9 at 3-10 -> team 10 picks first unless it wins and 9 loses and PF flips; mostly slot 1
assert.ok(by["10"].draftSlotDist[0]>0.6);
assert.equal(mostLikely(by["10"].draftSlotDist).n,1);
// every team's slot distribution sums to 1
for(const t of r.teams)assert.ok(Math.abs(t.draftSlotDist.reduce((a,b)=>a+b,0)-1)<1e-9);
// conditional odds: win helps
assert.ok(by["6"].ifWin.playoffs>=by["6"].ifLose.playoffs);
// deterministic for the same seed
assert.deepEqual(simulateSeason(base).teams.map(t=>t.title),r.teams.map(t=>t.title));
// regular season over: seeds locked, actual playoff score decides a finished round
const done=simulateSeason({...base,games:[],remainingWeeks:[],actual:{15:{"3":150,"6":80,"4":70,"5":140}},runs:5000});
const d=Object.fromEntries(done.teams.map(t=>[t.rosterId,t]));
assert.equal(d["6"].title,0);assert.equal(d["4"].title,0);assert.equal(d["3"].final+d["2"].final>0,true);
assert.equal(d["1"].seedDist[0],1);
// niskayuna format
const nk=simulateSeason({...base,playoffs:{kind:"niskayuna",startWeek:15},runs:5000});
assert.ok(Math.abs(nk.teams.reduce((a,t)=>a+t.final,0)-4)<1e-9);assert.ok(Math.abs(nk.teams.reduce((a,t)=>a+t.bye,0)-4)<1e-9);
// niskayuna rules with every playoff score known: seed 1 (10-3) beats seed 4 (7-6) on the +3 boost, wins the bonus game, and takes the final on +5
const nd=simulateSeason({...base,games:[],remainingWeeks:[],playoffs:{kind:"niskayuna",startWeek:15},runs:10,actual:{
  15:{"1":100,"4":102,"2":120,"3":90,"5":100,"8":80,"6":100,"7":80},16:{"1":110,"2":110.5,"4":130,"3":125,"5":90,"6":128},17:{"1":116,"2":120,"4":119,"6":118}}});
const ndb=Object.fromEntries(nd.teams.map(t=>[t.rosterId,t]));
assert.deepEqual(["1","2","3","4","6"].map(k=>ndb[k].final),[1,1,0,1,1],"last-chance games are head-to-head: 6 beats 3 even with the +2 boost");assert.equal(ndb["1"].title,1);
// official seeds override record and points for
const os=simulateSeason({...base,games:[],remainingWeeks:[],seeds:["2","1","3","4","5","6","7","8","9","10"],runs:50});
assert.equal(os.teams.find(t=>t.rosterId==="2").seedDist[0],1);
// median game adds a second result per week
const med=simulateSeason({...base,medianGame:true,runs:2000});
assert.ok(Math.abs(med.teams.reduce((a,t)=>a+t.expectedWins,0)-(teams.reduce((a,t)=>a+t.wins,0)+10))<1e-6);
console.log("season-sim tests passed");
