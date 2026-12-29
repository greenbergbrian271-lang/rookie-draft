"use client";

import { useState } from "react";
import { CheckCircle2, RefreshCw, Sparkles } from "lucide-react";
import { optimizeLineup, type OptimizerResult } from "@/lib/in-season-optimizer";
import { formatKickoff, gameFor, hasKickedOff, weatherFlag } from "@/lib/in-season-schedule";
import type { NflSchedule } from "@/lib/espn-nfl-schedule";
import NflPlayerName from "@/components/NflPlayerName";
import {
  buildLineup,
  effectiveWindow,
  findMine,
  guillotineStatus,
  isDynasty,
  isGuillotine,
  matchupProjected,
  playerFlag,
  noGameText,
  opponentMatchup,
  projectedOutcome,
  projectionFor,
  seasonAverage,
  sortLeagues,
  teamLabel,
  type Intents,
  type LeagueData,
  type LineupView as Lineup,
  type PlayerDetail,
  type TeamData,
} from "@/lib/in-season";
import { LeagueHeader, LeagueNav, ManagerLink } from "./league-nav";
import { useCollapsible } from "./use-collapsible";
import styles from "./in-season-management.module.css";

/** Schedule and projection data from /api/in-season/outlook; every field is optional so the page still works without it. */
export type LineupOutlook = {
  week: number;
  horizon: number[];
  schedule: NflSchedule | null;
  leagues: Record<string, { myProjections?: Record<string, number[]> } | undefined>;
};

function GameChips({ player, outlook }: { player: PlayerDetail; outlook?: LineupOutlook | null }) {
  const schedule = outlook?.schedule || undefined;
  if (!outlook || !schedule || !player.team) return null;
  const game = gameFor(schedule, player.team, outlook.week);
  if (game === null) return <span className={`${styles.statusChip} ${styles.chipBye}`}>Bye</span>;
  if (!game) return null;
  const weather = weatherFlag(game);
  return (
    <>
      {!hasKickedOff(game) && (
        <span className={`${styles.statusChip} ${styles.chipNeutral}`}>
          {formatKickoff(game.kickoff)}
          {game.indoor ? " · dome" : ""}
        </span>
      )}
      {!hasKickedOff(game) && weather && (
        <span className={`${styles.statusChip} ${styles[`flag_${weather.severity}`]}`}>{weather.label}</span>
      )}
    </>
  );
}

/** Projected points for the next three weeks, with byes shown instead of a number. */
function Lookahead({
  player,
  leagueId,
  outlook,
}: {
  player: PlayerDetail;
  leagueId: string;
  outlook?: LineupOutlook | null;
}) {
  const values = outlook?.leagues[leagueId]?.myProjections?.[player.id];
  if (!outlook || !values || !outlook.horizon.length) return null;
  const parts = outlook.horizon.map((week, index) =>
    gameFor(outlook.schedule || undefined, player.team, week) === null ? "BYE" : (values[index] ?? 0).toFixed(1),
  );
  return (
    <small className={styles.lookahead}>
      Next {outlook.horizon.length} wks: {parts.join(" · ")}
    </small>
  );
}

const fmt = (value: number | null | undefined, digits = 1) => (value == null ? "—" : value.toFixed(digits));
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const VERDICT_LABEL = {
  win: "Projected to win",
  lose: "Projected to lose",
  "toss-up": "Toss-up",
  none: "No projection yet",
} as const;
const ZONE_LABEL = { safe: "Safe", danger: "Danger zone", chop: "Chop zone" } as const;
const gameLabel = (game: { opp: string | null; date: string | null } | null) => {
  if (!game?.opp) return "";
  const day = game.date ? DAYS[new Date(`${game.date}T12:00:00Z`).getUTCDay()] : "";
  return `${day ? day + " " : ""}vs ${game.opp}`.trim();
};

const posClass = (position: string) => {
  const key = position.toLowerCase();
  return ["qb", "rb", "wr", "te"].includes(key)
    ? styles[key]
    : key.includes("flex") || key === "w/r" || key === "w/t" || key === "sflx"
      ? styles.flexPos
      : styles.otherPos;
};

function SlotBadge({ label, position }: { label: string; position?: string }) {
  return <span className={`${styles.posBadge} ${posClass(position || label)}`}>{label}</span>;
}

function StatusChip({ player }: { player: PlayerDetail }) {
  const flag = playerFlag(player);
  if (!flag) return null;
  return <span className={`${styles.statusChip} ${styles[`flag_${flag.severity}`]}`}>{flag.label}</span>;
}

function PlayerLine({
  player,
  leagueId,
  outlook,
}: {
  player: PlayerDetail;
  leagueId?: string;
  outlook?: LineupOutlook | null;
}) {
  return (
    <div className={styles.playerCell}>
      <NflPlayerName name={player.name} position={player.position} team={player.team} sleeperId={player.id} />
      <small>
        {player.position} · {player.team || "FA"}
      </small>
      <StatusChip player={player} />
      <GameChips player={player} outlook={outlook} />
      {leagueId && <Lookahead player={player} leagueId={leagueId} outlook={outlook} />}
    </div>
  );
}

function BenchTable({
  title,
  players,
  league,
  outlook,
}: {
  title: string;
  players: PlayerDetail[];
  league: LeagueData;
  outlook?: LineupOutlook | null;
}) {
  if (!players.length) return null;
  return (
    <section className={styles.lineupPanel}>
      <div className={styles.lineupPanelTitle}>
        <b>{title}</b>
        <span className={styles.colHead}>
          <i>Proj</i>
          <i>Avg</i>
        </span>
      </div>
      {players.map(player => (
        <div className={styles.lineupRow} key={player.id}>
          <SlotBadge label={player.position} position={player.position} />
          <PlayerLine player={player} leagueId={league.id} outlook={outlook} />
          <span className={styles.pointsCell}>
            <i>{fmt(projectionFor(league, player.id)?.pts)}</i>
            <i>{fmt(seasonAverage(league, player.id))}</i>
          </span>
        </div>
      ))}
    </section>
  );
}

function StartersPanel({
  title,
  lineup,
  subtitle,
  changed,
  leagueId,
  outlook,
}: {
  title: string;
  lineup: Lineup;
  subtitle?: React.ReactNode;
  changed?: Set<string>;
  leagueId?: string;
  outlook?: LineupOutlook | null;
}) {
  const total = lineup.starters.reduce((sum, row) => sum + (row.points ?? 0), 0);
  const started = total > 0;
  return (
    <section className={styles.lineupPanel}>
      <div className={styles.lineupPanelTitle}>
        <b>
          {title}
          {subtitle ? <em className={styles.panelSub}>{subtitle}</em> : null}
        </b>
        <span className={styles.colHead}>
          <i>Proj</i>
          <i>Pts</i>
        </span>
      </div>
      {lineup.starters.map((row, index) => (
        <div
          className={`${styles.lineupRow} ${row.id && changed?.has(row.id) ? styles.changedRow : ""}`}
          key={`${row.slot}-${index}`}
        >
          <SlotBadge label={row.label} />
          {row.player ? (
            <div className={styles.playerCell}>
              <NflPlayerName
                name={row.player.name}
                position={row.player.position}
                team={row.player.team}
                sleeperId={row.player.id}
              />
              <small>
                {row.player.position} · {row.player.team || "FA"}
                {gameLabel(row.game) ? ` · ${gameLabel(row.game)}` : ""}
              </small>
              <StatusChip player={row.player} />
              <GameChips player={row.player} outlook={outlook} />
              {leagueId && <Lookahead player={row.player} leagueId={leagueId} outlook={outlook} />}
            </div>
          ) : (
            <div className={styles.playerCell}>
              <em className={styles.emptySlot}>{row.id ? `Player ${row.id}` : "Empty slot"}</em>
            </div>
          )}
          <span className={styles.pointsCell}>
            <i>{fmt(row.proj)}</i>
            <i>{row.points != null && (started || row.points > 0) ? row.points.toFixed(2) : "—"}</i>
          </span>
        </div>
      ))}
      <div className={`${styles.lineupRow} ${styles.totalRow}`}>
        <span />
        <strong>Total</strong>
        <span className={styles.pointsCell}>
          <i>{fmt(lineup.projectedTotal)}</i>
          <i>{started ? total.toFixed(2) : "—"}</i>
        </span>
      </div>
    </section>
  );
}

function matchupOf(league: LeagueData, team: TeamData) {
  const matchup = league.matchups?.find(m => m.rosterId === team.rosterId);
  const opponentMatch = opponentMatchup(league, team.rosterId);
  const opponent = (league.teams || []).find(t => t.rosterId === opponentMatch?.rosterId);
  return { matchup, opponentMatch, opponent };
}

function Scoreboard({
  league,
  team,
  intents,
  onOpenManager,
}: {
  league: LeagueData;
  team: TeamData;
  intents: Intents;
  onOpenManager?: (id: string) => void;
}) {
  const { matchup, opponentMatch, opponent } = matchupOf(league, team);
  const window = effectiveWindow(league, team, intents);
  const record = `${team.wins}-${team.losses}${team.ties ? `-${team.ties}` : ""}`;

  if (isGuillotine(league)) {
    const g = guillotineStatus(league, team.rosterId);
    const zone = g?.zone || "safe";
    return (
      <div className={`${styles.scoreboard} ${styles[`zoneBox_${zone}`]}`}>
        <div className={styles.zoneBanner}>
          <b>{ZONE_LABEL[zone]}</b>
          <span>{g ? `Ranked ${g.rank} of ${g.of} by projection` : "No active matchup"}</span>
        </div>
        <div className={styles.sbGuillotine}>
          <div>
            <span>Projected</span>
            <strong>{g ? fmt(g.projected) : "—"}</strong>
            <small>Live pts {fmt(matchup?.points, 2)}</small>
          </div>
          <div>
            <span>Cut line</span>
            <strong>{g?.low ? fmt(g.low.value) : "—"}</strong>
            <small>{g?.low ? `Lowest projection: ${g.low.label}` : ""}</small>
          </div>
          <div>
            <span>Margin to cut</span>
            <strong>{!g ? "—" : g.marginToLow === 0 ? "You're lowest" : `+${g.marginToLow.toFixed(1)}`}</strong>
            <small>Projected points to spare</small>
          </div>
        </div>
      </div>
    );
  }

  if (!opponentMatch) {
    return (
      <div className={styles.scoreboard}>
        <div className={styles.verdictBanner}>
          <b>{noGameText(league, team.rosterId)}</b>
          {matchup && <span>your lineup projects {fmt(matchupProjected(league, matchup))}</span>}
        </div>
        <div className={styles.sbMeta}>
          <span>
            Record <b>{record}</b>
          </span>
        </div>
      </div>
    );
  }

  const mine = matchup?.points ?? 0,
    theirs = opponentMatch?.points ?? 0;
  const { myProj, theirProj, spread, verdict } = projectedOutcome(league, team.rosterId);
  const started = mine > 0 || theirs > 0;
  const share =
    myProj != null && theirProj != null && myProj + theirProj > 0 ? (myProj / (myProj + theirProj)) * 100 : 50;
  const lead = mine - theirs;
  return (
    <div className={`${styles.scoreboard} ${styles[`verdictBox_${verdict}`]}`}>
      <div className={styles.verdictBanner}>
        <b>{VERDICT_LABEL[verdict]}</b>
        {spread != null && (
          <span>
            {verdict === "toss-up"
              ? `${spread >= 0 ? "+" : ""}${spread.toFixed(1)} projected margin`
              : `by ${Math.abs(spread).toFixed(1)} projected points`}
          </span>
        )}
      </div>
      <div className={styles.sbSides}>
        <div className={styles.sbSide}>
          <span>{teamLabel(team)}</span>
          <strong>{matchup ? mine.toFixed(2) : "—"}</strong>
          <small>Proj {fmt(myProj)}</small>
        </div>
        <div className={styles.sbMiddle}>
          <b className={started ? (lead > 0 ? styles.leadUp : lead < 0 ? styles.leadDown : "") : ""}>
            {!matchup
              ? "No matchup"
              : started
                ? lead > 0
                  ? `Up ${lead.toFixed(2)}`
                  : lead < 0
                    ? `Down ${Math.abs(lead).toFixed(2)}`
                    : "Tied"
                : "Not started"}
          </b>
        </div>
        <div className={`${styles.sbSide} ${styles.sbRight}`}>
          <span>
            {opponent ? (
              <ManagerLink ownerId={opponent.ownerId} onOpen={onOpenManager}>
                {teamLabel(opponent)}
              </ManagerLink>
            ) : (
              "Opponent"
            )}
          </span>
          <strong>{opponentMatch ? theirs.toFixed(2) : "—"}</strong>
          <small>Proj {fmt(theirProj)}</small>
        </div>
      </div>
      <div className={styles.sbBar} aria-hidden="true">
        <i style={{ width: `${share}%` }} />
      </div>
      <div className={styles.sbMeta}>
        <span>
          Record <b>{record}</b>
        </span>
        {window && (
          <span>
            Window{" "}
            <b>
              {window.classification}
              {window.declared ? " (declared)" : ""}
            </b>
          </span>
        )}
      </div>
    </div>
  );
}

function LineupCheck({
  result,
  showing,
  onToggle,
}: {
  result: OptimizerResult;
  showing: boolean;
  onToggle: () => void;
}) {
  if (result.note) return <p className={styles.leagueNote}>{result.note}</p>;
  const locked =
    result.lockedCount > 0
      ? ` ${result.lockedCount} starter${result.lockedCount === 1 ? " has" : "s have"} already played and can't move.`
      : "";
  if (result.optimal) {
    return (
      <div className={`${styles.optBox} ${styles.optGood}`}>
        <div className={styles.optHead}>
          <CheckCircle2 size={16} />
          <div>
            <strong>Your lineup is already the highest-projected one this league allows</strong>
            <small>
              Projected total {result.currentTotal.toFixed(1)}.{locked}
            </small>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={`${styles.optBox} ${styles.optChange}`}>
      <div className={styles.optHead}>
        <Sparkles size={16} />
        <div>
          <strong>Suggested lineup: +{result.delta.toFixed(1)} projected points</strong>
          <small>
            {result.currentTotal.toFixed(1)} now, {result.suggestedTotal.toFixed(1)} suggested, {result.swaps.length}{" "}
            change{result.swaps.length === 1 ? "" : "s"}.{locked}
          </small>
        </div>
        <button type="button" className={styles.queueGhost} onClick={onToggle}>
          {showing ? "Show current lineup" : "Show suggested lineup"}
        </button>
      </div>
      <ul className={styles.optList}>
        {result.swaps.map(swap => (
          <li key={swap.in.id}>
            <span className={`${styles.optDelta} ${swap.delta >= 0 ? styles.optUp : styles.optDown}`}>
              {swap.delta >= 0 ? "+" : ""}
              {swap.delta.toFixed(1)}
            </span>
            <div>
              <b>
                Start {swap.in.name}
                {swap.out ? ` in place of ${swap.out.name}` : ` in the empty ${swap.slot} slot`}
              </b>
              <small>{swap.reason}</small>
            </div>
          </li>
        ))}
      </ul>
      {result.moves.length > 0 && <p className={styles.optMoves}>Slot moves needed: {result.moves.join(" · ")}</p>}
    </div>
  );
}

function TeamLineup({
  league,
  team,
  intents,
  onOpenManager,
  outlook,
}: {
  league: LeagueData;
  team: TeamData;
  intents: Intents;
  onOpenManager?: (id: string) => void;
  outlook?: LineupOutlook | null;
}) {
  const { matchup, opponentMatch, opponent } = matchupOf(league, team);
  const [showSuggested, setShowSuggested] = useState(false);
  const optimized = optimizeLineup(league, team, matchup);
  const shown = showSuggested && !optimized.optimal ? optimized.suggested : optimized.current;
  const changedIds =
    showSuggested && !optimized.optimal ? new Set(optimized.changes.map(change => change.in.id)) : undefined;
  const lineup = shown;
  const theirs = opponent && !isGuillotine(league) ? buildLineup(league, opponent, opponentMatch) : null;
  return (
    <>
      <Scoreboard league={league} team={team} intents={intents} onOpenManager={onOpenManager} />
      <LineupCheck result={optimized} showing={showSuggested} onToggle={() => setShowSuggested(value => !value)} />
      {theirs && opponent ? (
        <>
          <div className={styles.lineupVs}>
            <StartersPanel
              title={showSuggested && !optimized.optimal ? "Suggested lineup" : "Your lineup"}
              lineup={lineup}
              changed={changedIds}
              leagueId={league.id}
              outlook={outlook}
            />
            <StartersPanel
              title="Opponent"
              lineup={theirs}
              outlook={outlook}
              subtitle={
                <ManagerLink ownerId={opponent.ownerId} onOpen={onOpenManager}>
                  {teamLabel(opponent)}
                </ManagerLink>
              }
            />
          </div>
          <div className={styles.lineupBenchRow}>
            <BenchTable title="Your bench" players={lineup.bench} league={league} outlook={outlook} />
            <BenchTable title="Injured reserve" players={lineup.reserve} league={league} outlook={outlook} />
            <BenchTable title="Taxi squad" players={lineup.taxi} league={league} outlook={outlook} />
          </div>
        </>
      ) : (
        <div className={styles.lineupLayout}>
          <StartersPanel
            title={showSuggested && !optimized.optimal ? "Suggested lineup" : "Starting lineup"}
            lineup={lineup}
            changed={changedIds}
            leagueId={league.id}
            outlook={outlook}
          />
          <div className={styles.lineupSide}>
            <BenchTable title="Bench" players={lineup.bench} league={league} outlook={outlook} />
            <BenchTable title="Injured reserve" players={lineup.reserve} league={league} outlook={outlook} />
            <BenchTable title="Taxi squad" players={lineup.taxi} league={league} outlook={outlook} />
          </div>
        </div>
      )}
    </>
  );
}

function summaryFor(league: LeagueData, mine: TeamData | undefined): string {
  if (!league.ok) return "Unavailable";
  if (league.eliminated || mine?.eliminated) return "Eliminated";
  if (!mine) return "Team not matched";
  if (isGuillotine(league)) {
    const g = guillotineStatus(league, mine.rosterId);
    return g
      ? `${ZONE_LABEL[g.zone]} · ${g.rank} of ${g.of} by projection · ${g.marginToLow === 0 ? "lowest" : `+${g.marginToLow.toFixed(1)}`} vs cut line`
      : "No active matchup";
  }
  const { matchup, opponentMatch, opponent } = matchupOf(league, mine);
  if (!matchup || !opponentMatch) return noGameText(league, mine.rosterId);
  const out = projectedOutcome(league, mine.rosterId);
  const started = matchup.points > 0 || (opponentMatch?.points ?? 0) > 0;
  const score = started ? `${matchup.points.toFixed(1)}–${(opponentMatch?.points ?? 0).toFixed(1)} · ` : "";
  return `${VERDICT_LABEL[out.verdict]} · ${score}proj ${fmt(out.myProj)}–${fmt(out.theirProj)} vs ${opponent ? teamLabel(opponent) : "opponent"}`;
}

export default function LineupView({
  leagues,
  intents,
  onOpenManager,
  outlook,
}: {
  leagues: LeagueData[];
  intents: Intents;
  onOpenManager?: (id: string) => void;
  outlook?: LineupOutlook | null;
}) {
  const ordered = sortLeagues(leagues);
  const { collapsed, toggle, jump, collapseAll, expandAll } = useCollapsible(
    ordered.map(league => league.id),
    "ism-lineups-collapsed",
  );
  return (
    <section className={styles.modulePage}>
      <div className={styles.moduleHero}>
        <div>
          <div className={styles.sectionKicker}>Lineups &amp; matchups</div>
          <h2>Your lineups</h2>
          <p>
            Your starters next to your opponent&rsquo;s, by slot, plus your bench, for every active team, grouped
            Dynasty, Redraft, then Guillotine. Fold a league down or jump between them with the bar below. Click any
            name for the player card.
          </p>
        </div>
      </div>
      <LeagueNav leagues={ordered} onJump={jump} onCollapseAll={collapseAll} onExpandAll={expandAll} />
      {ordered.length === 0 ? (
        <div className={styles.emptyState}>
          <RefreshCw size={20} className={styles.spinning} />
          <strong>Loading your lineups…</strong>
          <span>Fetching rosters from Sleeper.</span>
        </div>
      ) : (
        ordered.map(league => {
          const mine = findMine(league);
          const folded = Boolean(collapsed[league.id]);
          return (
            <article className={styles.leagueCard} id={`lg-${league.id}`} key={league.id}>
              <LeagueHeader
                type={league.type}
                name={league.name}
                meta={league.eliminated ? "Eliminated" : league.ok ? `Week ${league.week || "—"}` : "Unavailable"}
                summary={summaryFor(league, mine)}
                collapsed={folded}
                onToggle={() => toggle(league.id)}
              />
              {!folded &&
                (!league.ok ? (
                  <p className={styles.leagueWarning}>{league.error || "Sleeper could not return this league."}</p>
                ) : league.eliminated || mine?.eliminated ? (
                  <p className={styles.leagueWarning}>
                    Your team has been eliminated from this {isGuillotine(league) ? "guillotine " : ""}league, so there
                    is no active lineup.
                  </p>
                ) : !mine ? (
                  <p className={styles.leagueWarning}>
                    Your team wasn&rsquo;t matched in this league. Check your team identity in Integrations.
                  </p>
                ) : (
                  <TeamLineup
                    league={league}
                    team={mine}
                    intents={intents}
                    onOpenManager={onOpenManager}
                    outlook={outlook}
                  />
                ))}
              {!folded && league.ok && isDynasty(league) && league.windowError && (
                <p className={styles.leagueNote}>Team window unavailable right now.</p>
              )}
            </article>
          );
        })
      )}
    </section>
  );
}
