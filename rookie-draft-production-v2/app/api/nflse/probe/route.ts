// Temporary, preview only. Removed before release.
import {ensureTursoSchema,rows} from "@/lib/turso";
import {askReader,cleanRead,htmlToText,readerPrompt,videoPart,youtubeId} from "@/lib/analyst-reader";
import {fetchPublicPage} from "@/lib/safe-fetch";
export const maxDuration=300;
const OK=["https://www.si.com/nfl/2027-nfl-draft-top-50-prospects-after-college-football-regular-season","https://walterfootball.com/wrrankings2027.php","https://www.nbcsports.com/college-football/news/2027-nfl-draft-connor-rogers-preseason-top-50-rankings","https://pff.com/news/draft-early-2027-wide-receiver-rankings","https://www.youtube.com/watch?v=CkTg9iMnMgE","https://www.youtube.com/watch?v=AukEkMaTWVs"];
export async function GET(req:Request){
  if(process.env.VERCEL_ENV!=="preview")return new Response(null,{status:404});
  const q=new URL(req.url).searchParams,link=OK[Number(q.get("n"))],t=Date.now();if(!link)return Response.json({});
  try{
    const c=await ensureTursoSchema(),known=rows(await c.execute("select name from players where draft_class=2027")).map((p:any)=>p.name),id=youtubeId(link),analyst=q.get("a")||"";
    if(id){const a=await askReader([videoPart(id),{text:readerPrompt({kind:"video",analyst,draftClass:2027,known})}],true);return Response.json({ms:Date.now()-t,model:a.model,tokens:a.tokens,...cleanRead(a.json)})}
    const p=await fetchPublicPage(link),h=htmlToText(p.body);if(p.status!==200)return Response.json({status:p.status,n:h.text.length});
    const a=await askReader([{text:readerPrompt({kind:"text",analyst,draftClass:2027,known})+"\n\nDOCUMENT:\n"+h.text}]);
    return Response.json({ms:Date.now()-t,title:h.title,chars:h.text.length,model:a.model,tokens:a.tokens,...cleanRead(a.json,h.text)});
  }catch(e:any){return Response.json({ms:Date.now()-t,error:e?.message})}
}
