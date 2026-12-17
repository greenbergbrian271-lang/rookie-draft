import {ensureTursoSchema,rows} from "@/lib/turso";
import {loadNflseBoard} from "@/lib/nflse-board";
import {matchPlayers,type DbPlayer} from "@/lib/nflse";

export const maxDuration=30;

// GET ?draftClass=2027 -> NFLSE rank, projection and archetype per player, plus anyone it couldn't match. Saves nothing about players.
export async function GET(req:Request){
  const draftClass=Number(new URL(req.url).searchParams.get("draftClass")||2027);
  try{
    const {board,error}=await loadNflseBoard();
    const source={label:board.label,version:board.version,fetchedAt:board.fetchedAt,draftClass:board.draftClass,error};
    if(board.draftClass!==draftClass)return Response.json({source,values:{}});
    const c=await ensureTursoSchema();
    const players=rows(await c.execute({sql:"select id,name,position,college from players where draft_class=?",args:[draftClass]})) as unknown as DbPlayer[];
    const {matches,unmatched,ambiguous,possible}=matchPlayers(players,board.players);
    return Response.json({source,
      values:Object.fromEntries(matches.map(m=>[String(m.playerId),{rank:m.nflse.rank,projection:m.projection,archetype:m.archetype}])),
      counts:{players:players.length,matched:matches.length},
      notOnBoard:unmatched.map(p=>({name:p.name,position:p.position,college:p.college})),
      ambiguous:ambiguous.map(a=>a.player.name),
      nameToCheck:possible.map(x=>({yours:x.player.name,nflse:x.candidate.name})),
    });
  }catch(e){return Response.json({error:e instanceof Error?e.message:"NFLSE is unavailable",values:{}},{status:502})}
}
