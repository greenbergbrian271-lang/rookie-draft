import {trackerMatches,searchDecisions,ScanConfigError} from "@/lib/draft-declarations-scan";

export const maxDuration=60;

export async function POST(req:Request){
  try{
    const body=await req.json();
    const ids:number[]=(Array.isArray(body?.playerIds)?body.playerIds:[]).map(Number).filter(Boolean);
    if(body?.phase==="tracker")return Response.json(await trackerMatches(Number(body?.draftClass)||2027,ids));
    if(!process.env.GEMINI_API_KEY)return Response.json({error:"GEMINI_API_KEY is not configured for this deployment, so web scanning is unavailable."},{status:503});
    if(!ids.length)return Response.json({error:"playerIds required"},{status:400});
    return Response.json(await searchDecisions(ids));
  }catch(e:any){
    if(e instanceof ScanConfigError)return Response.json({error:e.message},{status:503});
    const msg=String(e?.message||"Scan failed");return Response.json({error:msg},{status:/RESOURCE_EXHAUSTED|\b429\b|rate/i.test(msg)?429:500});
  }
}
