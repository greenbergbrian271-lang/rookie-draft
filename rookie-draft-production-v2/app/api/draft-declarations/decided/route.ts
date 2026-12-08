import {ensureTursoSchema,rows} from "@/lib/turso";

export const dynamic="force-dynamic";

// GET ?draftClass=2027 -> players whose status is already decided for that class.
// Declared = DECLARES or ALL_STAR tag. Returning = moved out of that class by the returning-player flow.
export async function GET(req:Request){
  try{
    const draftClass=Number(new URL(req.url).searchParams.get("draftClass")||0);
    if(!draftClass)return Response.json({error:"draftClass required"},{status:400});
    const c=await ensureTursoSchema();
    const tagRows=rows(await c.execute({sql:"select w.player_id as playerId,w.tag,w.detail,w.updated_at as updatedAt,p.name,p.position,p.college,p.headshot_url as headshotUrl,p.jersey_number as jersey,p.watch_order as watchOrder from workflow_tags w join players p on p.id=w.player_id where w.tag in ('DECLARES','ALL_STAR') and p.draft_class=? order by p.position,p.watch_order,p.name",args:[draftClass]})) as any[];
    const byId=new Map<number,any>();
    for(const r of tagRows){
      const id=Number(r.playerId),note=r.tag==="ALL_STAR"?"All-Star invite"+(r.detail?": "+String(r.detail):""):String(r.detail||"").replace(/^Yes\s*·?\s*/i,"").trim();
      const cur=byId.get(id);
      if(cur){if(note&&!cur.notes.includes(note))cur.notes.push(note);continue}
      byId.set(id,{playerId:id,name:r.name,position:r.position,college:r.college||"",headshotUrl:r.headshotUrl||"",jersey:r.jersey||"",watchOrder:r.watchOrder,updatedAt:r.updatedAt,notes:note?[note]:[]});
    }
    const declared=[...byId.values()].map(x=>({...x,note:x.notes.join(" · ")}));
    const returning=(rows(await c.execute({sql:"select r.player_id as playerId,r.to_draft_class as toDraftClass,r.moved_at as movedAt,p.name,p.position,p.college,p.headshot_url as headshotUrl,p.jersey_number as jersey from returning_player_reports r join players p on p.id=r.player_id where r.from_draft_class=? and p.draft_class=r.to_draft_class order by p.position,p.name",args:[draftClass]})) as any[]).map(x=>({playerId:Number(x.playerId),name:x.name,position:x.position,college:x.college||"",headshotUrl:x.headshotUrl||"",jersey:x.jersey||"",toDraftClass:Number(x.toDraftClass),movedAt:x.movedAt,note:"Moved to the "+x.toDraftClass+" class"}));
    return Response.json({draftClass,declared,returning});
  }catch(e:any){return Response.json({error:e?.message||"Could not load decided players."},{status:500})}
}
