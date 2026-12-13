"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, RefreshCw, Trophy } from "lucide-react";
import NflPlayerName from "@/components/NflPlayerName";
import { findMine, isGuillotine, sortLeagues, teamLabel, type LeagueData } from "@/lib/in-season";
import { formatOdds } from "@/lib/season-sim";
import type { SeasonOdds } from "@/lib/season-odds";
import { buildPlayoffPlan, playoffWeeks, qualification, type GroupGap, type PlayoffProjectionPayload, type PlayoffTeamPlan, type PlayoffWeekPlan, type ValueBasis } from "@/lib/in-season-playoffs";
import css from "./playoff-lineups.module.css";

const BASIS_TEXT: Record<ValueBasis, string> = { projection: "", estimate: "est.", bye: "BYE", none: "no proj." };
const STATUS_TEXT = { in: "Projected in", bubble: "On the bubble", out: "Outside" } as const;

function WeekCard({ plan }: { plan: PlayoffWeekPlan }) {
  const ahead = plan.fieldMedian != null ? plan.total - plan.fieldMedian : null;
  return (
    <article className={css.week}>
      <header className={css.weekHead}>
        <div><span className={css.weekKicker}>{plan.round}</span><h4>Week {plan.week}</h4></div>
        <div className={css.total}><b>{plan.total.toFixed(1)}</b><small>projected</small></div>
      </header>
      <div className={css.fieldLine}>
        {plan.fieldRank != null && plan.fieldSize > 1 && <span>#{plan.fieldRank} of {plan.fieldSize} playoff/bubble teams</span>}
        {ahead != null && plan.fieldSize > 1 && <span className={ahead >= 0 ? css.good : css.bad}>{ahead >= 0 ? "+" : ""}{ahead.toFixed(1)} vs median</span>}
      </div>
      <ul className={css.lineup}>
        {plan.lineup.map((row, index) => (
          <li key={`${row.slot}-${index}`} className={row.player ? "" : css.emptyRow}>
            <span className={css.slot}>{row.label}</span>
            {row.player ? (
              <>
                <span className={css.player}>
                  <NflPlayerName name={row.player.name} position={row.player.position} team={row.player.team} sleeperId={row.player.id} />
                  <small>{row.player.team}{row.value?.opp ? ` ${row.value.home ? "vs" : "@"} ${row.value.opp}` : ""}</small>
                </span>
                <span className={css.pts}>
                  {row.value && row.value.basis !== "projection" && <em className={css[`basis_${row.value.basis}`]}>{BASIS_TEXT[row.value.basis]}</em>}
                  {(row.value?.pts ?? 0).toFixed(1)}
                </span>
              </>
            ) : <span className={css.player}><small>No player with a game fits this slot</small></span>}
          </li>
        ))}
      </ul>
      {plan.byeStarters.length > 0 && <p className={css.byeNote}><CalendarClock size={13} /> On bye: {plan.byeStarters.map((p) => p.name).join(", ")} (about {plan.byeCost.toFixed(1)} pts lost)</p>}
      {plan.bench.length > 0 && (
        <details className={css.bench}>
          <summary>Next up on the bench</summary>
          <ul>
            {plan.bench.map(({ player, value }) => (
              <li key={player.id}><span><b>{player.position}</b> {player.name} <small>{player.team}{value.opp ? ` ${value.home ? "vs" : "@"} ${value.opp}` : ""}</small></span><span>{value.basis === "bye" ? "BYE" : `${value.pts.toFixed(1)}${value.basis === "estimate" ? " est." : value.basis === "none" ? " (no proj.)" : ""}`}</span></li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

function GroupDetail({ group }: { group: GroupGap }) {
  const best = Math.max(...group.teams.map((t) => t.avg), 1);
  return (
    <div className={css.groupDetail}>
      <h4>{group.group}: playoff and bubble teams, ranked by projected points per week</h4>
      <ol>
        {group.teams.map((team) => (
          <li key={team.rosterId} className={team.isMine ? css.mineRow : ""}>
            <span className={css.gdRank}>#{team.rank}</span>
            <span className={css.gdMain}>
              <b>{team.isMine ? `${team.label} (you)` : team.label}</b>
              <small>Seed {team.seed}{team.bubble ? " · bubble" : ""} · {team.players.map((p) => `${p.name} ${p.avg.toFixed(1)}`).join(", ") || "no starters"}</small>
              <span className={css.gdBar}><i style={{ width: `${Math.max(4, (team.avg / best) * 100)}%` }} /></span>
            </span>
            <span className={css.gdPts}>{team.avg.toFixed(1)}<small>{team.weeks.map((w) => w.toFixed(0)).join(" / ")}</small></span>
          </li>
        ))}
      </ol>
      <p className={css.footnote}>Points are each team&rsquo;s best projected lineup at {group.group} (including flex slots) per playoff week. Small numbers under the average are the individual weeks.</p>
    </div>
  );
}

/** My team's odds in a league, when the season simulation has them. */
function myOdds(odds: SeasonOdds | undefined, league: LeagueData) {
  if (!odds || odds.state !== "live") return null;
  const mine = findMine(league);
  return odds.teams.find((t) => t.isMine) || odds.teams.find((t) => t.rosterId === mine?.rosterId) || null;
}

function TeamPanel({ league, plan, odds }: { league: LeagueData; plan: PlayoffTeamPlan; odds?: SeasonOdds }) {
  const mo = myOdds(odds, league);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const q = plan.qualification;
  const mine = findMine(league);
  const record = `${q.row.wins}-${q.row.losses}${q.row.ties ? `-${q.row.ties}` : ""}`;
  return (
    <section className={css.panel} aria-label={`${league.name} playoff lineups`}>
      <div className={css.summary}>
        <span className={`${css.pill} ${css[`status_${q.status}`]}`}>{STATUS_TEXT[q.status]} · seed {q.seed} of {q.cutoff}</span>
        <span className={css.pill}>{record} · {q.row.pf.toFixed(1)} PF</span>
        {q.hasBye && <span className={css.pill}>First-round bye seed</span>}
        {mo && <span className={css.pill}>Playoffs {formatOdds(mo.playoffs)} · {odds!.byeLabel} {formatOdds(mo.bye)} · Title {formatOdds(mo.title)}</span>}
        {plan.tradeDeadlineWeek && <span className={`${css.pill} ${css.deadline}`}>Trade deadline: Week {plan.tradeDeadlineWeek}</span>}
        {mine && <span className={css.pill}>{teamLabel(mine)}</span>}
      </div>

      {plan.dataNotes.map((note) => <p className={css.note} key={note}><AlertTriangle size={13} /> {note}</p>)}

      <div className={css.weakness}>
        <h3>Weak spots to fix before the deadline</h3>
        {plan.weaknesses.length === 0 ? (
          <p className={css.clean}>No gaps stand out. Every week has a full lineup and no position group trails the playoff field.</p>
        ) : (
          <ul>
            {plan.weaknesses.map((w) => (
              <li key={w.id} className={w.severity === "high" ? css.sevHigh : css.sevWatch}>
                <strong>{w.title}</strong>
                <span>{w.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {plan.groups.length > 0 && (
        <div className={css.groups}>
          <h3>Position groups vs the other playoff and bubble teams</h3><p className={css.hint}>Tap a position to see every team ranked.</p>
          <div className={css.groupGrid}>
            {plan.groups.map((g) => {
              const of = g.weeks[0]?.of ?? 0;
              const tone = of >= 3 && g.avgRank > of * (2 / 3) ? css.bad : g.avgRank <= Math.max(1, of / 3) ? css.good : "";
              return (
                <button type="button" key={g.group} aria-expanded={openGroup === g.group} className={`${css.groupCell} ${openGroup === g.group ? css.groupOn : ""}`} onClick={() => setOpenGroup(openGroup === g.group ? null : g.group)}>
                  <b>{g.group}</b>
                  <span className={tone}>avg rank {g.avgRank.toFixed(1)} of {of}</span>
                  <small>{g.avgGap >= 0 ? "+" : ""}{g.avgGap.toFixed(1)} vs median / wk</small>
                </button>
              );
            })}
          </div>
          {openGroup && plan.groups.find((g) => g.group === openGroup) && <GroupDetail group={plan.groups.find((g) => g.group === openGroup)!} />}
        </div>
      )}

      <div className={css.weeks}>
        {plan.weeks.map((week) => <WeekCard key={week.week} plan={week} />)}
      </div>
    </section>
  );
}

/** A team shows here when the simulation gives it at least this playoff chance (or, without odds, when it is in or near the field). */
const MIN_PLAYOFF_ODDS = 0.05;

export default function PlayoffLineupsView({ leagues, odds = {} }: { leagues: LeagueData[]; odds?: Record<string, SeasonOdds> }) {
  const [payload, setPayload] = useState<(PlayoffProjectionPayload & { missingWeeks?: number[] }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>("");

  const eligibleLeagues = useMemo(() => sortLeagues(leagues).filter((l) => l.ok && !l.eliminated && !isGuillotine(l)), [leagues]);
  const projected = useMemo(() => eligibleLeagues.filter((l) => {
    const q = qualification(l);
    if (!q || !playoffWeeks(l)) return false;
    const mo = myOdds(odds[l.id], l);
    return mo ? mo.playoffs >= MIN_PLAYOFF_ODDS : q.status !== "out";
  }), [eligibleLeagues, odds]);
  const notShown = useMemo(() => eligibleLeagues.filter((l) => !projected.includes(l)), [eligibleLeagues, projected]);
  const weeksKey = useMemo(() => [...new Set(projected.flatMap((l) => playoffWeeks(l) || []))].sort((a, b) => a - b).join(","), [projected]);

  useEffect(() => {
    if (!weeksKey) return;
    let cancelled = false;
    setLoading(true); setError("");
    fetch(`/api/in-season/playoff-projections?weeks=${weeksKey}`)
      .then((response) => { if (!response.ok) throw new Error(`Projections returned HTTP ${response.status}`); return response.json(); })
      .then((data) => { if (!cancelled) setPayload(data); })
      .catch((cause) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Projections unavailable right now."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [weeksKey]);

  const plans = useMemo(() => new Map(projected.map((league) => [league.id, buildPlayoffPlan(league, payload)] as const)), [projected, payload]);
  const active = projected.find((l) => l.id === selected) || projected[0];
  const activePlan = active ? plans.get(active.id) : null;

  return (
    <section className={css.page}>
      <div className={css.hero}>
        <div className={css.icon}><Trophy size={19} /></div>
        <div>
          <div className={css.kicker}>Playoff planning</div>
          <h2>Playoff Lineup Builder</h2>
          <p>The best lineup your roster can field in each playoff week, compared with the other playoff and bubble teams in your league, so you can spot weak positions and bye-week problems while trades are still open. Projections come from Sleeper under each league&rsquo;s own scoring. Players Sleeper has not projected are labelled, never guessed.</p>
        </div>
      </div>

      {leagues.length === 0 && <div className={css.empty}><RefreshCw size={18} /><strong>Loading Sleeper league data</strong></div>}
      {leagues.length > 0 && projected.length === 0 && <div className={css.empty}><strong>No team is projected to make a playoff field right now.</strong><span>Teams appear here when the season simulation gives them at least a {formatOdds(MIN_PLAYOFF_ODDS)} playoff chance (or, before odds load, when they are inside the cutoff or within a win of it).</span></div>}

      {projected.length > 0 && (
        <>
          <div className={css.tabs} role="tablist" aria-label="Teams projected to make the playoffs">
            {projected.map((league) => {
              const q = qualification(league)!;
              return (
                <button key={league.id} type="button" role="tab" aria-selected={active?.id === league.id} className={`${css.tab} ${active?.id === league.id ? css.tabOn : ""}`} onClick={() => setSelected(league.id)}>
                  <span>{league.type}</span>
                  <strong>{league.name}</strong>
                  <small>{(() => { const mo = myOdds(odds[league.id], league); return mo ? `Playoffs ${formatOdds(mo.playoffs)} · seed ${q.seed}` : `${STATUS_TEXT[q.status]} · seed ${q.seed}`; })()}</small>
                </button>
              );
            })}
          </div>

          {loading && !payload && <div className={css.empty}><RefreshCw size={18} className={css.spin} /><strong>Loading playoff-week projections…</strong></div>}
          {error && <div className={css.errorBanner} role="alert"><AlertTriangle size={16} /> {error}. No lineup numbers are shown without projections.</div>}
          {payload?.missingWeeks?.length ? <p className={css.note}><AlertTriangle size={13} /> Sleeper has no projections yet for week{payload.missingWeeks.length === 1 ? "" : "s"} {payload.missingWeeks.join(", ")}.</p> : null}
          {active && activePlan && (payload || !loading) && <TeamPanel key={active.id} league={active} plan={activePlan} odds={odds[active.id]} />}
        </>
      )}

      {notShown.length > 0 && (
        <p className={css.footnote}>Not shown (outside the playoff picture or no playoff weeks defined): {notShown.map((l) => l.name).join(", ")}. Guillotine leagues have no playoffs.</p>
      )}
      <p className={css.footnote}>Seeds use today&rsquo;s standings. Playoff, bye and title odds come from simulating the rest of the season 100,000 times; teams under {formatOdds(MIN_PLAYOFF_ODDS)} are left out. Advice only. Lineups are set in Sleeper.</p>
    </section>
  );
}
