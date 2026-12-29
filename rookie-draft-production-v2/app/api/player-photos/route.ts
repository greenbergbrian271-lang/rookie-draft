// Headshots for players in a locked class who have none saved. Locked player records are never written to:
// what ESPN returns is kept in the cache, one list per class. "" means looked up and not found.
import {ensureTursoSchema,rows} from "@/lib/turso";
import {resolvePlayerMedia} from "@/lib/college-team";
import {cacheGet,cacheSet} from "@/lib/cache";

export const dynamic="force-dynamic";
export const maxDuration=60;
const BATCH=24,TTL=90*86400;

export async function GET(req:Request){
  try{
    const draftClass=Number(new URL(req.url).searchParams.get("draftClass"));
    if(!Number.isInteger(draftClass)||draftClass<2000||draftClass>2100)return Response.json({error:"Valid draftClass required."},{status:400});
    const c=await ensureTursoSchema();
    const locked=rows(await c.execute({sql:"select is_locked from draft_class_state where draft_class=?",args:[draftClass]}))[0] as any;
    if(Number(locked?.is_locked||0)!==1)return Response.json({photos:{},remaining:0});
    const missing=rows(await c.execute({sql:"select id,name,college from players where draft_class=? and (headshot_url is null or trim(headshot_url)='') order by watch_order,id",args:[draftClass]})) as any[];
    const key="player-photos:"+draftClass,found=(await cacheGet<Record<string,string>>(key))||{};
    const todo=missing.filter(p=>found[String(p.id)]===undefined),batch=todo.slice(0,BATCH);
    let failed=0;
    for(let i=0;i<batch.length;i+=6)await Promise.all(batch.slice(i,i+6).map(async p=>{
      try{found[String(p.id)]=(await resolvePlayerMedia(String(p.name),String(p.college||""))).url||""}catch{failed++}
    }));
    if(batch.length>failed)await cacheSet(key,found,TTL);
    // A whole batch failing means ESPN is unreachable: stop, and let a later visit try again.
    const remaining=failed===batch.length?0:todo.length-batch.length;
    return Response.json({photos:Object.fromEntries(Object.entries(found).filter(([,url])=>url)),remaining});
  }catch(e:any){return Response.json({error:"Could not load photos",detail:e?.message},{status:500})}
}
