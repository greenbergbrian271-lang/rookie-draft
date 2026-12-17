import assert from "node:assert/strict";
import {parseAnalystCsv,parseBeast} from "../lib/beast-parse.ts";
import {checkAnalystUpload,findAnalystRow} from "../lib/analyst-reports.ts";

// A made-up page in The Beast's layout.
let y=0;const line=(h,...cells)=>{y-=h>10?30:11;return cells.map((s,i)=>({s,x:50+i*90,y,h}))},gap=()=>{y-=12;return []};
const page=(...l)=>l.flat();
const p1=page(line(20,"QUARTERBACKS"),line(7.5,"NAME","SCHOOL","GRADE"),line(7.5,"1.","ABE TEST","Army","1st"),line(7.5,"2.","BO SAMPLE JR.","Navy","FA"),
  line(18,"QB1","Abe Test","Army, 4SR"),line(8,"BACKGROUND:","Grew up here."),line(7.5,"2025: (13/13)","1-2"),line(8,"STRENGTHS:"),line(8,"SUMMARY:","First part"),line(8,"continues."),line(7,"THE BEAST | BACK TO TABLE OF CONTENTS","5"));
y=800;const p2=page(line(8,"Second page."),gap(),line(8,"New paragraph."),line(8,"GRADE:","1st round (No. 13 overall)"),
  line(18,"QB2","Bo Sample Jr.","Navy, 5SR"),line(8,"SUMMARY:","Short."),line(8,"GRADE:","FA"),line(7.5,"BEST OF THE REST","SCHOOL"),line(7.5,"3","Cy Extra","Air Force","6010"),line(20,"OFFENSIVE TACKLES"),line(18,"OT1","Not Him","Army, 4SR"));
const beast=parseBeast([p1,p2]);
assert.equal(beast.draftClass,2026);assert.deepEqual(beast.problems,[]);
assert.deepEqual(beast.rows,[
  {name:"Abe Test",position:"QB",college:"Army",positionRank:1,overallRank:13,grade:"1st round",report:"First part continues. Second page.\n\nNew paragraph."},
  {name:"Bo Sample Jr.",position:"QB",college:"Navy",positionRank:2,overallRank:null,grade:"Free agent",report:"Short."},
  {name:"Cy Extra",position:"QB",college:"Air Force",positionRank:3,overallRank:null,grade:null,report:null}]);
// A ranked player whose write-up can't be found is reported, not dropped quietly.
assert.deepEqual(parseBeast([p1.filter(i=>!/^QB1|^Abe Test/.test(i.s))]).problems,["QB1 ABE TEST","QB2 BO SAMPLE JR."]);

assert.deepEqual(parseAnalystCsv([{Player:"A B",Pos:"WR3",School:"Army",Rank:"#12",Notes:"ok"},{Player:"C D",Pos:"CB"}]),[{name:"A B",position:"WR",college:"Army",positionRank:3,overallRank:12,grade:null,report:"ok"}]);

const list=[{name:"Sam Same",position:"WR",college:"Army"},{name:"Sam Same",position:"WR",college:"Navy"},{name:"Bo Sample",position:"QB",college:"Navy"}];
assert.equal(findAnalystRow({name:"Sam Same",position:"WR",college:"Navy"},list),list[1]);
assert.equal(findAnalystRow({name:"Sam Same",position:"WR",college:"Rice"},list),null,"never guesses between two players");
assert.equal(findAnalystRow({name:"Bo Sample Jr.",position:"QB",college:"Elsewhere"},list),list[2]);
assert.equal(findAnalystRow({name:"Bo Sampel",position:"QB",college:"Navy"},list),null);

assert.throws(()=>checkAnalystUpload({analyst:"",draftClass:2027,rows:list}),/name/);
assert.throws(()=>checkAnalystUpload({analyst:"Trevor Sikkema",draftClass:2027,rows:list}),/automatically/);
assert.throws(()=>checkAnalystUpload({analyst:"X",draftClass:27,rows:list}),/class/);
const ok=checkAnalystUpload({analyst:"Dane Brugler",draftClass:2027,rows:[...list,list[0],{name:"Edge",position:"EDGE"}]});
assert.equal(ok.rows.length,3);assert.equal(ok.analyst.key,"dane-brugler");assert.equal(ok.analyst.outlet,"The Athletic");
console.log("Analyst reports test passed");
