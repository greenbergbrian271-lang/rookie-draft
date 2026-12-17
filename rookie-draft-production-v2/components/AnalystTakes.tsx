"use client";
import {useEffect,useState} from "react";
import type {AnalystTakes as Takes} from "@/app/api/analyst-takes/route";
import type {Ranking} from "@/lib/nflse";
import styles from "./AnalystTakes.module.css";

function Rank({name,ranking,position}:{name:string;ranking:Ranking|null;position:string}){
  return <div className={"stat-tile "+styles.rank}><span>{name}</span>{ranking
    ?<><strong>#{ranking.overall}</strong><small>{ranking.position?`${position}${ranking.position} · `:""}#{ranking.fantasy} among QB, RB, WR, TE</small></>
    :<><strong className="muted">—</strong><small>Not ranked</small></>}</div>;
}

/** Outside opinions on a prospect. For reading only; nothing here feeds a grade. */
export default function AnalystTakes({playerId}:{playerId:string|number}){
  const [data,setData]=useState<Takes|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    let live=true;setData(null);setError("");
    fetch("/api/analyst-takes?playerId="+encodeURIComponent(String(playerId))).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j?.error);if(live)setData(j)})
      .catch(e=>{if(live)setError(e?.message||"Analyst takes are unavailable right now.")});
    return()=>{live=false};
  },[playerId]);
  if(error)return <div className="profile-pane"><div className="notice" role="alert">{error}</div></div>;
  if(!data)return <div className="profile-pane"><p className="muted">Loading analyst takes…</p></div>;
  if(data.reason)return <div className="profile-pane"><div className="empty">{data.reason}</div></div>;
  return <div className={"profile-pane "+styles.pane}>
    <header className={styles.head}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <a href="https://nflseshow.com/big-board" target="_blank" rel="noreferrer"><img src="/nflse/wordmark.svg" alt="NFL Stock Exchange" width={96} height={33}/></a>
      {data.boardDate&&<small className="muted">Rankings as of {new Date(data.boardDate+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric"})} · not used in your grades</small>}
    </header>
    <div className={styles.ranks}>{data.takes.map(t=><Rank key={t.key} name={t.name} ranking={t.ranking} position={data.position}/>)}{data.bigBoard&&<Rank name={data.bigBoard.name} ranking={data.bigBoard.ranking} position={data.position}/>}</div>
    {data.reportsError&&<div className="notice">{data.reportsError}</div>}
    {data.takes.map(t=><article key={t.key} className={"card "+styles.take}>
      <h3>{t.name}</h3>
      {t.report?<p>{t.report}</p>:<p className="muted">No written report yet.</p>}
      {t.clips.length>0&&<ul>{t.clips.map(c=><li key={c.url}><a href={c.url} target="_blank" rel="noreferrer">▶ {c.episode} at {c.time}</a> <small className="muted">{c.date}</small></li>)}</ul>}
    </article>)}
  </div>;
}
