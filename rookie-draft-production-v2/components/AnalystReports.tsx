"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import type {AnalystTake,AnalystTakes,TakeRank} from "@/app/api/analyst-takes/route";
import styles from "./AnalystReports.module.css";

const WAITING="Awaiting upload";
function Rank({name,ranking,position,empty="Not ranked",grade}:{name:string;ranking:TakeRank|null;position:string;empty?:string;grade?:string|null}){
  const spot=ranking?.position?position+ranking.position:"",main=ranking?.overall?"#"+ranking.overall:spot;
  const detail=ranking?[ranking.overall?spot:"",ranking.fantasy?`#${ranking.fantasy} among QB, RB, WR, TE`:"",grade||""].filter(Boolean).join(" · "):empty;
  return <div className={"stat-tile "+styles.rank}><span>{name}</span><strong className={main?"":"muted"}>{main||"—"}</strong><small>{detail||empty}</small></div>;
}
const emptyFor=(t:AnalystTake)=>t.status==="waiting"?WAITING:t.status==="locked"?"Sign in to see":"Not ranked";
function Body({t,draftClass}:{t:AnalystTake;draftClass:number}){
  if(t.status==="waiting")return <p className="muted"><b>{WAITING}.</b> {t.outlet} usually comes out in late March or early April. <Link href="/data-center#analyst-reports">Upload the {draftClass} guide</Link></p>;
  if(t.status==="locked")return <p className="muted">Sign in to read uploaded reports.</p>;
  if(t.report)return <>{t.report.split("\n\n").map((p,i)=><p key={i}>{p}</p>)}</>;
  return <p className="muted">{t.status==="missing"&&t.outlet!=="NFLSE"?`Not in ${t.name}'s ${draftClass} list.`:"No written report yet."}</p>;
}

/** Outside opinions on a prospect. For reading only; nothing here feeds a grade. */
export default function AnalystReports({playerId}:{playerId:string|number}){
  const [data,setData]=useState<AnalystTakes|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;setData(null);setError("");
    fetch("/api/analyst-takes?playerId="+encodeURIComponent(String(playerId))).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j?.error);if(live)setData(j)})
      .catch(e=>{if(live)setError(e?.message||"Analyst reports are unavailable right now.")});
    return()=>{live=false};
  },[playerId]);
  if(error)return <div className="profile-pane"><div className="notice" role="alert">{error}</div></div>;
  if(!data)return <div className="profile-pane"><p className="muted">Loading analyst reports…</p></div>;
  return <div className={"profile-pane "+styles.pane}>
    {data.hasNflse&&<header className={styles.head}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <a href="https://nflseshow.com/big-board" target="_blank" rel="noreferrer"><img src="/nflse/wordmark.svg" alt="NFL Stock Exchange" width={96} height={33}/></a>
      {data.boardDate&&<small className="muted">Rankings as of {new Date(data.boardDate+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric"})} · not used in your grades</small>}
    </header>}
    {data.note&&<div className="notice">{data.note}</div>}
    <div className={styles.ranks}>
      {data.hasNflse&&<div className={"stat-tile "+styles.rank}><span>NFLSE projection</span><strong className={data.board?"":"muted"}>{data.board?.projection||"—"}</strong><small>{data.board?`#${data.board.rank} on the predictive board`:"Not on the board"}</small></div>}
      {data.hasNflse&&<Rank name="NFLSE Big Board" ranking={data.bigBoard} position={data.position}/>}
      {data.takes.map(t=><Rank key={t.key} name={t.name} ranking={t.ranking} grade={t.grade} position={data.position} empty={emptyFor(t)}/>)}
    </div>
    {data.reportsError&&<div className="notice">{data.reportsError}</div>}
    {data.takes.map(t=><article key={t.key} className={"card "+styles.take}>
      <h3>{t.name}{t.outlet&&<small className="muted"> · {t.outlet}</small>}</h3>
      <Body t={t} draftClass={data.draftClass}/>
      {t.clips.length>0&&<ul>{t.clips.map(c=><li key={c.url}><a href={c.url} target="_blank" rel="noreferrer">▶ {c.episode} at {c.time}</a> <small className="muted">{c.date}</small></li>)}</ul>}
    </article>)}
  </div>;
}
