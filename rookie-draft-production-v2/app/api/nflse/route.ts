import {ensureTursoSchema,rows} from "@/lib/turso";
import {loadNflseBoard} from "@/lib/nflse-board";
import {copiedFromNflse,matchPlayers,type DbPlayer} from "@/lib/nflse";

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
    const saved=rows(await c.execute({sql:"select e.player_id,e.value,e.commentary,e.updated_at from evaluations e join players p on p.id=e.player_id where p.draft_class=? and e.category='Draft Projection'",args:[draftClass]}));
    // `replaces` is a projection Brian once copied from NFLSE by hand. It stays saved, but the live rank is shown instead.
    const replaces=new Map<string,string>();
    for(const e of saved as any[]){const value=String(e.commentary??e.value??"").trim();if(value&&copiedFromNflse(value,String(e.updated_at??"")))replaces.set(String(e.player_id),value)}
    const {matches,unmatched,ambiguous,possible}=matchPlayers(players,board.players);
    return Response.json({source,
      values:Object.fromEntries([
        ...matches.map(m=>[String(m.playerId),{rank:m.nflse.rank,projection:m.projection,archetype:m.archetype,replaces:replaces.get(String(m.playerId))??null}]),
        ...unmatched.map(p=>[String(p.id),{rank:null,projection:null,archetype:null,replaces:null}]),
      ]),
      counts:{players:players.length,matched:matches.length},
      notOnBoard:unmatched.map(p=>({name:p.name,position:p.position,college:p.college})),
      ambiguous:ambiguous.map(a=>a.player.name),
      nameToCheck:possible.map(x=>({yours:x.player.name,nflse:x.candidate.name})),
    });
  }catch(e){return Response.json({error:e instanceof Error?e.message:"NFLSE is unavailable",values:{}},{status:502})}
}
