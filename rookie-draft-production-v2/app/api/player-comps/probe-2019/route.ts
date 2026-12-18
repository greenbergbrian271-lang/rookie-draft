// Temporary, preview only: lists 2019 rookies who scored fantasy points, for the comp backfill. Removed before release.
import {loadPlayerDb,loadState} from "@/lib/nfl-card";
import {seasonRecords} from "@/lib/comp-outcomes";
export const maxDuration=300;
export async function GET(){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const [state,db]=await Promise.all([loadState(),loadPlayerDb()]),current=Number(state?.season)||2026,seasons:Record<number,Map<string,any>>={};
  for(let s=2018;s<=current;s++)seasons[s]=await seasonRecords(s,state,db);
  const out:any[]=[];
  for(const [id,p] of Object.entries(db as Record<string,any>)){
    if(!["QB","RB","WR","TE"].includes(p?.position))continue;
    if(seasons[2018].get(id)?.[3]>0)continue;
    let pts=0,first=0;for(let s=2019;s<=current;s++){const r=seasons[s].get(id);if(r&&r[3]>0){pts+=r[3];first||=s}}
    if(first!==2019)continue;
    out.push([p.full_name,p.position,p.college,p.years_exp,Math.round(pts*10)/10,p.status]);
  }
  return Response.json(out.sort((a,b)=>b[4]-a[4]));
}
