import {ensureTursoSchema,rows} from "@/lib/turso";
import {loadNflseBoard} from "@/lib/nflse-board";
import {loadNflseReports} from "@/lib/nflse-reports";
import {matchPlayers,type DbPlayer,type Ranking,type ReportClip} from "@/lib/nflse";

export const maxDuration=60;

// One entry per analyst. To add another (Dane Brugler's The Beast, say), append his entry; the tab draws whatever is here.
export type AnalystTake={key:string;name:string;outlet:string;ranking:Ranking|null;report:string|null;clips:ReportClip[]};
export type AnalystTakes={position:string;takes:AnalystTake[];bigBoard:{name:string;ranking:Ranking|null}|null;boardDate:string|null;reportsError:string|null;reason:string|null};

// GET ?playerId= -> what outside analysts say. Display only: none of it is saved to the player or used in a grade.
export async function GET(req:Request){
  const id=new URL(req.url).searchParams.get("playerId");
  if(!id)return Response.json({error:"playerId is required"},{status:400});
  try{
    const c=await ensureTursoSchema(),player=rows(await c.execute({sql:"select id,name,position,college,draft_class from players where id=?",args:[id]}))[0] as unknown as DbPlayer&{draft_class:number};
    if(!player)return Response.json({error:"Player not found"},{status:404});
    const none=(reason:string):AnalystTakes=>({position:player.position,takes:[],bigBoard:null,boardDate:null,reportsError:null,reason});
    const [{board},reports]=await Promise.all([loadNflseBoard(),loadNflseReports().catch((e:Error)=>e)]);
    if(board.draftClass!==Number(player.draft_class))return Response.json(none(`NFLSE is covering the ${board.draftClass} class right now.`));
    const {matches,possible}=matchPlayers([player],board.players),hit=matches[0]?.nflse;
    if(!hit)return Response.json(none(possible.length?`NFLSE doesn't list ${player.name}, but it has ${possible[0].candidate.name}. If that's him, match the spelling and his takes will show here.`:`NFLSE hasn't ranked ${player.name} yet.`));
    const report=reports instanceof Error?null:reports[hit.id];
    return Response.json({position:player.position,reason:null,boardDate:board.version.match(/\d{4}-\d\d-\d\d/)?.[0]??null,
      reportsError:reports instanceof Error?"Scouting reports couldn't be loaded from NFLSE right now.":null,
      bigBoard:{name:"NFLSE Big Board",ranking:hit.bigBoard},
      takes:[
        {key:"trevor",name:"Trevor Sikkema",outlet:"NFLSE",ranking:hit.trevor,report:report?.trevor.text??null,clips:report?.trevor.clips??[]},
        {key:"connor",name:"Connor Rogers",outlet:"NFLSE",ranking:hit.connor,report:report?.connor.text??null,clips:report?.connor.clips??[]},
      ]} satisfies AnalystTakes);
  }catch(e){return Response.json({error:e instanceof Error?e.message:"Analyst takes are unavailable"},{status:502})}
}
