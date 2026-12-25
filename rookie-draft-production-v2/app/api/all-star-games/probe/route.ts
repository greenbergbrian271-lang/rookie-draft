// TEMPORARY: compares ways of reading the bowls' X accounts. Removed before release.
import {searchNews} from "@/lib/draft-declarations-news";
export const dynamic="force-dynamic";
export const maxDuration=60;
const UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
async function get(url:string,headers:Record<string,string>={}){const t=Date.now();try{const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(25000),headers:{"user-agent":UA,...headers}});const text=await r.text();return {status:r.status,ms:Date.now()-t,len:text.length,text}}catch(e:any){return {status:0,ms:Date.now()-t,len:0,text:String(e?.message||e)}}}
export async function GET(){
  if(process.env.VERCEL_ENV!=="preview")return new Response("Not found",{status:404});
  const out:any={};
  await Promise.all(["Hula_Bowl","TheAmericanBowl"].map(async h=>{
    const [a,b,s,site]=await Promise.all([get("https://r.jina.ai/https://x.com/"+h,{"user-agent":"rookie-draft-all-star-invites/1.0"}),get("https://r.jina.ai/https://x.com/"+h,{"x-no-cache":"true","x-timeout":"20"}),get("https://syndication.twitter.com/srv/timeline-profile/screen-name/"+h),get("https://unavatar.io/x/"+h)]);
    out[h]={jina:{...a,text:a.text.slice(0,9000)},jinaFresh:{...b,text:b.text.slice(0,2500)},synd:{status:s.status,len:s.len,ms:s.ms}};
    const m=/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(s.text);
    if(m)try{const es=JSON.parse(m[1])?.props?.pageProps?.timeline?.entries||[];out[h].synd.posts=es.map((e:any)=>e?.content?.tweet).filter(Boolean).map((t:any)=>({id:t.id_str,at:t.created_at,text:(t.full_text||t.text||"").slice(0,240),m:(t.entities?.user_mentions||[]).map((x:any)=>x.screen_name+"="+x.name)}))}catch(e:any){out[h].synd.err=String(e)}else out[h].synd.head=s.text.slice(0,300);
  }));
  out.tweet=await get("https://cdn.syndication.twimg.com/tweet-result?id=2133393618694291759&lang=en&token=a");
  out.news={};
  for(const q of ['"Hula Bowl" 2027 accepts','"Hula Bowl" invite when:40d','"American Bowl" accepts invite when:40d'])try{out.news[q]=(await searchNews(q)).map(x=>x.date+" "+x.host+" | "+x.title)}catch(e:any){out.news[q]=String(e?.message)}
  for(const q of ["Hula_Bowl officially accepted his invite to the 2027 Hula Bowl","TheAmericanBowl officially accepted his invitation to the 2027 American Bowl"]){const r=await get("https://www.bing.com/search?format=rss&count=50&q="+encodeURIComponent(q));out["bing "+q]={...r,text:r.text.slice(0,3000)}}
  return Response.json(out);
}
