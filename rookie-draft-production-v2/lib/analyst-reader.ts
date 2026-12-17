// Turns an analyst's article, video or PDF into ranking rows, using the Google AI key the site already has.
// Nothing here saves anything: Brian checks the rows in Data Center first.
import {playerNameKey} from "./player-name";
import type {AnalystRow} from "./beast-parse";

export type ReadRow=AnalystRow&{clipSeconds:number|null};
const POSITIONS=["QB","RB","WR","TE"];

export function youtubeId(link:string):string|null{
  let u:URL;try{u=new URL(link.trim())}catch{return null}
  const host=u.hostname.replace(/^(www|m|music)\./,""),ok=(v:string|null|undefined)=>v&&/^[\w-]{11}$/.test(v)?v:null;
  if(host==="youtu.be")return ok(u.pathname.slice(1).split("/")[0]);
  if(host!=="youtube.com"&&host!=="youtube-nocookie.com")return null;
  return ok(u.searchParams.get("v"))||ok(u.pathname.match(/^\/(?:live|shorts|embed)\/([^/]+)/)?.[1]);
}

const ENTITIES:Record<string,string>={amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" ",rsquo:"’",lsquo:"‘",ldquo:"“",rdquo:"”",ndash:"–",mdash:"—",eacute:"é"};
export function htmlToText(html:string):{title:string;text:string}{
  const decode=(s:string)=>s.replace(/&#(x?)([0-9a-f]+);/gi,(_,x,n)=>{const c=parseInt(n,x?16:10);return c>0&&c<=0x10ffff?String.fromCodePoint(c):""}).replace(/&([a-z]+);/gi,(m,n)=>ENTITIES[n.toLowerCase()]??m);
  const title=decode((html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1]||html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||"").replace(/\s+/g," ").trim());
  const text=decode(html.replace(/<!--[\s\S]*?-->/g," ").replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer)\b[\s\S]*?<\/\1>/gi," ")
    .replace(/<\/(td|th)>/gi," | ").replace(/<(br|hr)\b[^>]*>|<\/(p|div|li|tr|h[1-6]|section|article|table|dt|dd)>/gi,"\n").replace(/<[^>]+>/g," "))
    .replace(/[ \t\u00a0]+/g," ").replace(/ ?\n[\s]*/g,"\n").trim();
  return {title,text};
}

export function readerPrompt(o:{kind:"text"|"video";analyst:string;draftClass:number;known:string[]}){
  return `You are copying one analyst's NFL draft rankings into a table. Analyst: ${o.analyst||"the author"}. Draft class: ${o.draftClass}.
Return every quarterback, running back, wide receiver and tight end that the ${o.kind==="video"?"video":"document"} RANKS, in order. Skip every other position, but still count them when they take up overall rank numbers.

Rules:
- Copy only what is actually ${o.kind==="video"?"said or shown on screen":"written"}. Never use outside knowledge, never guess, and never fill in a rank that isn't given. Use null for anything not given.
- overallRank is the player's place on a list that mixes all positions. positionRank is his place among his own position. On a list of one position only, fill positionRank and leave overallRank null. If a mixed list also gives position ranks, fill both; don't work out positionRank yourself.
- If a list says where its numbers start or counts down, use the player's real rank, not the order he is mentioned in.
- If more than one person's rankings appear, use only ${o.analyst||"the main author"}'s.
- Players only mentioned in passing, honorable mentions without a rank, past NFL players and comparisons are not ranked players. Leave them out.
- grade: a round or draft grade the analyst gives him, like "1st round". Otherwise null.
- report: one to three short sentences in your own words on what the analyst says about him. Don't quote. null if nothing is said.
${o.kind==="video"?"- startSeconds: seconds from the start of the video to where the analyst begins discussing him at his rank.\n":""}- If there are no rankings, return an empty list.
${o.known.length?`\nCorrect spellings, for names you hear or read that clearly match. This is only a spelling aid; a name being here doesn't mean he was ranked:\n${o.known.join("; ")}\n`:""}`;
}
const nullable=(type:string)=>({type,nullable:true});
export const READER_SCHEMA={type:"OBJECT",properties:{players:{type:"ARRAY",items:{type:"OBJECT",properties:{name:{type:"STRING"},position:{type:"STRING",enum:POSITIONS},school:nullable("STRING"),overallRank:nullable("INTEGER"),positionRank:nullable("INTEGER"),grade:nullable("STRING"),report:nullable("STRING"),startSeconds:nullable("INTEGER")},required:["name","position"]}}},required:["players"]};

/** Cleans the AI's answer. With `source`, any name that isn't really in the document is dropped and reported. */
export function cleanRead(j:any,source?:string):{rows:ReadRow[];dropped:string[]}{
  const text=source==null?null:playerNameKey(source),seen=new Set<string>(),rows:ReadRow[]=[],dropped:string[]=[];
  const num=(v:unknown,max:number)=>{const n=Number(v);return v!=null&&Number.isInteger(n)&&n>0&&n<=max?n:null},str=(v:unknown)=>{const t=String(v??"").trim();return t&&!/^(null|n\/a|none)$/i.test(t)?t:null};
  for(const p of Array.isArray(j?.players)?j.players:[]){
    const name=str(p?.name),position=String(p?.position||"").toUpperCase(),key=playerNameKey(name);
    if(!name||!key||!POSITIONS.includes(position)||seen.has(key+position))continue;
    if(text!=null&&!text.includes(key)){dropped.push(name);continue}
    seen.add(key+position);
    const start=Number(p?.startSeconds);
    rows.push({name,position,college:str(p?.school)||"",positionRank:num(p?.positionRank,999),overallRank:num(p?.overallRank,2000),grade:str(p?.grade),report:str(p?.report),clipSeconds:p?.startSeconds!=null&&Number.isFinite(start)&&start>=0?Math.floor(start):null});
  }
  return {rows,dropped};
}

export class ReaderError extends Error{}
type Part=Record<string,unknown>;
/** Asks Google's model. Tries the newest first, then the one the site already uses, if the first is busy or out of free quota. */
export async function askReader(parts:Part[],video=false):Promise<{json:any;model:string;tokens:number}>{
  const key=process.env.GEMINI_API_KEY;if(!key)throw new ReaderError("The Google AI key isn't set up, so only CSV files and The Beast can be read.");
  const models=[...new Set([process.env.GEMINI_READER_MODEL||"gemini-flash-latest",process.env.GEMINI_MODEL||"gemini-2.5-flash"])];
  let status=0,detail="";
  for(const model of models){
    const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(240000),
      headers:{"content-type":"application/json","x-goog-api-key":key},
      body:JSON.stringify({contents:[{role:"user",parts}],generationConfig:{temperature:0,maxOutputTokens:60000,responseMimeType:"application/json",responseSchema:READER_SCHEMA,...(video?{mediaResolution:"MEDIA_RESOLUTION_LOW"}:{})}})});
    const raw=await r.text();
    if(r.ok){
      const j=JSON.parse(raw),c=j?.candidates?.[0];
      if(c?.finishReason==="MAX_TOKENS")throw new ReaderError("That list is too long to read in one go. Split it into smaller files.");
      const text=(c?.content?.parts||[]).filter((p:any)=>!p?.thought).map((p:any)=>String(p?.text||"")).join("").trim();
      try{return {json:JSON.parse(text),model,tokens:Number(j?.usageMetadata?.promptTokenCount||0)}}catch{detail="unreadable answer";continue}
    }
    status=r.status;detail=raw.slice(0,300);
    if(r.status===400||r.status===401||r.status===403)break;
  }
  console.warn("[ANALYST READER]",status,detail);
  if(status===429)throw new ReaderError("Google's free limit has been reached for now. Wait a few minutes and try again; if it keeps happening, try tomorrow.");
  if(video&&(status===400||status===403))throw new ReaderError("Google couldn't open that video. It has to be public and not too long (about 90 minutes at most).");
  throw new ReaderError("The AI reader isn't available right now. Try again in a few minutes.");
}
/** One frame every five seconds is plenty for rankings graphics, and keeps an hour-long show inside the free limit. */
export const videoPart=(id:string):Part=>({file_data:{file_uri:"https://www.youtube.com/watch?v="+id},video_metadata:{fps:0.2}});
