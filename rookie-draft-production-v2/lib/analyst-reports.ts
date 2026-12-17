// Draft guides and rankings Brian uploads himself (Dane Brugler's The Beast, or anyone else's as a CSV).
// Private: only readable after sign-in, never shown on share links, and never used in a grade.
import {levenshteinDistance,playerNameKey} from "./player-name";
import type {AnalystRow} from "./beast-parse";

export const BRUGLER={key:"dane-brugler",name:"Dane Brugler",outlet:"The Athletic"};
export const ANALYST_REPORTS_TABLE=`create table if not exists analyst_reports(analyst text not null,analyst_name text not null,outlet text,draft_class integer not null,name_key text not null,name text not null,position text not null,college text not null default '',position_rank integer,overall_rank integer,grade text,report text,uploaded_at text not null,primary key(analyst,draft_class,position,name_key,college))`;
export const analystKey=(name:string)=>name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const isMissingTable=(e:unknown)=>String(e instanceof Error?e.message:e).toLowerCase().includes("no such table");

const school=(v:unknown)=>String(v||"").toLowerCase().replace(/&/g,"and").replace(/\bst\b\.?/g,"state").replace(/[^a-z0-9]+/g,"");
type Person={name:string;position:string;college?:string|null};
/** The uploaded row for a player. Two people with one name are told apart by school; if that fails, no guess is made. */
export function findAnalystRow<T extends Person>(player:Person,rows:T[]):T|null{
  const key=playerNameKey(player.name),same=rows.filter(r=>playerNameKey(r.name)===key),atPosition=same.filter(r=>r.position===player.position);
  if(atPosition.length===1)return atPosition[0];
  const pick=(list:T[])=>{const hits=list.filter(r=>school(r.college)&&school(r.college)===school(player.college));return hits.length===1?hits[0]:null};
  if(same.length)return pick(atPosition.length?atPosition:same);
  return pick(rows.filter(r=>r.position===player.position&&levenshteinDistance(r.name,player.name)===1));
}
/** Cleans what the browser sent. Throws a message Brian can act on. */
export function checkAnalystUpload(body:any):{analyst:{key:string;name:string;outlet:string};draftClass:number;rows:AnalystRow[]}{
  const name=String(body?.analyst||"").trim().slice(0,80),key=analystKey(name),draftClass=Number(body?.draftClass);
  if(!key)throw new Error("Enter the analyst's name");
  if(["trevor-sikkema","connor-rogers"].includes(key))throw new Error(name+" already updates automatically from NFLSE");
  if(!Number.isInteger(draftClass)||draftClass<2020||draftClass>2040)throw new Error("Choose the draft class this covers");
  if(!Array.isArray(body?.rows)||!body.rows.length)throw new Error("No QBs, RBs, WRs or TEs were found in that file");
  if(body.rows.length>3000)throw new Error("That file has too many rows");
  const text=(v:unknown,max:number)=>{const t=String(v??"").trim().slice(0,max);return t||null},rank=(v:unknown)=>{const n=Number(v);return v!=null&&Number.isInteger(n)&&n>0&&n<5000?n:null};
  const seen=new Set<string>(),rows:AnalystRow[]=[];
  for(const r of body.rows){
    const row={name:text(r?.name,100)||"",position:String(r?.position||"").toUpperCase(),college:text(r?.college,100)||"",positionRank:rank(r?.positionRank),overallRank:rank(r?.overallRank),grade:text(r?.grade,60),report:text(r?.report,12000)};
    const id=[row.position,playerNameKey(row.name),row.college].join("|");
    if(!playerNameKey(row.name)||!["QB","RB","WR","TE"].includes(row.position)||seen.has(id))continue;
    seen.add(id);rows.push(row);
  }
  if(!rows.length)throw new Error("No QBs, RBs, WRs or TEs were found in that file");
  return {analyst:{key,name,outlet:key===BRUGLER.key?BRUGLER.outlet:text(body?.outlet,80)||""},draftClass,rows};
}
