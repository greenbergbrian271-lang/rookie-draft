import {ensureTursoSchema,rows} from "@/lib/turso";
import {ANALYST_REPORTS_TABLE,checkAnalystUpload,findAnalystRow,isMissingTable} from "@/lib/analyst-reports";
import {playerNameKey} from "@/lib/player-name";

export const maxDuration=60;
const fail=(e:unknown,status=400)=>Response.json({error:e instanceof Error?e.message:"Something went wrong"},{status});

// GET -> what has been uploaded, per analyst and class.
export async function GET(){
  try{
    const c=await ensureTursoSchema();
    return Response.json({uploads:rows(await c.execute("select analyst,max(analyst_name) name,max(outlet) outlet,draft_class draftClass,count(*) players,sum(report is not null) reports,max(uploaded_at) uploadedAt from analyst_reports group by analyst,draft_class order by draft_class desc,name"))});
  }catch(e){return isMissingTable(e)?Response.json({uploads:[]}):fail(e,500)}
}

// POST {analyst,outlet,draftClass,rows,save} -> checks the rows against the site's players; with save, replaces that analyst's class.
export async function POST(req:Request){
  let upload;try{upload=checkAnalystUpload(await req.json().catch(()=>null))}catch(e){return fail(e)}
  const {analyst,draftClass,rows:list}=upload;
  try{
    const c=await ensureTursoSchema();
    const players=rows(await c.execute({sql:"select name,position,college from players where draft_class=?",args:[draftClass]})) as unknown as {name:string;position:string;college:string|null}[];
    const missing=players.filter(p=>!findAnalystRow(p,list));
    const result={analyst:analyst.name,draftClass,total:list.length,reports:list.filter(r=>r.report).length,players:players.length,matched:players.length-missing.length,missing:missing.map(p=>`${p.name} (${p.position}, ${p.college||"no school"})`),saved:false};
    const save=new URL(req.url).searchParams.get("save")==="1";
    if(save){
      const now=new Date().toISOString();
      await c.execute(ANALYST_REPORTS_TABLE);
      await c.batch([
        {sql:"delete from analyst_reports where analyst=? and draft_class=?",args:[analyst.key,draftClass]},
        ...list.map(r=>({sql:"insert into analyst_reports(analyst,analyst_name,outlet,draft_class,name_key,name,position,college,position_rank,overall_rank,grade,report,uploaded_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?)",
          args:[analyst.key,analyst.name,analyst.outlet||null,draftClass,playerNameKey(r.name),r.name,r.position,r.college,r.positionRank,r.overallRank,r.grade,r.report,now]})),
      ],"write");
      result.saved=true;
    }
    return Response.json(result);
  }catch(e){return fail(e,500)}
}

export async function DELETE(req:Request){
  const q=new URL(req.url).searchParams,analyst=q.get("analyst"),draftClass=Number(q.get("draftClass"));
  if(!analyst||!draftClass)return fail(new Error("analyst and draftClass are required"));
  try{const c=await ensureTursoSchema();await c.execute({sql:"delete from analyst_reports where analyst=? and draft_class=?",args:[analyst,draftClass]});return Response.json({ok:true})}catch(e){return fail(e,500)}
}
