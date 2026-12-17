// Temporary, preview only: finds where NFLSE keeps its logo and current scouting reports. Removed before release.
export const maxDuration=60;
export async function GET(){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const base="https://nflseshow.com",get=async(p:string)=>{const r=await fetch(new URL(p,base),{cache:"no-store",headers:{"user-agent":"RookieDraft/1.0"},signal:AbortSignal.timeout(15000)});return {status:r.status,modified:r.headers.get("last-modified"),size:r.headers.get("content-length"),type:r.headers.get("content-type"),text:await r.text()}};
  const html=await get("/draft"),queue=[...new Set([...html.text.matchAll(/(?:href|src)="(\/_next\/static\/chunks\/[^"]+\.js)"/g)].map(m=>m[1]))],seen=new Set<string>(queue);
  const found:any[]=[],images=new Set<string>();let logo="";
  for(let i=0;i<queue.length&&i<70;i++){
    const s=queue[i],j=await get(s).catch(()=>null);if(!j)continue;
    for(const m of j.text.matchAll(/\.\/([A-Za-z0-9_.-]+\.js)/g)){const n="/_next/static/chunks/"+m[1];if(!seen.has(n)){seen.add(n);queue.push(n)}}
    for(const m of j.text.matchAll(/.{0,160}scouting\/.{0,100}/g))if(/\.json|fetch/.test(m[0]))found.push([s,m[0]]);
    for(const m of j.text.matchAll(/[\w/.-]*brand\/[\w/.-]+/g))images.add(m[0]);
    if(s.includes("nflse-logo"))logo=j.text.slice(0,5000);
  }
  const icon=await get("/favicon.svg"),css=await get("/_next/static/css/index.CEV_vLc-.css").catch(()=>null);
  const board=JSON.parse((await get("/demo.json")).text),report=await get("/scouting/e02b3dc4944a3fe6.json"),R=JSON.parse(report.text),ids=new Set(board.players.map((p:any)=>p.id));
  const count=(k:string)=>board.players.filter((p:any)=>p[k]!=null&&p[k]!=="").length,entries=Object.entries(R) as [string,any][];
  const skill=board.players.filter((p:any)=>["QB","RB","WR","TE"].includes(p.sourcePosition||p.position));
  return Response.json({chunks:queue.length,found:found.slice(0,15),images:[...images],logo,icon:{status:icon.status,type:icon.type,size:icon.text.length,text:icon.text.slice(0,2500)},
    rootVars:(css?.text.match(/:root[^}]*\}/g)||[]).join("\n").slice(0,1500),
    board:{n:board.players.length,trevor:count("trevorRank"),connor:count("connorRank"),nflse:count("nflseRank")},
    skill:{n:skill.length,trevor:skill.filter((p:any)=>p.trevorRank!=null).length,connor:skill.filter((p:any)=>p.connorRank!=null).length,nflse:skill.filter((p:any)=>p.nflseRank!=null).length},
    report:{modified:report.modified,n:entries.length,missingFromBoard:entries.filter(([k])=>!ids.has(k)).length,keys:[...new Set(entries.flatMap(([,v])=>Object.keys(v)))],placeholders:entries.filter(([,v])=>/coming soon/i.test(v.trevor+v.connor)).length,
      skill:entries.filter(([k])=>skill.some((p:any)=>p.id===k)).map(([k,v])=>[k,String(v.trevor||"").length,String(v.connor||"").length,v.strengths?.length,v.development?.length,v.sources?.map((x:any)=>[x.host,x.episode,x.date,x.passage,x.url])])}});
}
