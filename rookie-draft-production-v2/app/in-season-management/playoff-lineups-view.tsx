"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, RefreshCw } from "lucide-react";
import NflPlayerName from "@/components/NflPlayerName";
import { findMine, teamLabel, type LeagueData } from "@/lib/in-season";
import { formatOdds } from "@/lib/season-sim";
import type { SeasonOdds } from "@/lib/season-odds";
import {
  buildPlayoffPlan,
  compareWeek,
  groupVsOpponents,
  playoffWeeks,
  qualification,
  type GroupGap,
  type OpponentComparison,
  type PlayoffProjectionPayload,
  type PlayoffTeamPlan,
  type PlayoffWeekPlan,
  type ValueBasis,
} from "@/lib/in-season-playoffs";
import css from "./playoff-lineups.module.css";

const BASIS_TEXT: Record<ValueBasis, string> = { projection: "", estimate: "est.", bye: "BYE", none: "no proj." };

const signed = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}`;

/** Green at 50% or better, red below (judged on the rounded number shown). */
function WinChance({ p, label }: { p: number; label: string }) {
  return (
    <>
      {" "}
      ·{" "}
      <strong className={Math.round(p * 1000) >= 500 ? css.good : css.bad}>
        {formatOdds(p)} {label}
      </strong>
    </>
  );
}

function WeekCard({
  plan,
  rivals,
  versus,
  opponent,
  certain,
}: {
  plan: PlayoffWeekPlan;
  rivals: string;
  versus: OpponentComparison | null;
  opponent: string;
  /** My team is sure to play this week. */ certain: boolean;
}) {
  const ahead = plan.fieldMedian != null ? plan.total - plan.fieldMedian : null;
  return (
    <article className={css.week}>
      <header className={css.weekHead}>
        <div>
          <span className={css.weekKicker}>{plan.round}</span>
          <h4>Week {plan.week}</h4>
        </div>
        <div className={css.total}>
          <b>{plan.total.toFixed(1)}</b>
          <small>projected</small>
        </div>
      </header>
      <div className={css.fieldLine}>
        {plan.fieldRank != null && plan.fieldSize > 1 && (
          <span>
            #{plan.fieldRank} of {plan.fieldSize} {rivals}
          </span>
        )}
        {ahead != null && plan.fieldSize > 1 && (
          <span className={ahead >= 0 ? css.good : css.bad}>
            {ahead >= 0 ? "+" : ""}
            {ahead.toFixed(1)} vs median
          </span>
        )}
        {versus && versus.kind !== "bye" && (
          <span className={versus.diff >= 0 ? css.good : css.bad}>{signed(versus.diff)} vs projected opponent</span>
        )}
      </div>
      {versus && (
        <p className={css.versus}>
          {versus.kind === "bye" ? (
            "First-round bye, so no opponent this week."
          ) : versus.kind === "pool" ? (
            <>
              Strongest likely finalist: <b>{opponent}</b>, {versus.total.toFixed(1)} projected
              <WinChance p={versus.winP} label="to win the final" />
            </>
          ) : (
            <>
              {versus.p >= 1 - 1e-9
                ? certain
                  ? "Opponent"
                  : "Opponent if you get there"
                : `Most likely opponent (${formatOdds(versus.p)})`}
              : <b>{opponent}</b>, {versus.total.toFixed(1)} projected
              <WinChance p={versus.winP} label="to win" />
              {versus.boost
                ? ` · edge includes ${versus.boost > 0 ? "your" : "their"} +${Math.abs(versus.boost)} win boost`
                : ""}
            </>
          )}
        </p>
      )}
      <ul className={css.lineup}>
        {plan.lineup.map((row, index) => (
          <li key={`${row.slot}-${index}`} className={row.player ? "" : css.emptyRow}>
            <span className={css.slot}>{row.label}</span>
            {row.player ? (
              <>
                <span className={css.player}>
                  <NflPlayerName
                    name={row.player.name}
                    position={row.player.position}
                    team={row.player.team}
                    sleeperId={row.player.id}
                  />
                  <small>
                    {row.player.team}
                    {row.value?.opp ? ` ${row.value.home ? "vs" : "@"} ${row.value.opp}` : ""}
                  </small>
                </span>
                <span className={css.pts}>
                  {row.value && row.value.basis !== "projection" && (
                    <em className={css[`basis_${row.value.basis}`]}>{BASIS_TEXT[row.value.basis]}</em>
                  )}
                  {(row.value?.pts ?? 0).toFixed(1)}
                </span>
              </>
            ) : (
              <span className={css.player}>
                <small>No player with a game fits this slot</small>
              </span>
            )}
          </li>
        ))}
      </ul>
      {plan.byeStarters.length > 0 && (
        <p className={css.byeNote}>
          <CalendarClock size={13} /> On bye: {plan.byeStarters.map(p => p.name).join(", ")} (about{" "}
          {plan.byeCost.toFixed(1)} pts lost)
        </p>
      )}
      {plan.bench.length > 0 && (
        <details className={css.bench}>
          <summary>Next up on the bench</summary>
          <ul>
            {plan.bench.map(({ player, value }) => (
              <li key={player.id}>
                <span>
                  <b>{player.position}</b> {player.name}{" "}
                  <small>
                    {player.team}
                    {value.opp ? ` ${value.home ? "vs" : "@"} ${value.opp}` : ""}
                  </small>
                </span>
                <span>
                  {value.basis === "bye"
                    ? "BYE"
                    : `${value.pts.toFixed(1)}${value.basis === "estimate" ? " est." : value.basis === "none" ? " (no proj.)" : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

function GroupDetail({ group, rivals }: { group: GroupGap; rivals: string }) {
  const best = Math.max(...group.teams.map(t => t.avg), 1);
  return (
    <div className={css.groupDetail}>
      <h4>
        {group.group}: {rivals}, ranked by projected points per week
      </h4>
      <ol>
        {group.teams.map(team => (
          <li key={team.rosterId} className={team.isMine ? css.mineRow : ""}>
            <span className={css.gdRank}>#{team.rank}</span>
            <span className={css.gdMain}>
              <b>{team.isMine ? `${team.label} (you)` : team.label}</b>
              <small>
                Seed {team.seed}
                {team.bubble ? " · bubble" : ""} ·{" "}
                {team.players.map(p => `${p.name} ${p.avg.toFixed(1)}`).join(", ") || "no starters"}
              </small>
              <span className={css.gdBar}>
                <i style={{ width: `${Math.max(4, (team.avg / best) * 100)}%` }} />
              </span>
            </span>
            <span className={css.gdPts}>
              {team.avg.toFixed(1)}
              <small>{team.weeks.map(w => w.toFixed(0)).join(" / ")}</small>
            </span>
          </li>
        ))}
      </ol>
      <p className={css.footnote}>
        Points are each team&rsquo;s best projected lineup at {group.group} (including flex slots) per playoff week.
        Small numbers under the average are the individual weeks.
      </p>
    </div>
  );
}

/** My team's odds in a league, when the season simulation has them. */
function myOdds(odds: SeasonOdds | undefined, league: LeagueData) {
  if (!odds || odds.state !== "live") return null;
  const mine = findMine(league);
  return odds.teams.find(t => t.isMine) || odds.teams.find(t => t.rosterId === mine?.rosterId) || null;
}

function TeamPanel({ league, plan, odds }: { league: LeagueData; plan: PlayoffTeamPlan; odds?: SeasonOdds }) {
  const myId = findMine(league)?.rosterId || "";
  const winsOf = (id: string) => odds?.teams.find(t => t.rosterId === id)?.expectedWins ?? 0;
  // Niskayuna only: Weeks 15-16 add the difference in regular-season wins, known once seeds are locked.
  const boostFor = (id: string) => (odds?.custom && odds.regularSeasonOver ? Math.round(winsOf(myId) - winsOf(id)) : 0);
  const versus = plan.weeks.map(week =>
    odds?.state === "live" ? compareWeek(week, odds.games, myId, boostFor) : null,
  );
  const reachOf = (week: number) =>
    (odds?.games || [])
      .filter(g => g.weeks.includes(week))
      .flatMap(g => g.teams)
      .filter(t => t.rosterId === myId)
      .reduce((sum, t) => sum + t.reach, 0);
  const labelOf = (id: string) => teamLabel((league.teams || []).find(t => t.rosterId === id));
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const tradesOpen = !plan.tradeDeadlineWeek || (league.week || 0) <= plan.tradeDeadlineWeek;
  const rivals = plan.seedsLocked ? "playoff teams" : "playoff and bubble teams";
  return (
    <section className={css.panel} aria-label={`${league.name} playoff lineups`}>
      {plan.dataNotes.map(note => (
        <p className={css.note} key={note}>
          <AlertTriangle size={13} /> {note}
        </p>
      ))}

      <div className={css.weakness}>
        <h3>
          {tradesOpen
            ? `Weak spots to fix before the deadline${plan.tradeDeadlineWeek ? ` (Week ${plan.tradeDeadlineWeek})` : ""}`
            : "Weak spots"}
        </h3>
        {plan.weaknesses.length === 0 ? (
          <p className={css.clean}>
            No gaps stand out. Every week has a full lineup and no position group trails the playoff field.
          </p>
        ) : (
          <ul>
            {plan.weaknesses.map(w => (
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
          <h3>Position groups vs the other {rivals}</h3>
          <p className={css.hint}>Tap a position to see every team ranked.</p>
          <div className={css.groupGrid}>
            {plan.groups.map(g => {
              const gap = groupVsOpponents(g, plan.weeks, versus);
              const of = g.weeks[0]?.of ?? 0;
              const tone =
                of >= 3 && g.avgRank > of * (2 / 3) ? css.bad : g.avgRank <= Math.max(1, of / 3) ? css.good : "";
              return (
                <button
                  type="button"
                  key={g.group}
                  aria-expanded={openGroup === g.group}
                  className={`${css.groupCell} ${openGroup === g.group ? css.groupOn : ""}`}
                  onClick={() => setOpenGroup(openGroup === g.group ? null : g.group)}
                >
                  <b>{g.group}</b>
                  <span className={tone}>
                    avg rank {g.avgRank.toFixed(1)} of {of}
                  </span>
                  <small>
                    {g.avgGap >= 0 ? "+" : ""}
                    {g.avgGap.toFixed(1)} vs median / wk
                  </small>
                  {gap != null && <small>{signed(gap)} vs projected opponents / wk</small>}
                </button>
              );
            })}
          </div>
          {openGroup && plan.groups.find(g => g.group === openGroup) && (
            <GroupDetail group={plan.groups.find(g => g.group === openGroup)!} rivals={rivals} />
          )}
        </div>
      )}

      <div className={css.weeks}>
        {plan.weeks.map((week, i) => {
          const v = versus[i];
          return (
            <WeekCard
              key={week.week}
              plan={week}
              rivals={rivals}
              versus={v}
              certain={reachOf(week.week) >= 1 - 1e-9}
              opponent={v && v.kind !== "bye" ? labelOf(v.rosterId) : ""}
            />
          );
        })}
      </div>
    </section>
  );
}

/** A lineup plan shows when the simulation gives my team at least this playoff chance (or, without odds, when it is in or near the field). */
const MIN_PLAYOFF_ODDS = 0.05;

function inPicture(league: LeagueData, odds?: SeasonOdds) {
  const q = qualification(league);
  if (!q || !playoffWeeks(league)) return false;
  const mo = myOdds(odds, league);
  return mo ? mo.playoffs >= MIN_PLAYOFF_ODDS : q.status !== "out";
}

type Projections = {
  payload: (PlayoffProjectionPayload & { missingWeeks?: number[] }) | null;
  loading: boolean;
  error: string;
};

/** Playoff-week projections for every league at once, fetched the first time they are needed so switching leagues is instant. */
export function usePlayoffProjections(leagues: LeagueData[], enabled: boolean, refreshKey = 0): Projections {
  const [state, setState] = useState<Projections>({ payload: null, loading: false, error: "" });
  const weeksKey = useMemo(
    () =>
      [...new Set(leagues.filter(l => l.ok && !l.eliminated).flatMap(l => playoffWeeks(l) || []))]
        .sort((a, b) => a - b)
        .join(","),
    [leagues],
  );
  useEffect(() => {
    if (!enabled || !weeksKey) return;
    let cancelled = false;
    setState(cur => ({ ...cur, loading: true, error: "" }));
    fetch(`/api/in-season/playoff-projections?weeks=${weeksKey}${refreshKey ? `&fresh=${Date.now()}` : ""}`, {
      cache: "no-store",
    })
      .then(response => {
        if (!response.ok) throw new Error(`Projections returned HTTP ${response.status}`);
        return response.json();
      })
      .then(payload => {
        if (!cancelled) setState({ payload, loading: false, error: "" });
      })
      .catch(cause => {
        if (!cancelled)
          setState(cur => ({
            ...cur,
            loading: false,
            error: cause instanceof Error ? cause.message : "Projections unavailable right now.",
          }));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, weeksKey, refreshKey]);
  return state;
}

export default function PlayoffLineups({
  league,
  odds,
  projections,
}: {
  league: LeagueData;
  odds?: SeasonOdds;
  projections: Projections;
}) {
  const { payload, loading, error } = projections;
  const shown = inPicture(league, odds);
  const plan = useMemo(() => (shown && payload ? buildPlayoffPlan(league, payload) : null), [shown, league, payload]);
  if (!shown)
    return (
      <div className={css.empty}>
        <strong>No playoff lineups to plan here.</strong>
        <span>
          {odds?.regularSeasonOver
            ? "You missed the playoffs in this league."
            : `Lineups appear when your playoff chance is at least ${formatOdds(MIN_PLAYOFF_ODDS)}.`}
        </span>
      </div>
    );
  return (
    <>
      {loading && !payload && (
        <div className={css.empty}>
          <RefreshCw size={18} className={css.spin} />
          <strong>Loading playoff-week projections…</strong>
        </div>
      )}
      {error && (
        <div className={css.errorBanner} role="alert">
          <AlertTriangle size={16} /> {error}. No lineup numbers are shown without projections.
        </div>
      )}
      {payload?.missingWeeks?.length ? (
        <p className={css.note}>
          <AlertTriangle size={13} /> Sleeper has no projections yet for week
          {payload.missingWeeks.length === 1 ? "" : "s"} {payload.missingWeeks.join(", ")}.
        </p>
      ) : null}
      {plan && <TeamPanel league={league} plan={plan} odds={odds} />}
      {plan && (
        <p className={css.footnote}>
          The best lineup your roster can field each week, using Sleeper projections under this league&rsquo;s scoring.
          Players Sleeper hasn&rsquo;t projected are labelled, never guessed. Advice only. Lineups are set in Sleeper.
        </p>
      )}
    </>
  );
}
