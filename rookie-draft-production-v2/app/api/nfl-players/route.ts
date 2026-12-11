// Compact list of NFL players at fantasy positions (QB/RB/WR/TE) for site-wide player search.
// Source: Sleeper's full NFL player database (already cached by lib/nfl-card for 6 hours).
import {loadPlayerDb,FANTASY_POSITIONS} from "@/lib/nfl-card";
import {nflHeadshots} from "@/lib/nfl-headshots";

export const dynamic="force-dynamic";
export const maxDuration=30;

const POS=new Set<string>(FANTASY_POSITIONS);

type NflSearchPlayer={id:string;name:string;position:string;team:string|null;college:string|null;headshot:string;headshotFallback:string};

export async function GET(){
  try{
    const db=await loadPlayerDb();
    const players:(NflSearchPlayer&{rank:number})[]=[];
    for(const [id,p] of Object.entries(db)){
      const position=String(p?.position||"").toUpperCase();
      if(!POS.has(position))continue;
      // current NFL players only (on a team). Sleeper also flags long-retired players as "active" free agents,
      // so free agents are left out here; the search adds back any free agent on one of your rosters.
      if(!p.team)continue;
      const name=String(p.full_name||`${p.first_name||""} ${p.last_name||""}`).trim();
      if(!name)continue;
      players.push({id,name,position,team:p.team||null,college:p.college||null,...nflHeadshots(id,p.espn_id),rank:Number(p.search_rank)||999999});
    }
    players.sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name));
    return Response.json(players.map(({rank,...p})=>p),{headers:{"cache-control":"private, max-age=3600"}});
  }catch(e:any){
    return Response.json({error:"Could not load NFL players",detail:e?.message},{status:503});
  }
}
