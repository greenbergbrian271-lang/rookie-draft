import {cookies} from "next/headers";
import {ensureTursoSchema,rows} from "@/lib/turso";
import {ADMIN_COOKIE,verifyAdminToken} from "@/lib/admin-auth";
import {BRUGLER,findAnalystRow,isMissingTable} from "@/lib/analyst-reports";
import {playerNameKey} from "@/lib/player-name";
import {loadNflseBoard} from "@/lib/nflse-board";
import {loadNflseReports} from "@/lib/nflse-reports";
import {matchPlayers,projectionFromRank,type DbPlayer,type ReportClip} from "@/lib/nflse";

export const maxDuration=60;

export type TakeRank={overall:number|null;position:number|null;fantasy:number|null};
/** waiting = nothing uploaded for this class yet; missing = the analyst's list doesn't have him; locked = sign in to read. */
export type AnalystTake={key:string;name:string;outlet:string;status:"ready"|"waiting"|"missing"|"locked";ranking:TakeRank|null;grade:string|null;report:string|null;clips:ReportClip[]};
export type AnalystTakes={position:string;draftClass:number;board:{rank:number;projection:string|null}|null;bigBoard:TakeRank|null;hasNflse:boolean;boardDate:string|null;note:string|null;reportsError:string|null;takes:AnalystTake[]};

/** Uploaded guides for this class. Brugler always has a place, even before his guide is uploaded. */
async function uploadedTakes(c:any,player:DbPlayer,draftClass:number,signedIn:boolean):Promise<AnalystTake[]>{
  let sets:any[]=[];
  try{sets=rows(await c.execute({sql:"select analyst,max(analyst_name) name,max(outlet) outlet from analyst_reports where draft_class=? group by analyst order by name",args:[draftClass]}))}catch(e){if(!isMissingTable(e))throw e}
  if(!sets.some(s=>s.analyst===BRUGLER.key))sets.unshift({analyst:BRUGLER.key,name:BRUGLER.name,outlet:BRUGLER.outlet,waiting:true});
  return Promise.all(sets.map(async s=>{
    const base={key:String(s.analyst),name:String(s.name),outlet:s.analyst===BRUGLER.key?BRUGLER.outlet:String(s.outlet||""),ranking:null,grade:null,report:null,clips:[]};
    if(s.waiting)return {...base,status:"waiting" as const};
    if(!signedIn)return {...base,status:"locked" as const};
    // Same last-name start is enough to catch one-letter spelling differences without reading the whole guide.
    const key=playerNameKey(player.name),list=rows(await c.execute({sql:"select name,position,college,position_rank,overall_rank,grade,report from analyst_reports where analyst=? and draft_class=? and (name_key=? or substr(name_key,1,2)=?)",args:[s.analyst,draftClass,key,key.slice(0,2)]})) as any[];
    const hit=findAnalystRow(player,list);
    return hit?{...base,status:"ready" as const,ranking:{overall:hit.overall_rank,position:hit.position_rank,fantasy:null},grade:hit.grade,report:hit.report}:{...base,status:"missing" as const};
  }));
}

// GET ?playerId= -> what outside analysts say. Display only: none of it is saved to the player or used in a grade.
export async function GET(req:Request){
  const id=new URL(req.url).searchParams.get("playerId");
  if(!id)return Response.json({error:"playerId is required"},{status:400});
  try{
    const c=await ensureTursoSchema(),player=rows(await c.execute({sql:"select id,name,position,college,draft_class from players where id=?",args:[id]}))[0] as unknown as DbPlayer&{draft_class:number};
    if(!player)return Response.json({error:"Player not found"},{status:404});
    const draftClass=Number(player.draft_class),signedIn=verifyAdminToken((await cookies()).get(ADMIN_COOKIE)?.value);
    const out:AnalystTakes={position:player.position,draftClass,board:null,bigBoard:null,hasNflse:false,boardDate:null,note:null,reportsError:null,takes:[]};
    const uploads=uploadedTakes(c,player,draftClass,signedIn);
    // NFLSE only covers one class at a time. Finished classes skip it; players moved to a later class may still be on its board.
    const nflse=draftClass>=2027?await Promise.all([loadNflseBoard(),loadNflseReports().catch((e:Error)=>e)]).catch((e:Error)=>e):null;
    if(nflse instanceof Error)out.note="NFLSE couldn't be reached right now.";
    else if(nflse){
      const [{board},reports]=nflse,hit=matchPlayers([player],board.players).matches[0]?.nflse,report=hit&&!(reports instanceof Error)?reports[hit.id]:undefined;
      if(draftClass>=board.draftClass){
        out.hasNflse=true;out.boardDate=board.version.match(/\d{4}-\d\d-\d\d/)?.[0]??null;
        if(hit){out.board={rank:hit.rank,projection:projectionFromRank(hit.rank)};out.bigBoard=hit.bigBoard;if(reports instanceof Error)out.reportsError="Scouting reports couldn't be loaded from NFLSE right now."}
        else if((board.removed||[]).some(r=>r.position===player.position&&playerNameKey(r.name)===playerNameKey(player.name)))out.note=`NFLSE took ${player.name} off its ${board.draftClass} board, so it has no current ranks or projection for him.`;
        else out.note=`${player.name} isn't on NFLSE's ${board.draftClass} board. If they add him, his ranks and projection will show up here.`;
        if(hit&&draftClass>board.draftClass)out.note=`These ranks are from NFLSE's ${board.draftClass} board. You have him in the ${draftClass} class.`;
        for(const key of ["trevor","connor"] as const)out.takes.push({key,name:key==="trevor"?"Trevor Sikkema":"Connor Rogers",outlet:"NFLSE",status:hit?"ready":"missing",ranking:hit?.[key]??null,grade:null,report:report?.[key].text??null,clips:report?.[key].clips??[]});
      }
    }
    out.takes.push(...await uploads);
    return Response.json(out);
  }catch(e){return Response.json({error:e instanceof Error?e.message:"Analyst reports are unavailable"},{status:502})}
}
