// Temporary, preview only. Removed before release.
export const maxDuration=60;
export async function GET(){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const base="https://nflseshow.com",get=async(p:string)=>{const r=await fetch(new URL(p,base),{cache:"no-store",headers:{"user-agent":"RookieDraft/1.0"},signal:AbortSignal.timeout(15000)});return {status:r.status,text:await r.text()}};
  const queue:string[]=[],seen=new Set<string>(),add=(t:string)=>{for(const m of t.matchAll(/([A-Za-z0-9_~.-]+\.js)["'`]/g)){const n="/_next/static/chunks/"+m[1].replace(/^\.?\//,"");if(!seen.has(n)){seen.add(n);queue.push(n)}}};
  const pages:any={};for(const p of ["/draft","/big-board"]){const h=await get(p);pages[p]=h.text.length;add(h.text.replace(/chunks\//g,"\"chunks/").replace(/"chunks\//g,""));for(const m of h.text.matchAll(/.{80}scouting.{80}/g))pages[p+"#"+Object.keys(pages).length]=m[0]}
  const found:any[]=[];let read=0;
  while(queue.length&&read<260){
    const batch=queue.splice(0,20);read+=batch.length;
    const got=await Promise.all(batch.map(async s=>[s,await get(s).catch(()=>null)] as const));
    for(const [s,j] of got){if(!j||j.status!==200)continue;add(j.text);for(const m of j.text.matchAll(/.{0,140}(?:e02b3dc4944a3fe6|[`"'/]scouting[/`"']|scoutingUrl|scoutingNotes|scouting-notes).{0,140}/g))found.push([s,m[0].slice(0,300)])}
  }
  return Response.json({pages,read,found:found.slice(0,25),wordmark:(await get("/brand/wordmark.svg")).text.slice(0,9000),riser:(await get("/brand/riser.svg")).text.slice(0,1500)});
}
