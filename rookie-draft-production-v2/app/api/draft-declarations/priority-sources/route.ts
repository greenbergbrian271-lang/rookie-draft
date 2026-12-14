import {ensureTursoSchema,rows} from "@/lib/turso";
import {loadPrioritySources,savePrioritySources,parseSourceInput,priorityMatches} from "@/lib/draft-declarations-priority";

export const dynamic="force-dynamic";
export const maxDuration=60;

// GET -> the "check these sources first" list.
// GET ?try=@handle&draftClass=2027 -> read-only dry run of one X account (nothing saved), to check the reader works.
export async function GET(req:Request){
  try{
    const u=new URL(req.url),t=u.searchParams.get("try");
    if(t){
      const src=parseSourceInput(t);
      if(!src||src.kind!=="x")return Response.json({error:"try= takes an X handle"},{status:400});
      const draftClass=Number(u.searchParams.get("draftClass"))||2027,c=await ensureTursoSchema();
      const ids=(rows(await c.execute({sql:"select id from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",args:[draftClass]})) as any[]).map(r=>Number(r.id));
      const r=await priorityMatches(draftClass,ids,[src]);
      return Response.json({report:r.sources[0],found:r.results.map(f=>({playerId:f.playerId,decision:f.decision,confidence:f.confidence,summary:f.summary}))});
    }
    return Response.json({sources:await loadPrioritySources()})
  }
  catch(e:any){return Response.json({error:e?.message||"Could not load sources."},{status:500})}
}

// POST {action:"add",input} | {action:"remove",id} | {action:"test",id,draftClass}
export async function POST(req:Request){
  try{
    const x=await req.json().catch(()=>({})),c=await ensureTursoSchema();
    const list=await loadPrioritySources(c);
    if(x?.action==="add"){
      const src=parseSourceInput(String(x?.input||""));
      if(!src)return Response.json({error:"Enter an X handle (like @PeteThamel) or a public https link."},{status:400});
      if(list.some(s=>s.id===src.id))return Response.json({error:src.label+" is already on the list."},{status:400});
      const next=[...list,src];await savePrioritySources(c,next);return Response.json({ok:true,sources:next});
    }
    if(x?.action==="remove"){
      const next=list.filter(s=>s.id!==String(x?.id||""));await savePrioritySources(c,next);return Response.json({ok:true,sources:next});
    }
    if(x?.action==="test"){
      const src=list.find(s=>s.id===String(x?.id||""));if(!src)return Response.json({error:"Source not found."},{status:404});
      const draftClass=Number(x?.draftClass)||2027;
      const ids=(rows(await c.execute({sql:"select id from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",args:[draftClass]})) as any[]).map(r=>Number(r.id));
      const r=await priorityMatches(draftClass,ids,[src]);
      const names=new Map((rows(await c.execute({sql:"select id,name from players where draft_class=?",args:[draftClass]})) as any[]).map(p=>[Number(p.id),String(p.name)]));
      return Response.json({ok:true,report:r.sources[0],found:r.results.map(f=>({name:names.get(f.playerId)||"",decision:f.decision,confidence:f.confidence,summary:f.summary}))});
    }
    return Response.json({error:"Unknown action"},{status:400});
  }catch(e:any){return Response.json({error:e?.message||"Request failed"},{status:500})}
}
