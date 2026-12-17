// Temporary, preview only. Removed before release.
import {ensureTursoSchema,rows} from "@/lib/turso";
import {cleanRead,readerPrompt,READER_SCHEMA,youtubeId} from "@/lib/analyst-reader";
import {loadNflseBoard} from "@/lib/nflse-board";
import {loadNflseReports} from "@/lib/nflse-reports";
export const maxDuration=300;
const OK=["https://www.youtube.com/watch?v=CkTg9iMnMgE","https://www.youtube.com/watch?v=AukEkMaTWVs","https://www.youtube.com/watch?v=NOt4pOlWt4c"];
export async function GET(req:Request){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const q=new URL(req.url).searchParams,t=Date.now();
  if(q.get("what")==="truth"){
    const [{board},reports]=await Promise.all([loadNflseBoard(),loadNflseReports()]),names=new Map(board.players.map(p=>[p.id,p.name+" "+p.position]));
    return Response.json(Object.entries(reports).flatMap(([id,r])=>[...r.trevor.clips.map(c=>["T",names.get(id),c.episode,c.url.match(/v=([\w-]+)/)?.[1],Number(c.url.match(/t=(\d+)/)?.[1])]),...r.connor.clips.map(c=>["C",names.get(id),c.episode,c.url.match(/v=([\w-]+)/)?.[1],Number(c.url.match(/t=(\d+)/)?.[1])])]).filter(x=>x[3]==="CkTg9iMnMgE"));
  }
  if(q.get("what")==="length"){const r=await fetch(OK[Number(q.get("n")||0)],{headers:{"user-agent":"Mozilla/5.0"}}),h=await r.text(),o=await (await fetch("https://www.youtube.com/oembed?format=json&url="+encodeURIComponent(OK[Number(q.get("n")||0)]))).json().catch(()=>null);return Response.json({s:r.status,len:h.match(/"lengthSeconds":"(\d+)"/)?.[1],chapters:(h.match(/"chapterRenderer"/g)||[]).length,o:[o?.title,o?.author_name]})}
  const id=youtubeId(OK[Number(q.get("n")||0)])!,s=Number(q.get("s")||0),e=Number(q.get("e")||1200),fps=Number(q.get("fps")||0.5),model=q.get("m")||"gemini-2.5-flash";
  const c=await ensureTursoSchema(),known=rows(await c.execute("select name from players where draft_class=2027")).map((p:any)=>p.name);
  const r=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:"POST",headers:{"content-type":"application/json","x-goog-api-key":process.env.GEMINI_API_KEY||""},body:JSON.stringify({contents:[{role:"user",parts:[{file_data:{file_uri:"https://www.youtube.com/watch?v="+id},video_metadata:{start_offset:s+"s",end_offset:e+"s",fps}},{text:readerPrompt({kind:"video",analyst:q.get("a")||"",draftClass:2027,known})}]}],generationConfig:{temperature:0,maxOutputTokens:60000,responseMimeType:"application/json",responseSchema:READER_SCHEMA,mediaResolution:"MEDIA_RESOLUTION_LOW"}})});
  const raw=await r.text();if(!r.ok)return Response.json({ms:Date.now()-t,status:r.status,raw:raw.slice(0,400)});
  const j=JSON.parse(raw),x=JSON.parse((j.candidates[0].content?.parts||[]).map((p:any)=>p.text||"").join("")||"{}");
  return Response.json({ms:Date.now()-t,tokens:j.usageMetadata?.promptTokenCount,rows:cleanRead(x).rows.map(r=>[r.positionRank,r.overallRank,r.name,r.college,r.clipSeconds,r.report?.slice(0,60)])});
}
