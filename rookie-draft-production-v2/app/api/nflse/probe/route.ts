// Temporary, preview only. Removed before release.
export const maxDuration=300;
const UA={"user-agent":"RookieDraft/1.0 (personal scouting site)"};
export async function GET(req:Request){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const what=new URL(req.url).searchParams.get("what"),key=process.env.GEMINI_API_KEY||"";
  if(what==="logo"){
    const urls=["https://commons.wikimedia.org/wiki/Special:FilePath/The_Athletic_wordmark_black.svg","https://upload.wikimedia.org/wikipedia/commons/a/a0/The_Athletic_wordmark_black.svg","https://en.wikipedia.org/wiki/Special:FilePath/The_Athletic_wordmark_black.svg","https://www.nytimes.com/athletic/favicon.ico","https://theathletic.com/static/img/apple-touch-icon.png"];
    return Response.json(await Promise.all(urls.map(async u=>{try{const r=await fetch(u,{headers:UA}),t=await r.text();return [u,r.status,r.url,r.headers.get("content-type"),t.length,t.slice(0,160)]}catch(e:any){return [u,String(e?.message)]}})));
  }
  if(what==="athletic"){const r=await fetch("https://www.nytimes.com/athletic/nfl/",{headers:{"user-agent":"Mozilla/5.0"}}),t=await r.text();return Response.json({s:r.status,n:t.length,m:[...new Set(t.match(/https?:[^"'\s)]+(?:logo|icon)[^"'\s)]*/gi)||[])].slice(0,40)})}
  if(what==="models"){const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",{headers:{"x-goog-api-key":key}}),j=await r.json();return Response.json({s:r.status,m:(j.models||[]).filter((m:any)=>/flash/.test(m.name)).map((m:any)=>[m.name,m.inputTokenLimit,m.outputTokenLimit])})}
  return Response.json({});
}
