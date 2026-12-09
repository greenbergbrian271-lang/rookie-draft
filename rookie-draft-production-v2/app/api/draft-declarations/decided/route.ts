import {ensureTursoSchema,rows} from "@/lib/turso";
import {ensureDecisionSources,saveDecisionSources,loadTrackerUrl,hostOf,type DecisionSource} from "@/lib/draft-declarations";
import {readTracker,schoolsAgree,normalizePlayerName} from "@/lib/draft-tracker";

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
    const declared:any[]=[...byId.values()].map(x=>({...x,note:x.notes.join(" · ")}));
    const returning:any[]=(rows(await c.execute({sql:"select r.player_id as playerId,r.to_draft_class as toDraftClass,r.moved_at as movedAt,p.name,p.position,p.college,p.headshot_url as headshotUrl,p.jersey_number as jersey from returning_player_reports r join players p on p.id=r.player_id where r.from_draft_class=? and p.draft_class=r.to_draft_class order by p.position,p.name",args:[draftClass]})) as any[]).map(x=>({playerId:Number(x.playerId),name:x.name,position:x.position,college:x.college||"",headshotUrl:x.headshotUrl||"",jersey:x.jersey||"",toDraftClass:Number(x.toDraftClass),movedAt:x.movedAt,note:"Moved to the "+x.toDraftClass+" class"}));

    // Attach the sources behind each decision (clickable on the screen).
    await ensureDecisionSources(c);
    const stored=rows(await c.execute({sql:"select player_id as playerId,outlet,url,headline from draft_decision_sources where draft_class=? order by id",args:[draftClass]})) as any[];
    const src=new Map<number,DecisionSource[]>();
    for(const r of stored)(src.get(Number(r.playerId))||src.set(Number(r.playerId),[]).get(Number(r.playerId))!).push({outlet:r.outlet||hostOf(r.url),url:r.url,headline:r.headline||""});
    // All-star invites carry their own source link.
    const inv=rows(await c.execute({sql:"select i.player_id as playerId,i.game_key as gameKey,i.source_url as url from all_star_invites i join players p on p.id=i.player_id where p.draft_class=? and i.source_url is not null and i.source_url<>''",args:[draftClass]})) as any[];
    const invBy=new Map<number,DecisionSource[]>();
    for(const r of inv)(invBy.get(Number(r.playerId))||invBy.set(Number(r.playerId),[]).get(Number(r.playerId))!).push({outlet:"All-Star invite"+(r.gameKey?" ("+String(r.gameKey).replace(/[-_]/g," ")+")":""),url:r.url});
    // Players decided before sources were saved: if the note says the tracker was used, recover the tracker link and the player's announcement from it.
    const need=declared.filter(p=>!(src.get(p.playerId)||[]).length&&/tracker/i.test(String(p.note||"")));
    if(need.length){
      try{
        const url=await loadTrackerUrl(draftClass),read=url?await readTracker(url):null;
        if(read?.ok)for(const p of need){
          const e=read.entries.find(x=>normalizePlayerName(x.name)===normalizePlayerName(p.name)&&(!p.college||schoolsAgree(p.college,x.school)));
          if(!e)continue;
          const list:DecisionSource[]=[{outlet:hostOf(url)==="nfl.com"?"NFL.com tracker":hostOf(url),url}];
          if(e.url)list.push({outlet:"Announcement linked by the tracker",url:e.url});
          src.set(p.playerId,list);
          await saveDecisionSources(c,p.playerId,draftClass,"DECLARED",list).catch(()=>{});
        }
      }catch{}
    }
    for(const p of declared)p.sources=[...(src.get(p.playerId)||[]),...(invBy.get(p.playerId)||[])].filter((s,i,a)=>a.findIndex(y=>y.url===s.url)===i);
    for(const p of returning as any[])p.sources=src.get(p.playerId)||[];
    return Response.json({draftClass,declared,returning});
  }catch(e:any){return Response.json({error:e?.message||"Could not load decided players."},{status:500})}
}
