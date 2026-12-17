// Reads Dane Brugler's draft guide, The Beast, from the text in its PDF: rank, round grade and summary for QB, RB, WR and TE.
// The file is read in the browser (it is too big to send to the server) and only these rows are uploaded.
export type PdfText={s:string;x:number;y:number;h:number};
export type AnalystRow={name:string;position:string;college:string;positionRank:number|null;overallRank:number|null;grade:string|null;report:string|null};
const SECTIONS:Record<string,string>={QUARTERBACKS:"QB","RUNNING BACKS":"RB","WIDE RECEIVERS":"WR","TIGHT ENDS":"TE"};

type Line={y:number;h:number;cells:string[]};
function toLines(items:PdfText[]):Line[]{
  const lines:{y:number;items:PdfText[]}[]=[];
  for(const i of items){if(!i.s.trim())continue;const l=lines.find(l=>Math.abs(l.y-i.y)<3);if(l)l.items.push(i);else lines.push({y:i.y,items:[i]})}
  return lines.sort((a,b)=>b.y-a.y).map(l=>({y:l.y,h:Math.max(...l.items.map(i=>i.h)),cells:l.items.sort((a,b)=>a.x-b.x).map(i=>i.s.trim())}));
}
const gradeText=(g:string)=>/^FA$/i.test(g)?"Free agent":g;

export function parseBeast(pages:PdfText[][]):{rows:AnalystRow[];draftClass:number|null;problems:string[]}{
  const rows:AnalystRow[]=[],listed:{position:string;rank:number;name:string}[]=[];
  let position="",player:AnalystRow|null=null,summary:string[]|null=null,rest=false,lastY=0,lastSeason=0;
  const finish=()=>{if(player){player.report=summary?.join("").trim()||null;rows.push(player)}player=null;summary=null};
  for(const page of pages){
    let first=true;
    for(const line of toLines(page)){
      const text=line.cells.join(" ").replace(/\s+/g," ").trim();
      if(/^THE BEAST \|/.test(text))continue;
      if(line.h>=19&&/^[A-Z0-9 ]{4,}$/.test(text)){finish();rest=false;position=SECTIONS[text]||"";continue}
      if(!position)continue;
      const head=line.h>=15&&text.match(/^(QB|RB|WR|TE)\s?(\d+)\s+(.+)$/);
      if(head){
        finish();rest=false;
        const school=line.cells.length>2?line.cells.at(-1)!:"",name=school?head[3].slice(0,-school.length).trim():head[3];
        player={name,position:head[1],college:school.replace(/,\s*[^,]*$/,"").trim(),positionRank:Number(head[2]),overallRank:null,grade:null,report:null};continue;
      }
      if(/^BEST OF THE REST/.test(text)){finish();rest=true;continue}
      if(rest){const m=line.cells[0].match(/^(\d+)(?:\s+(.+))?$/);if(m){const name=m[2]||line.cells[1]||"",college=(m[2]?line.cells[1]:line.cells[2])||"";if(/[a-z]/i.test(name))rows.push({name,position,college,positionRank:Number(m[1]),overallRank:null,grade:null,report:null})}continue}
      const row=!player&&text.match(/^(\d+)\.\s/);
      if(row){listed.push({position,rank:Number(row[1]),name:line.cells[1]||""});continue}
      if(!player)continue;
      const season=text.match(/^(20\d\d): ?\(/);if(season)lastSeason=Math.max(lastSeason,Number(season[1]));
      const grade=text.match(/^GRADE:\s*(.+)$/);
      if(grade&&summary){const top=grade[1].match(/\(No\.\s*(\d+) overall\)/i);player.grade=gradeText(grade[1].replace(/\s*\(.*\)\s*$/,"").trim());player.overallRank=top?Number(top[1]):null;finish();continue}
      const start=text.match(/^SUMMARY:\s*(.*)$/);
      if(start){summary=[start[1]]}
      else if(summary)summary.push(!first&&lastY-line.y>15?"\n\n"+text:" "+text);
      lastY=line.y;first=false;
    }
  }
  finish();
  const problems=listed.filter(l=>!rows.some(r=>r.position===l.position&&r.positionRank===l.rank)).map(l=>`${l.position}${l.rank} ${l.name}`);
  return {rows,draftClass:lastSeason?lastSeason+1:null,problems};
}

/** Rankings from any other analyst, as a spreadsheet saved to CSV. Column names are matched loosely. */
export function parseAnalystCsv(records:Record<string,unknown>[]):AnalystRow[]{
  const key=(k:string)=>k.toLowerCase().replace(/[^a-z]/g,"");
  const num=(v:string)=>{const n=Number(v.replace(/[^\d.]/g,""));return v&&n>0?Math.round(n):null};
  return records.map(r=>{
    const v=new Map(Object.entries(r).map(([k,x])=>[key(k),String(x??"").trim()])),get=(...names:string[])=>names.map(n=>v.get(n)).find(Boolean)||"";
    return {name:get("name","player","playername"),position:get("position","pos").toUpperCase().replace(/\d+$/,""),college:get("school","college","team"),
      positionRank:num(get("positionrank","posrank")||(get("position","pos").match(/\d+$/)?.[0]??"")),overallRank:num(get("rank","overallrank","overall")),grade:get("grade","round","projection")||null,report:get("report","summary","notes","writeup")||null};
  }).filter(r=>r.name&&["QB","RB","WR","TE"].includes(r.position));
}
