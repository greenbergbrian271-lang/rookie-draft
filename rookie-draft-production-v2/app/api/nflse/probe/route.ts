// Temporary, preview only. Removed before release.
export async function GET(){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const j=await (await fetch("https://nflseshow.com/demo.json",{cache:"no-store"})).json();
  return Response.json(j.players.map((p:any)=>[p.name,p.sourcePosition||p.position,p.school,p.predictiveRank,p.trevorRank,p.connorRank,p.nflseRank,p.inactive?1:0,p.class]));
}
