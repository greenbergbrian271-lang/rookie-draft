"use client";
import Papa from "papaparse";
import {useEffect,useState} from "react";
import {parseAnalystCsv,parseBeast,type AnalystRow,type PdfText} from "@/lib/beast-parse";
import styles from "./AnalystReports.module.css";

type Upload={analyst:string;name:string;outlet:string|null;draftClass:number;players:number;reports:number;uploadedAt:string};
type Check={analyst:string;draftClass:number;total:number;reports:number;players:number;matched:number;missing:string[];saved:boolean};
const TEMPLATE="Name,Position,School,Rank,Position Rank,Grade,Report\n";

/** Reads the guide on this device; the PDF itself is never uploaded. Stops after the tight ends. */
async function readPdf(file:File,progress:(s:string)=>void):Promise<PdfText[][]>{
  const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs",import.meta.url).toString();
  const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}),doc=await task.promise,pages:PdfText[][]=[];
  try{
    for(let n=1;n<=doc.numPages;n++){
      if(n%10===1)progress(`Reading page ${n} of ${doc.numPages}…`);
      const page=await doc.getPage(n),content=await page.getTextContent();
      const items=content.items.flatMap((i:any)=>typeof i.str==="string"?[{s:i.str as string,x:i.transform[4] as number,y:i.transform[5] as number,h:i.height as number}]:[]);
      page.cleanup();
      if(items.some(i=>i.h>=19&&/^OFFENSIVE (TACKLES|LINEMEN)$/.test(i.s.trim())))break;
      pages.push(items);
    }
  }finally{await task.destroy()}
  return pages;
}

export default function AnalystUpload(){
  const [uploads,setUploads]=useState<Upload[]>([]),[kind,setKind]=useState<"beast"|"csv">("beast"),[name,setName]=useState(""),[outlet,setOutlet]=useState(""),[draftClass,setDraftClass]=useState(2027);
  const [rows,setRows]=useState<AnalystRow[]|null>(null),[file,setFile]=useState(""),[check,setCheck]=useState<Check|null>(null),[busy,setBusy]=useState(""),[error,setError]=useState("");
  const load=()=>fetch("/api/analyst-reports",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(j=>setUploads(j?.uploads||[])).catch(()=>{});
  useEffect(()=>{void load();if(location.hash==="#analyst-reports")document.getElementById("analyst-reports")?.scrollIntoView()},[]);
  const reset=()=>{setRows(null);setCheck(null);setError("");setFile("")};
  const who=kind==="beast"?"Dane Brugler":name.trim();

  async function send(list:AnalystRow[],year:number,save:boolean){
    const r=await fetch("/api/analyst-reports"+(save?"?save=1":""),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({analyst:who,outlet,draftClass:year,rows:list})}),j=await r.json().catch(()=>null);
    if(!r.ok)throw new Error(r.status===401?"Sign in first, then choose the file again.":j?.error||"The upload didn't go through");
    setCheck(j);if(save)await load();
  }
  async function choose(f:File|undefined){
    if(!f)return;reset();setFile(f.name);
    try{
      let list:AnalystRow[],year=draftClass;
      if(kind==="beast"){
        setBusy("Opening the PDF…");
        const parsed=parseBeast(await readPdf(f,setBusy));
        if(parsed.rows.filter(r=>r.report).length<20)throw new Error("This doesn't read like The Beast, or its layout has changed. Nothing was saved.");
        if(parsed.problems.length)throw new Error(`${parsed.problems.length} ranked players couldn't be read (${parsed.problems.slice(0,3).join(", ")}…), so nothing was saved.`);
        list=parsed.rows;if(parsed.draftClass){year=parsed.draftClass;setDraftClass(year)}
      }else{
        if(!who)throw new Error("Enter the analyst's name first");
        list=parseAnalystCsv(Papa.parse<Record<string,unknown>>(await f.text(),{header:true,skipEmptyLines:true}).data);
        if(!list.length)throw new Error("No QBs, RBs, WRs or TEs were found. The file needs Name and Position columns.");
      }
      setBusy("Matching players…");setRows(list);await send(list,year,false);
    }catch(e){setRows(null);setError(e instanceof Error?e.message:"That file couldn't be read")}finally{setBusy("")}
  }
  async function act(label:string,fn:()=>Promise<void>){setBusy(label);setError("");try{await fn()}catch(e){setError(e instanceof Error?e.message:"Something went wrong")}finally{setBusy("")}}
  const changeClass=(y:number)=>{setDraftClass(y);if(rows&&y>=2020&&y<=2040)void act("Matching players…",()=>send(rows,y,false))};
  const replacing=uploads.find(u=>check&&u.name===check.analyst&&u.draftClass===check.draftClass);

  return <div className="card" id="analyst-reports">
    <h2>Analyst reports</h2>
    <p className="muted">Upload a draft guide or rankings, and they show on each player&apos;s Analyst Reports tab. They never change your grades. Trevor and Connor update on their own from NFLSE.</p>
    <div className="stat-grid">
      <label>Analyst<select value={kind} disabled={!!busy} onChange={e=>{reset();setKind(e.target.value as "beast"|"csv")}}><option value="beast">Dane Brugler, The Athletic · The Beast (PDF)</option><option value="csv">Someone else (CSV)</option></select></label>
      {kind==="csv"&&<><label>Analyst&apos;s name<input value={name} onChange={e=>{setName(e.target.value);setCheck(null);setRows(null)}}/></label><label>Outlet (optional)<input value={outlet} onChange={e=>setOutlet(e.target.value)}/></label></>}
      <label>Draft class<input type="number" min="2020" max="2040" value={draftClass} disabled={!!busy} onChange={e=>changeClass(Number(e.target.value))}/></label>
    </div>
    <label className={styles.drop}><b>{file||(kind==="beast"?"Choose the Beast PDF":"Choose a CSV")}</b>
      <span className="muted">{kind==="beast"?"Picks up the rank, round grade and summary for every QB, RB, WR and TE. The draft class is read from the file.":"Columns: Name, Position, School, Rank, Position Rank, Grade, Report. Only Name and Position are required."}</span>
      <input type="file" disabled={!!busy} accept={kind==="beast"?"application/pdf,.pdf":".csv,text/csv"} onChange={e=>{const f=e.target.files?.[0];e.target.value="";void choose(f)}}/></label>
    {kind==="csv"&&<p><a href={"data:text/csv;charset=utf-8,"+encodeURIComponent(TEMPLATE)} download="analyst-rankings-template.csv">Download a blank template</a></p>}
    {busy&&<p role="status">{busy}</p>}{error&&<p role="alert" style={{color:"var(--red)"}}>{error}</p>}
    {check&&<div className="notice">
      <b>{check.saved?"Saved":"Ready to save"}: {check.analyst}, {check.draftClass} class</b>
      <p>{check.total} players read, {check.reports} with a written report. {check.matched} of your {check.players} players in this class are on it.</p>
      {check.missing.length>0&&<details><summary>{check.missing.length} of your players aren&apos;t on it</summary><p>{check.missing.join(" · ")}</p></details>}
      {!check.saved&&rows&&<button disabled={!!busy} onClick={()=>void act("Saving…",()=>send(rows,draftClass,true))}>{replacing?"Replace the saved version":"Save to player cards"}</button>}
    </div>}
    {uploads.length>0&&<div className={styles.uploads}>{uploads.map(u=><div key={u.analyst+u.draftClass} className="list-row"><b>{u.name}</b><span>{u.draftClass} class</span><span className="muted">{u.players} players · {u.reports} reports · {new Date(u.uploadedAt).toLocaleDateString()}</span>
      <button className="ghost" disabled={!!busy} onClick={()=>{if(confirm(`Remove ${u.name}'s ${u.draftClass} reports?`))void act("Removing…",async()=>{const r=await fetch(`/api/analyst-reports?analyst=${encodeURIComponent(u.analyst)}&draftClass=${u.draftClass}`,{method:"DELETE"});if(!r.ok)throw new Error("Couldn't remove it");setCheck(null);await load()})}}>Remove</button></div>)}</div>}
  </div>;
}
