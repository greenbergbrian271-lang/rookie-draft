"use client";

import {useEffect,useMemo,useState} from "react";
import NflPlayerName from "@/components/NflPlayerName";
import type {AssetView,LeagueHistory,ManagerHistory,PickTrack,TradeSummary,TreeNode} from "@/lib/league-history";

type Sub="trades"|"picks"|"managers";
const date=(ts:number|null)=>ts?new Date(ts).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"";

function Asset({a}:{a:AssetView}){
  if(a.kind==="player"&&a.playerId)return <span className="lh-asset">{a.position&&<i className={"lh-pos "+a.position}>{a.position}</i>}<NflPlayerName name={a.label} sleeperId={a.playerId} position={a.position||undefined}/></span>;
  return <span className={"lh-asset "+(a.kind==="pick"?"pick":"faab")}>{a.label}</span>;
}

const STATUS_TEXT:Record<TreeNode["status"],string>={kept:"Still on roster",traded:"Traded",dropped:"Dropped",gone:"Gone",drafted:"Drafted",held:"Not used yet",unknown:"Unknown",faab:"FAAB"};

function Node({n}:{n:TreeNode}){
  return <li>
    <div className="lh-node"><Asset a={n.asset}/><span className={"lh-status "+n.status}>{n.status==="traded"?n.note:n.status==="drafted"?n.note:n.status==="faab"?"":n.note||STATUS_TEXT[n.status]}</span>{n.date&&n.status!=="kept"&&<small>{date(n.date)}</small>}</div>
    {n.trade&&<>{n.trade.got.length?<><div className="lh-for">for</div><ul className="lh-tree">{n.trade.got.map((c,i)=><Node key={i} n={c}/>)}</ul></>:<div className="lh-for">for nothing in return</div>}</>}
    {n.next&&<ul className="lh-tree">{<Node n={n.next}/>}</ul>}
  </li>;
}

function TradeCard({t,leagueKey}:{t:TradeSummary;leagueKey:string}){
  const [tree,setTree]=useState<any>(null);
  const [open,setOpen]=useState(false);
  const [loading,setLoading]=useState(false);
  const [err,setErr]=useState("");
  const toggle=()=>{
    if(open){setOpen(false);return}
    setOpen(true);
    if(tree)return;
    setLoading(true);setErr("");
    fetch(`/api/dynasty-intelligence/history?league=${encodeURIComponent(leagueKey)}&trade=${encodeURIComponent(t.id)}`,{cache:"no-store"})
      .then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j?.error||"Trade tree unavailable");return j})
      .then(setTree).catch(e=>setErr(e?.message||"Trade tree unavailable")).finally(()=>setLoading(false));
  };
  return <article className={"lh-trade "+(t.sides.some(s=>s.isMine)?"mine":"")}>
    <header><b>{date(t.ts)}</b><span>{t.season}{t.week?` · week ${t.week}`:" · offseason"}</span></header>
    <div className="lh-sides">{t.sides.map(s=><div key={s.rosterId}>
      <strong>{s.name}{s.name!==s.currentName&&<small> (now {s.currentName})</small>}{s.isMine&&<em className="lh-you">You</em>} got</strong>
      <div className="lh-assets">{s.got.length?s.got.map((a,i)=><Asset key={i} a={a}/>):<span className="lh-muted">nothing</span>}</div>
    </div>)}</div>
    <button type="button" className="lh-tree-btn" aria-expanded={open} onClick={toggle}>{open?"Hide trade tree":"View trade tree"}</button>
    {open&&<div className="lh-tree-box">
      {loading&&<p className="lh-muted">Following every asset…</p>}
      {err&&<p className="lh-err">{err}</p>}
      {tree&&tree.sides.map((s:any)=><div key={s.rosterId} className="lh-tree-side">
        <h4>What {s.name} did with it</h4>
        {s.got.length?<ul className="lh-tree top">{s.got.map((n:TreeNode,i:number)=><Node key={i} n={n}/>)}</ul>:<p className="lh-muted">Received nothing.</p>}
      </div>)}
    </div>}
  </article>;
}

function Trades({data,leagueKey}:{data:LeagueHistory;leagueKey:string}){
  const [team,setTeam]=useState("");const [season,setSeason]=useState("");const [q,setQ]=useState("");const [shown,setShown]=useState(25);
  const list=useMemo(()=>{const s=q.trim().toLowerCase();return data.trades.filter(t=>(!team||t.sides.some(x=>String(x.rosterId)===team))&&(!season||String(t.season)===season)&&(!s||t.sides.some(x=>x.got.some(a=>a.label.toLowerCase().includes(s)))))},[data,team,season,q]);
  useEffect(()=>setShown(25),[team,season,q]);
  return <>
    <div className="lh-filters">
      <select value={team} onChange={e=>setTeam(e.target.value)} aria-label="Team"><option value="">All teams</option>{data.managers.map(m=><option key={m.rosterId} value={m.rosterId}>{m.name}</option>)}</select>
      <select value={season} onChange={e=>setSeason(e.target.value)} aria-label="Season"><option value="">All seasons</option>{[...data.seasons].reverse().map(s=><option key={s}>{s}</option>)}</select>
      <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search a player or pick" aria-label="Search trades"/>
    </div>
    <p className="lh-count">{list.length} trade{list.length===1?"":"s"}. Open a trade tree to see what each side turned it into, all the way to today.</p>
    {list.slice(0,shown).map(t=><TradeCard key={t.id} t={t} leagueKey={leagueKey}/>)}
    {list.length>shown&&<button type="button" className="lh-more" onClick={()=>setShown(n=>n+25)}>Show more</button>}
  </>;
}

function Picks({data}:{data:LeagueHistory}){
  const [season,setSeason]=useState("");const [round,setRound]=useState("");const [team,setTeam]=useState("");
  const seasons=[...new Set(data.picks.map(p=>p.season))].sort((a,b)=>b-a);
  const list=data.picks.filter(p=>(!season||String(p.season)===season)&&(!round||String(p.round)===round)&&(!team||String(p.holder.rosterId)===team||String(p.originalRoster)===team));
  const resultText=(p:PickTrack)=>!p.result?(p.status==="upcoming"?`Held by ${p.holder.name}`:"No draft record"):p.result.now==="kept"?"still on that roster":p.result.now==="elsewhere"?`now with ${p.result.nowWith}`:"no longer on a roster";
  return <>
    <div className="lh-filters">
      <select value={season} onChange={e=>setSeason(e.target.value)} aria-label="Season"><option value="">All seasons</option>{seasons.map(s=><option key={s}>{s}</option>)}</select>
      <select value={round} onChange={e=>setRound(e.target.value)} aria-label="Round"><option value="">All rounds</option>{[1,2,3,4,5].map(r=><option key={r} value={r}>Round {r}</option>)}</select>
      <select value={team} onChange={e=>setTeam(e.target.value)} aria-label="Team"><option value="">All teams</option>{data.managers.map(m=><option key={m.rosterId} value={m.rosterId}>{m.name}</option>)}</select>
    </div>
    <p className="lh-count">{list.length} traded pick{list.length===1?"":"s"}: every owner in order, and who the pick became.</p>
    <div className="lh-picks">{list.map(p=><article key={p.key} className={"lh-pick "+(p.holder.isMine?"mine":"")}>
      <h4>{p.label} <small>originally {p.originalName}&rsquo;s</small></h4>
      <div className="lh-chain">{p.path.map((x,i)=><span key={i}>{i>0&&<i>→</i>}<b>{x.name}</b></span>)}</div>
      {p.result?<p className="lh-result"><span className="lh-pickno">{p.result.pick}</span>{p.result.position&&<i className={"lh-pos "+p.result.position}>{p.result.position}</i>}<NflPlayerName name={p.result.player} sleeperId={p.result.playerId}/> <span className="lh-muted">by {p.result.by}, {resultText(p)}</span></p>:<p className="lh-result lh-muted">{resultText(p)}</p>}
      <details><summary>{p.steps.length} trade{p.steps.length===1?"":"s"}</summary><ul>{p.steps.map((s,i)=><li key={i}>{date(s.ts)}: {s.from} → {s.to}</li>)}</ul></details>
    </article>)}</div>
  </>;
}

const ORIGIN_LABEL:Record<keyof ManagerHistory["origins"],string>={drafted:"Rookie drafts",startup:"Startup draft",traded:"Trades",waivers:"Waivers",freeAgent:"Free agency",other:"Other"};

function Managers({data}:{data:LeagueHistory}){
  const [open,setOpen]=useState<number|null>(null);
  return <div className="lh-managers">{data.managers.map(m=>{
    const total=Object.values(m.origins).reduce((a,b)=>a+b,0)||1;
    const firsts=m.futurePicks.filter(p=>p.round===1);
    return <article key={m.rosterId} className={"lh-manager "+(m.isMine?"mine":"")}>
      <header><h4>{m.name}{m.isMine&&<em className="lh-you">You</em>}</h4>
        <small>{m.eras.map(e=>`${e.name} ${e.from===e.to?e.from:e.from+"–"+e.to}`).join(" · ")}</small></header>
      <div className="lh-stats">
        <span><b>{m.trades}</b>trades</span><span><b>{m.waiverAdds}</b>waiver adds</span><span><b>{m.freeAgentAdds}</b>FA adds</span><span><b>${m.faabSpent}</b>FAAB spent</span>
      </div>
      {m.partners.length>0&&<p className="lh-line"><b>Top partners:</b> {m.partners.slice(0,3).map(p=>`${p.name} (${p.count})`).join(", ")}</p>}
      {m.biggestBid&&<p className="lh-line"><b>Biggest bid:</b> ${m.biggestBid.amount} on {m.biggestBid.player} ({m.biggestBid.season})</p>}
      <div className="lh-origins" aria-label="Where the current roster came from">{(Object.keys(m.origins) as (keyof ManagerHistory["origins"])[]).filter(k=>m.origins[k]).map(k=><div key={k} style={{flex:m.origins[k]}} className={"o-"+k} title={`${ORIGIN_LABEL[k]}: ${m.origins[k]}`}>{m.origins[k]}</div>)}</div>
      <p className="lh-legend">{(Object.keys(m.origins) as (keyof ManagerHistory["origins"])[]).filter(k=>m.origins[k]).map(k=><span key={k}><i className={"o-"+k}/>{ORIGIN_LABEL[k]} {Math.round(m.origins[k]/total*100)}%</span>)}</p>
      <p className="lh-line"><b>Future 1sts:</b> {firsts.length?firsts.map(p=>p.season+(p.via?` (${p.via}'s)`:"")).join(", "):"none"} <span className="lh-muted">· {m.futurePicks.length} picks total</span></p>
      <button type="button" className="lh-tree-btn" onClick={()=>setOpen(open===m.rosterId?null:m.rosterId)}>{open===m.rosterId?"Hide details":"Roster origins, picks and yearly activity"}</button>
      {open===m.rosterId&&<div className="lh-detail">
        <h5>Current roster: how each player got here, in the order they arrived</h5>
        <ul>{m.roster.map((p,i)=><li key={i}><span className="lh-arrived">{p.arrived?date(p.arrived):"—"}</span>{p.position&&<i className={"lh-pos "+p.position}>{p.position}</i>}{p.name} <span className="lh-muted">{p.how}</span></li>)}</ul>
        <h5>All future picks</h5>
        <p>{m.futurePicks.map(p=>p.label+(p.via?` (${p.via}'s)`:"")).join(" · ")||"none"}</p>
        <h5>By season</h5>
        <table><thead><tr><th>Season</th><th>Trades</th><th>FAAB</th></tr></thead><tbody>{[...data.seasons].reverse().map(s=><tr key={s}><td>{s}</td><td>{m.tradesBySeason[s]||0}</td><td>${m.faabBySeason[s]||0}</td></tr>)}</tbody></table>
      </div>}
    </article>;
  })}</div>;
}

export default function LeagueHistoryView({leagueKey}:{leagueKey:string}){
  const [sub,setSub]=useState<Sub>("trades");
  const [data,setData]=useState<LeagueHistory|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let live=true;setData(null);setError("");
    fetch("/api/dynasty-intelligence/history?league="+encodeURIComponent(leagueKey),{cache:"no-store"})
      .then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j?.error||"League history unavailable");return j})
      .then(j=>{if(live)setData(j)}).catch(e=>{if(live)setError(e?.message||"League history unavailable")});
    return()=>{live=false};
  },[leagueKey]);
  return <section className="lh-shell">
    <div className="lh-head">
      <div><h3>League History</h3><p>{data?`${data.name} · every season since ${data.seasons[0]} · ${data.trades.length} trades`:"Every trade, traded pick and manager since the league started."}</p></div>
      <div className="lh-subtabs">{(["trades","picks","managers"] as Sub[]).map(s=><button key={s} type="button" className={sub===s?"active":""} onClick={()=>setSub(s)}>{s==="trades"?"Trade Trees":s==="picks"?"Traded Picks":"Managers All-Time"}</button>)}</div>
    </div>
    {error&&<div className="lh-err">{error}</div>}
    {!data&&!error&&<div className="lh-muted lh-pad">Loading every season from Sleeper… (the first load can take a few seconds)</div>}
    {data&&<div className="lh-body">
      {data.warnings.map(w=><p key={w} className="lh-warn">{w}</p>)}
      {sub==="trades"&&<Trades data={data} leagueKey={leagueKey}/>}
      {sub==="picks"&&<Picks data={data}/>}
      {sub==="managers"&&<Managers data={data}/>}
      <p className="lh-foot">From Sleeper, all seasons. Teams are tracked by roster, so a team that changed hands shows under its current manager with earlier managers listed. &ldquo;Gone&rdquo; means the player left that roster outside a trade. Managers All-Time covers active managers only.</p>
    </div>}
    <style jsx global>{`
      .lh-shell{padding:10px}.lh-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap;margin-bottom:8px}.lh-head h3{margin:0;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#dce8f6}.lh-head p{margin:3px 0 0;font-size:11px;color:var(--muted)}
      .lh-subtabs{display:flex;gap:5px;flex-wrap:wrap}.lh-subtabs button{background:var(--panel2);border:1px solid var(--line-strong);color:#9db2ce;padding:7px 10px;font-size:10px;border-radius:var(--radius-sm)}.lh-subtabs button.active{background:var(--surface-hover);border:1px solid var(--cyan);color:var(--text);box-shadow:none}
      .lh-filters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px}.lh-filters select,.lh-filters input{background:var(--panel);border:1px solid #2a4870;color:#dce8f6;border-radius:var(--radius-sm);padding:6px 8px;font-size:12px;min-height:34px}.lh-filters input{flex:1 1 200px}
      .lh-count{font-size:11px;color:var(--muted);margin:4px 0 8px}.lh-muted{color:#7f97b6}.lh-pad{padding:14px}.lh-err{color:#ffc1c9;background:#351922;border:1px solid #703341;border-radius:var(--radius-sm);padding:8px;font-size:12px}.lh-warn{color:#ffd88a;font-size:11px;margin:0 0 6px}
      .lh-trade,.lh-pick,.lh-manager{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-sm);padding:10px;margin-bottom:8px}.lh-trade.mine,.lh-pick.mine,.lh-manager.mine{box-shadow:inset 3px 0 0 var(--green)}
      .lh-trade header{display:flex;gap:8px;align-items:baseline;font-size:11px;color:var(--muted);margin-bottom:6px}.lh-trade header b{color:#dce8f6;font-size:12px}
      .lh-sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}.lh-sides strong{display:block;font-size:12px;color:#dce8f6;margin-bottom:4px}.lh-sides small{color:#7f97b6;font-weight:400}
      .lh-assets{display:flex;flex-wrap:wrap;gap:4px}.lh-asset{display:inline-flex;align-items:center;gap:4px;background:var(--surface-hover);border-radius:6px;padding:3px 7px;font-size:12px}.lh-asset.pick{color:#ffd88a}.lh-asset.faab{color:#75ebe7}
      .lh-pos{font-style:normal;font-size:10px;font-weight:900;border-radius:4px;padding:1px 4px;color:var(--sidebar);background:var(--muted);margin-right:3px}.lh-pos.QB{background:#ff5c7f}.lh-pos.RB{background:#20d4a6}.lh-pos.WR{background:#56a9ff}.lh-pos.TE{background:#ffab3d}
      .lh-you{font-style:normal;font-size:10px;background:#1d5b3a;color:var(--green);border-radius:4px;padding:1px 5px;margin-left:5px}
      .lh-tree-btn{margin-top:8px;background:transparent;border:1px solid #2b6179;color:#75ebe7;border-radius:var(--radius-sm);padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer}
      .lh-tree-box{margin-top:8px;border-top:1px solid var(--line);padding-top:6px}.lh-tree-side h4{font-size:11px;color:var(--muted);margin:8px 0 4px;font-weight:700}
      ul.lh-tree{list-style:none;margin:0;padding-left:14px;border-left:2px solid var(--line)}ul.lh-tree.top{padding-left:0;border:0}ul.lh-tree li{margin:5px 0}
      .lh-node{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12px}.lh-node small{color:#6c84a6;font-size:10px}.lh-status{font-size:11px;color:var(--muted)}.lh-status.kept{color:var(--green);font-weight:700}.lh-status.traded{color:#ffd88a}.lh-status.drafted{color:#dce8f6}.lh-status.held{color:#75ebe7}
      .lh-for{font-size:10px;color:#6c84a6;margin:2px 0 0 4px;text-transform:uppercase;letter-spacing:.06em}
      .lh-more{width:100%;padding:9px;background:var(--panel);border:1px solid var(--line);color:#75ebe7;border-radius:var(--radius-sm);cursor:pointer}
      .lh-picks{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px}.lh-pick h4{margin:0;font-size:13px;color:#dce8f6}.lh-pick h4 small{font-weight:400;color:#7f97b6;font-size:11px}
      .lh-chain{display:flex;flex-wrap:wrap;gap:3px;margin:6px 0;font-size:11px}.lh-chain b{background:var(--surface-hover);border-radius:5px;padding:2px 6px;font-weight:600}.lh-chain i{color:#6c84a6;font-style:normal;margin:0 2px}
      .lh-result{font-size:12px;margin:4px 0}.lh-pickno{font-weight:800;color:#75ebe7;margin-right:5px}.lh-pick details{font-size:11px;color:var(--muted)}.lh-pick details ul{margin:4px 0;padding-left:16px}
      .lh-managers{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px}.lh-manager header h4{margin:0;font-size:13px;color:#dce8f6}.lh-manager header small{font-size:10px;color:#7f97b6}
      .lh-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:8px 0}.lh-stats span{background:var(--surface-hover);border-radius:var(--radius-sm);padding:6px;text-align:center;font-size:10px;color:var(--muted)}.lh-stats b{display:block;font-size:15px;color:#dce8f6}
      .lh-line{font-size:11px;margin:4px 0;color:#c4d4ea}.lh-line b{color:var(--muted);font-weight:700}
      .lh-origins{display:flex;height:16px;border-radius:5px;overflow:hidden;gap:2px;margin-top:8px}.lh-origins div{display:grid;place-items:center;font-size:10px;font-weight:800;color:var(--sidebar);min-width:14px}
      .o-drafted{background:#20d4a6}.o-startup{background:#56a9ff}.o-traded{background:#ffd88a}.o-waivers{background:#ff9db3}.o-freeAgent{background:#b28dff}.o-other{background:#5d7393}
      .lh-legend{display:flex;flex-wrap:wrap;gap:8px;font-size:10px;color:var(--muted);margin:4px 0}.lh-legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:3px}
      .lh-detail h5{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:10px 0 4px}.lh-detail ul{list-style:none;padding:0;margin:0;font-size:11px}.lh-detail li{margin:3px 0}.lh-arrived{display:inline-block;min-width:86px;color:#6c84a6;font-size:10px;font-variant-numeric:tabular-nums}.lh-detail p{font-size:11px;margin:0}.lh-detail table{font-size:11px;border-collapse:collapse}.lh-detail td,.lh-detail th{padding:2px 10px 2px 0;text-align:left}
      .lh-foot{font-size:10px;color:#6c84a6;margin-top:10px}
      @media(max-width:650px){.lh-stats{grid-template-columns:repeat(2,1fr)}.lh-managers,.lh-picks{grid-template-columns:1fr}}
    `}</style>
  </section>;
}
