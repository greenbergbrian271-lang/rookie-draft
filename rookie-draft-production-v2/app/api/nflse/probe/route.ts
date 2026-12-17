// Temporary, preview only: finds where NFLSE keeps its logo and current scouting reports. Removed before release.
export const maxDuration=60;
export async function GET(){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const base="https://nflseshow.com",get=async(p:string)=>{const r=await fetch(new URL(p,base),{cache:"no-store",headers:{"user-agent":"RookieDraft/1.0"},signal:AbortSignal.timeout(15000)});return {status:r.status,type:r.headers.get("content-type"),modified:r.headers.get("last-modified"),text:await r.text()}};
  const html=await get("/draft"),scripts=[...html.text.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m=>m[1]).filter(s=>s.startsWith("/")||s.includes("nflseshow"));
  const found=new Set<string>(),images=new Set<string>(),sizes:any={};
  for(const s of scripts.slice(0,8)){const j=await get(s);sizes[s]=j.text.length;for(const m of j.text.matchAll(/.{60}\/?scouting\/.{80}/g))found.add(m[0]);for(const m of j.text.matchAll(/["'`]([^"'`\s]+\.(?:png|svg|webp))["'`]/g))images.add(m[1])}
  return Response.json({head:html.text.slice(0,6000),sizes,found:[...found].slice(0,20),images:[...images].slice(0,60)});
}
