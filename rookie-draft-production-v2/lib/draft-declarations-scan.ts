import {ensureTursoSchema,rows} from "@/lib/turso";
import {TRUSTED_HOSTS,SOCIAL_HOSTS,hostOf,hostMatches,isOfficialSchoolHost,loadLearnedHosts,loadTrackerUrl} from "@/lib/draft-declarations";
import {loadPrioritySources} from "@/lib/draft-declarations-priority";
import {readTracker,schoolsAgree,normalizePlayerName} from "@/lib/draft-tracker";
import {playerNameSimilarity} from "@/lib/player-name";

// Shared by the Draft Declarations popup (/api/draft-declarations/scan) and the overnight check (/api/cron/draft-declarations),
// so both follow exactly the same rules: tracker first, then trusted-source web search.
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));

export type Evidence={outlet:string;url:string;headline:string;date:string;claim:string;kind:"news"|"official"|"social"|"learned";grounded:boolean};
export type Result={playerId:number;decision:"DECLARED"|"RETURNING"|"UNDECIDED";confidence:"High"|"Medium"|"Low"|"None";summary:string;evidence:Evidence[]};

function prompt(players:any[],learned:string[],priority:string[]=[]){
  const today=new Date().toISOString().slice(0,10),cls=players[0]?.draft_class;
  return `Today is ${today}. You are researching college football players who are eligible for the ${cls} NFL Draft (held in April ${cls}).
For each player below, use Google Search to find out whether he has publicly announced a decision to (a) DECLARE for the NFL Draft or (b) RETURN to school / withdraw from the draft (entering the transfer portal counts as RETURNING, since he stays in college) for another college season.

Rules:
- Only treat a decision as made if a trusted source reports a concrete announcement by the player (or official confirmation by his school/agent). Mock drafts, speculation, "expected to", "considering", rankings and old-year news do NOT count; those are UNDECIDED.
- Trusted sources: NFL.com, ESPN, CBS Sports, NBC Sports, Fox Sports, Sports Illustrated, Yahoo Sports, USA Today, The Athletic, NYT, ProFootballTalk, 247Sports, On3, Rivals, NCAA.com, the player's school official athletics site, and the player's own verified social account (X/Instagram).${learned.length?" Also trusted because the user supplied them: "+learned.join(", ")+".":""}
- The news must concern the ${cls} draft cycle. Ignore declarations for earlier years.
- Match the right person: same name AND same school AND position.
${priority.length?"- Check these sources FIRST (the user follows them for this news): "+priority.join(", ")+". Then search more widely.\n":""}- Never guess. If you cannot find a qualifying report, the decision is UNDECIDED with no evidence.
- Every piece of evidence must be a real page you found, with its real URL.

Return ONLY a JSON array (no markdown fences, no commentary), one object per player, in this exact shape:
[{"playerId":<id>,"decision":"DECLARED"|"RETURNING"|"UNDECIDED","summary":"one sentence on what was reported","evidence":[{"outlet":"ESPN","url":"https://...","headline":"...","date":"YYYY-MM-DD","claim":"what this source says"}]}]

Players:
${players.map(p=>`- playerId ${p.id}: ${p.name}, ${p.position}, ${p.college||"college unknown"}`).join("\n")}`;
}

export async function callGemini(text:string,apiKey:string){
  const model=process.env.GEMINI_MODEL||"gemini-2.5-flash";
  let last="";
  for(let attempt=0;attempt<3;attempt++){
    if(attempt)await sleep(900*Math.pow(2,attempt-1));
    const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,{
      method:"POST",headers:{"content-type":"application/json"},cache:"no-store",
      body:JSON.stringify({contents:[{parts:[{text}]}],tools:[{google_search:{}}],generationConfig:{temperature:.1}})
    });
    last=await r.text();
    if(r.ok)return JSON.parse(last);
    if(r.status!==429&&r.status<500)break;
    if(attempt===2)break;
  }
  let reason=last.slice(0,200);
  try{const e=JSON.parse(last)?.error;if(e)reason=(e.status?e.status+": ":"")+String(e.message||"").slice(0,180)}catch{}
  throw new Error("The search service rejected the request ("+reason+")");
}

function parseArray(text:string):any[]{
  const clean=text.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"");
  const start=clean.indexOf("["),end=clean.lastIndexOf("]");
  if(start<0||end<start)return[];
  try{const v=JSON.parse(clean.slice(start,end+1));return Array.isArray(v)?v:[]}catch{return[]}
}

// Step 1 of a scan: read the master underclassmen tracker directly (no AI) and match its list to the undecided players.
export async function trackerMatches(draftClass:number,playerIds:number[]):Promise<TrackerPhase>{
  const wanted=new Set<number>(playerIds.map(Number).filter(Boolean));
  const url=await loadTrackerUrl(draftClass);
  if(!url)return {tracker:{ok:false,url:"",count:0,error:"No tracker link is set for this class (gear icon).",unmatched:[]},results:[]};
  const read=await readTracker(url);
  if(!read.ok)return {tracker:{ok:false,url,count:0,error:read.error||"Could not read the tracker.",unmatched:[]},results:[]};
  const c=await ensureTursoSchema();
  const all=rows(await c.execute({sql:"select id,name,position,college,draft_class from players where draft_class=?",args:[draftClass]})) as any[];
  // Players whose status is already decided are never touched or searched again.
  const decidedIds=new Set((rows(await c.execute({sql:"select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR')",args:[]})) as any[]).map(r=>Number(r.player_id)));
  for(const id of decidedIds)wanted.delete(id);
  const byName=new Map<string,any[]>();
  for(const p of all){const k=normalizePlayerName(p.name);if(!k)continue;(byName.get(k)||byName.set(k,[]).get(k)!).push(p)}
  const host=hostOf(url),outlet=host==="nfl.com"?"NFL.com tracker":host||"Tracker";
  const results:any[]=[],unmatched:string[]=[],used=new Set<number>();
  for(const e of read.entries){
    let cands=byName.get(normalizePlayerName(e.name))||[],fuzzy=false;
    // Spelling differences ("Sherril" vs "Sherrill"): same school and a near-identical name.
    if(!cands.length){cands=all.filter(p=>schoolsAgree(p.college||"",e.school)&&playerNameSimilarity(p.name,e.name)>=0.85);fuzzy=cands.length===1;if(!fuzzy)cands=[]}
    const samePos=(p:any)=>String(p.position||"").toUpperCase()===e.position;
    const best=cands.find(p=>schoolsAgree(p.college||"",e.school)&&samePos(p))||cands.find(p=>schoolsAgree(p.college||"",e.school))||cands.find(samePos)||(cands.length===1?cands[0]:null);
    if(!best){unmatched.push(e.name+" ("+e.position+", "+e.school+")");continue}
    if(!wanted.has(Number(best.id))||used.has(Number(best.id)))continue; // already declared / not in this scan
    used.add(Number(best.id));
    const schoolOk=schoolsAgree(best.college||"",e.school),posOk=samePos(best);
    const confidence=fuzzy?"Medium":schoolOk&&posOk?"High":schoolOk||posOk?"Medium":"Low";
    const evidence:any[]=[{outlet,url,headline:"Listed under "+e.school,date:"",claim:"Listed as intending to enter the "+draftClass+" draft.",kind:hostMatches(host,TRUSTED_HOSTS)?"news":"learned",grounded:true}];
    if(e.url){const h=hostOf(e.url);evidence.push({outlet:"Announcement linked by the tracker"+(h?" ("+h+")":""),url:e.url,headline:"",date:"",claim:"",kind:"tracker",grounded:true})}
    results.push({playerId:Number(best.id),decision:"DECLARED",confidence,summary:"Listed on the "+outlet+" under "+e.school+(fuzzy?` as "${e.name}" (spelled differently from your list).`:schoolOk&&posOk?".":" (school/position differs from your list, so check it).") ,evidence,via:"tracker"});
  }
  return {tracker:{ok:true,url,count:read.entries.length,matched:results.length,unmatched:unmatched.slice(0,40)},results};
}


export type TrackerPhase={tracker:{ok:boolean;url:string;count:number;matched?:number;error?:string;unmatched:string[]};results:any[]};
export class ScanConfigError extends Error{}

// Step 2 of a scan: web search (Gemini + Google Search) for up to 8 players. Only trusted, real sources count as evidence.
export async function searchDecisions(playerIds:number[]):Promise<{results:Result[];searchesRun:number}>{
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey)throw new ScanConfigError("GEMINI_API_KEY is not configured for this deployment, so web scanning is unavailable.");
  const ids=playerIds.map(Number).filter(Boolean).slice(0,8);
  if(!ids.length)return {results:[],searchesRun:0};
  const c=await ensureTursoSchema(),marks=ids.map(()=>"?").join(",");
  const players=rows(await c.execute({sql:`select id,name,position,college,draft_class from players where id in (${marks})`,args:ids})) as any[];
  const declared=new Set((rows(await c.execute({sql:"select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR')",args:[]})) as any[]).map(r=>Number(r.player_id)));
  const todo=players.filter(p=>!declared.has(Number(p.id)));
  if(!todo.length)return {results:[],searchesRun:0};
  const learned=await loadLearnedHosts();
    const json=await callGemini(prompt(todo,learned,(await loadPrioritySources()).map(x=>x.kind==="x"?x.label+" on X (x.com/"+x.value+")":x.url)),apiKey);
    const cand=json?.candidates?.[0];
    const text=(cand?.content?.parts||[]).map((x:any)=>String(x?.text||"")).join("");
    // Hosts the search engine actually retrieved; evidence must match one of these to count as grounded.
    const grounded=new Set<string>();
    for(const ch of cand?.groundingMetadata?.groundingChunks||[]){
      const w=ch?.web||{};
      const t=String(w.title||"").toLowerCase().replace(/^www\./,"");
      if(t.includes("."))grounded.add(t);
      const h=hostOf(String(w.uri||""));
      if(h&&!/vertexaisearch|googleapis/.test(h))grounded.add(h);
    }
    const isGrounded=(h:string)=>[...grounded].some(g=>g===h||g.endsWith("."+h)||h.endsWith("."+g));

    const byId=new Map<number,any>();
    for(const o of parseArray(text))byId.set(Number(o?.playerId),o);

    const results:Result[]=todo.map(p=>{
      const o=byId.get(Number(p.id));
      const raw=String(o?.decision||"UNDECIDED").toUpperCase();
      const want=raw==="DECLARED"||raw==="RETURNING"?raw:"UNDECIDED";
      const evidence:Evidence[]=[];
      for(const e of Array.isArray(o?.evidence)?o.evidence:[]){
        const url=String(e?.url||""),host=hostOf(url);
        if(!host)continue;
        const kind=hostMatches(host,TRUSTED_HOSTS)?"news":isOfficialSchoolHost(host)?"official":hostMatches(host,SOCIAL_HOSTS)?"social":hostMatches(host,learned)?"learned":null;
        if(!kind)continue; // untrusted source: dropped, never shown as support
        evidence.push({outlet:String(e?.outlet||host).slice(0,60),url,headline:String(e?.headline||"").slice(0,200),date:String(e?.date||"").slice(0,10),claim:String(e?.claim||"").slice(0,300),kind,grounded:isGrounded(host)});
      }
      if(want==="UNDECIDED"||!evidence.length){
        return {playerId:Number(p.id),decision:"UNDECIDED",confidence:"None",summary:want==="UNDECIDED"?String(o?.summary||"No qualifying announcement found."):"A decision was suggested but no trusted source backed it, so it was discarded.",evidence:[]};
      }
      const groundedHosts=new Set(evidence.filter(e=>e.grounded).map(e=>hostOf(e.url)));
      const confidence:Result["confidence"]=groundedHosts.size>=2||evidence.some(e=>e.grounded&&(e.kind==="official"||e.kind==="social"))?"High":groundedHosts.size===1?"Medium":"Low";
      return {playerId:Number(p.id),decision:want as Result["decision"],confidence,summary:String(o?.summary||"").slice(0,300),evidence};
    });
    return {results,searchesRun:(cand?.groundingMetadata?.webSearchQueries||[]).length};
}


// "Search back" for one priority source: ask Google Search (through Gemini) for that account's / site's declare-or-return
// posts in a date window, then match the players it names against the undecided players locally. Used ad hoc from the
// gear settings to cover posts older than what the direct read can see. Everything it finds goes to the review table.
export async function searchBackSource(src:{kind:"x"|"web";value:string;url:string;label:string},draftClass:number,from:string,to:string){
  const apiKey=process.env.GEMINI_API_KEY;
  if(!apiKey)throw new ScanConfigError("GEMINI_API_KEY is not configured for this deployment, so Search back is unavailable.");
  const where=src.kind==="x"
    ?`posts on X by @${src.value} (x.com/${src.value}), plus news articles that quote or embed those posts. Useful searches: site:x.com/${src.value} returning, site:x.com/${src.value} "return to", site:x.com/${src.value} declare, site:x.com/${src.value} "NFL Draft", "${src.value}" returning to school`
    :`the page ${src.url} and other pages on ${hostOf(src.url)}`;
  const text=`Today is ${new Date().toISOString().slice(0,10)}. Using Google Search, find ${where}, published between ${from} and ${to}, in which a college football player announced either (a) he is RETURNING to school / staying in college for another season instead of entering the ${draftClass} NFL Draft, or (b) he is DECLARING for the ${draftClass} NFL Draft.
Rules:
- Only include announcements you actually found, each with its real URL (the post itself if you found it, otherwise the article quoting it). Never guess.
- Entering the transfer portal counts as RETURNING (he stays in college at a new school); say "transfer portal" in the quote.
- Ignore coaches, recruits, and news from earlier years.
Return ONLY a JSON array (no markdown), as many items as you found, in this shape:
[{"name":"Full Name","school":"School","position":"QB","decision":"RETURNING"|"DECLARED","date":"YYYY-MM-DD","url":"https://...","quote":"short quote of the post"}]`;
  const json=await callGemini(text,apiKey);
  const cand=json?.candidates?.[0];
  const out=(cand?.content?.parts||[]).map((x:any)=>String(x?.text||"")).join("");
  const grounded=new Set<string>();
  for(const ch of cand?.groundingMetadata?.groundingChunks||[]){const w=ch?.web||{};const t=String(w.title||"").toLowerCase().replace(/^www\./,"");if(t.includes("."))grounded.add(t);const h=hostOf(String(w.uri||""));if(h&&!/vertexaisearch|googleapis/.test(h))grounded.add(h)}
  const isGrounded=(h:string)=>[...grounded].some(g=>g===h||g.endsWith("."+h)||h.endsWith("."+g));
  const learned=await loadLearnedHosts();
  const c=await ensureTursoSchema();
  const players=rows(await c.execute({sql:"select id,name,position,college from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",args:[draftClass]})) as any[];
  const byName=new Map<string,any[]>();for(const p of players){const k=normalizePlayerName(p.name);if(k)(byName.get(k)||byName.set(k,[]).get(k)!).push(p)}
  const results:any[]=[],notOnList:string[]=[];let found=0;
  for(const o of parseArray(out)){
    const decision=String(o?.decision||"").toUpperCase();if(decision!=="RETURNING"&&decision!=="DECLARED")continue;
    const url=String(o?.url||""),host=hostOf(url);if(!host)continue;
    const kind=hostMatches(host,TRUSTED_HOSTS)?"news":isOfficialSchoolHost(host)?"official":hostMatches(host,SOCIAL_HOSTS)?"social":hostMatches(host,learned)?"learned":(src.kind==="web"&&host===hostOf(src.url))?"learned":null;
    if(!kind)continue;
    found++;
    const cands=byName.get(normalizePlayerName(String(o?.name||"")))||[];
    const p=cands.find(x=>schoolsAgree(x.college||"",String(o?.school||"")))||(cands.length===1?cands[0]:null);
    if(!p){notOnList.push(String(o?.name||"")+(o?.school?" ("+o.school+")":""));continue}
    if(results.some(r=>r.playerId===Number(p.id)))continue;
    const schoolOk=schoolsAgree(p.college||"",String(o?.school||"")),g=isGrounded(host);
    const confidence=g&&schoolOk?"High":g||schoolOk?"Medium":"Low";
    const quote=String(o?.quote||"").slice(0,240);
    results.push({playerId:Number(p.id),name:String(p.name),position:String(p.position||""),college:String(p.college||""),decision,confidence,
      summary:`${src.label}${o?.date?" ("+String(o.date).slice(0,10)+")":""}: ${quote||"reported "+(decision==="RETURNING"?"returning to school":"declaring")}`,
      evidence:[{outlet:host==="x.com"||host==="twitter.com"?src.label+" on X":host,url,headline:quote.slice(0,140),date:String(o?.date||"").slice(0,10),claim:quote,kind,grounded:g}]});
  }
  return {results,found,notOnList:notOnList.slice(0,30),searchesRun:(cand?.groundingMetadata?.webSearchQueries||[]).length};
}
