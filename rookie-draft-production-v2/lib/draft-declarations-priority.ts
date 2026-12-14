import {ensureTursoSchema,rows} from "@/lib/turso";
import {fetchAllStarSource,safeHttpsUrl} from "@/lib/all-star-games";
import {normalizePlayerName} from "@/lib/draft-tracker";
import {hostOf} from "@/lib/draft-declarations";

// "Check these sources first": X accounts and web pages Brian adds in the Draft Declarations gear settings.
// They are read directly (no AI web search, so no search quota is used), right after the master tracker and before
// the general web search. A player is only matched when his full name appears in a post / near the text, and the
// wording around it says declare or return. Returning findings always wait for review; Declared findings are applied
// automatically only when the post also names his school.

export const PRIORITY_KEY="draft_declarations_priority_sources_v1";
export type PrioritySource={id:string;kind:"x"|"web";value:string;url:string;label:string;addedAt:string};

export function parseSourceInput(raw:string):PrioritySource|null{
  const s=String(raw||"").trim();if(!s)return null;
  const now=new Date().toISOString();
  const handle=(h:string)=>/^[A-Za-z0-9_]{1,15}$/.test(h)?{id:"x:"+h.toLowerCase(),kind:"x" as const,value:h,url:"https://x.com/"+h,label:"@"+h,addedAt:now}:null;
  if(/^@?[A-Za-z0-9_]{1,15}$/.test(s))return handle(s.replace(/^@/,""));
  const url=safeHttpsUrl(/^https?:\/\//i.test(s)?s:"https://"+s);
  if(!url)return null;
  const u=new URL(url),host=u.hostname.replace(/^www\./,"").toLowerCase();
  if(host==="x.com"||host==="twitter.com"||host==="mobile.twitter.com"){const h=u.pathname.split("/").filter(Boolean)[0]||"";return handle(h)}
  return {id:"web:"+url.toLowerCase(),kind:"web",value:url,url,label:host+(u.pathname.length>1?u.pathname.replace(/\/$/,""):""),addedAt:now};
}

export async function loadPrioritySources(c?:any):Promise<PrioritySource[]>{
  try{
    c=c||await ensureTursoSchema();
    const r=rows(await c.execute({sql:"select value from settings where key=?",args:[PRIORITY_KEY]}))[0] as any;
    const v=JSON.parse(String(r?.value||"[]"));return Array.isArray(v)?v:[];
  }catch{return[]}
}
export async function savePrioritySources(c:any,list:PrioritySource[]){
  const now=new Date().toISOString();
  await c.execute({sql:"insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",args:[PRIORITY_KEY,JSON.stringify(list.slice(0,40)),now]});
}

const RETURN_RE=/\b(return(s|ing)? (to|for) (school|college|campus|[a-z.&' ]{2,30}for)|will return|is returning|(he'?s|i'?m) returning|returning for (his|a|another|one|the)|run(ning)? it back|one more (year|season|ride)|another (year|season) (at|in|with)|coming back (to|for|in)|back for (his|a|another|one)|staying (in school|at|with|in)|stay(s)? in school|withdraw(s|n|ing)? from the|will not (declare|enter)|won'?t (declare|enter)|not (declaring|entering)|bypass(es|ing)? the)\b/i;
const DECLARE_RE=/\b(declar(e|es|ed|ing) (for )?the (20\d\d )?(nfl )?draft|declares for|has declared|enter(s|ing|ed)? the (20\d\d )?nfl draft|(intends?|intention|plans?) to enter|forgo(es|ing)? (his )?(remaining|final|senior|last)|turn(s|ing)? pro|going pro|headed to the nfl|accepted (an|his) invit)/i;
const PORTAL_RE=/\b(transfer portal|the portal|commit(s|ted)? to)\b/i;

export function classifyDecision(text:string):"DECLARED"|"RETURNING"|null{
  const r=RETURN_RE.test(text),d=DECLARE_RE.test(text);
  if(r&&!d)return "RETURNING";
  if(d&&!r)return "DECLARED";
  return null; // both or neither: not clear enough to call
}

type Segment={text:string;url:string;when:string};
// X profile pages (read through the same reader the all-star check uses) list each post after its status link: "[Dec 11](https://x.com/h/status/123) text…".
function segmentsFor(src:PrioritySource,text:string):Segment[]{
  if(src.kind==="x"){
    const re=/\[([^\]]{1,20})\]\((https:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+)[^)]*\)/g;
    const hits:{at:number;end:number;url:string;when:string}[]=[];let m:RegExpExecArray|null;
    while((m=re.exec(text)))hits.push({at:m.index,end:m.index+m[0].length,url:m[2],when:m[1]});
    return hits.map((h,i)=>({text:text.slice(h.end,Math.min(i+1<hits.length?hits[i+1].at:text.length,h.end+1200)),url:h.url,when:h.when}));
  }
  return [{text,url:src.url,when:""}];
}

const norm=(s:string)=>" "+normalizePlayerName(s)+" ";
const schoolWords=(college:string)=>String(college||"").toLowerCase().replace(/\(.*?\)/g," ").replace(/\b(university|of|the|college|state)\b/g," ").split(/[^a-z]+/).filter(w=>w.length>=4);

export type PriorityReport={label:string;url:string;ok:boolean;error?:string;posts:number;matched:number};
export async function priorityMatches(draftClass:number,playerIds:number[],only?:PrioritySource[]):Promise<{sources:PriorityReport[];results:any[]}>{
  const c=await ensureTursoSchema();
  const list=only||await loadPrioritySources(c);
  if(!list.length)return {sources:[],results:[]};
  const wanted=new Set(playerIds.map(Number));
  const players=(rows(await c.execute({sql:"select id,name,position,college from players where draft_class=?",args:[draftClass]})) as any[]).filter(p=>wanted.has(Number(p.id)));
  const keyed=players.map(p=>({p,key:norm(p.name)})).filter(x=>x.key.trim().split(" ").length>=2);
  const results=new Map<number,any>(),sources:PriorityReport[]=[];
  for(const src of list){
    try{
      const {text}=await fetchAllStarSource(src.url);
      const segs=segmentsFor(src,text);let matched=0;
      for(const seg of segs){
        const hay=norm(seg.text);
        for(const {p,key} of keyed){
          const at=hay.indexOf(key);if(at<0)continue;
          let window=seg.text;
          if(src.kind==="web"){const m=new RegExp(String(p.name).trim().replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace(/\s+/g,"\\s+"),"i").exec(seg.text);const i=m?m.index:-1;if(i<0)continue;window=seg.text.slice(Math.max(0,i-400),i+400)}
          const decision=classifyDecision(window||seg.text.slice(0,800));
          if(!decision)continue;
          if(PORTAL_RE.test(window)&&decision==="RETURNING"&&!/\b(return(ing)? to|staying|stay(s)? in school|run(ning)? it back)\b/i.test(window))continue; // a transfer isn't a return-to-school call by itself
          const schoolNamed=schoolWords(p.college).some(w=>window.toLowerCase().includes(w));
          const confidence=decision==="DECLARED"?(schoolNamed?"High":"Low"):(schoolNamed?"High":"Medium");
          const snippet=window.replace(/\s+/g," ").trim().slice(0,220);
          const prev=results.get(Number(p.id));
          if(prev&&(prev.confidence==="High"||prev.decision!==decision))continue; // keep the first clear call; conflicting calls stay with the first
          results.set(Number(p.id),{playerId:Number(p.id),decision,confidence,
            summary:`${src.label}${seg.when?" ("+seg.when+")":""}: "${snippet}"`,
            evidence:[{outlet:src.kind==="x"?src.label+" on X":hostOf(src.url)||src.label,url:seg.url,headline:snippet.slice(0,140),date:"",claim:snippet,kind:"priority",grounded:true}],via:"priority"});
          matched++;
        }
      }
      sources.push({label:src.label,url:src.url,ok:true,posts:segs.length,matched});
    }catch(e:any){sources.push({label:src.label,url:src.url,ok:false,error:String(e?.message||"Could not read").slice(0,160),posts:0,matched:0})}
  }
  return {sources,results:[...results.values()]};
}
