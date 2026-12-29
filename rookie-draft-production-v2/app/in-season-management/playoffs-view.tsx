"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, RefreshCw, Trophy } from "lucide-react";
import {
  isGuillotine,
  NISKAYUNA_FINAL_BONUS,
  sortLeagues,
  teamLabel,
  winBoost,
  type LeagueData,
} from "@/lib/in-season";
import { formatOdds, type BracketGame } from "@/lib/season-sim";
import type { SeasonOdds } from "@/lib/season-odds";
import { ManagerLink } from "./league-nav";
import PlayoffLineups, { usePlayoffProjections } from "./playoff-lineups-view";
import base from "./playoff-lineups.module.css";
import css from "./playoff-bracket.module.css";

type OddsTeam = SeasonOdds["teams"][number];
type Ctx = {
  odds: SeasonOdds;
  team: (id: string) => {
    label: string;
    ownerId?: string;
    isMine: boolean;
    seed: number | null;
    wins: number;
    record: string;
  };
  onOpenManager?: (id: string) => void;
};

const CERTAIN = 1 - 1e-9;
const MAX_ROWS = 4;
const weeksText = (weeks: number[]) =>
  weeks.length > 1 ? `Weeks ${weeks[0]}–${weeks[weeks.length - 1]}` : `Week ${weeks[0]}`;
const seedOf = (t: OddsTeam | undefined) => {
  const i = t ? t.seedDist.findIndex(p => p >= CERTAIN) : -1;
  return i < 0 ? null : i + 1;
};

function Name({ id, ctx }: { id: string; ctx: Ctx }) {
  const t = ctx.team(id);
  return (
    <span className={css.name}>
      {t.seed != null && <b>#{t.seed}</b>}
      {t.isMine ? (
        <strong>{t.label}</strong>
      ) : (
        <ManagerLink ownerId={t.ownerId} onOpen={ctx.onOpenManager}>
          {t.label}
        </ManagerLink>
      )}
      {t.isMine && <em className={css.you}>You</em>}
    </span>
  );
}

/** Points for a team across a game's weeks: real or live scores, with any win boost or final bonus added. Null before it has points. */
function scoreOf(ctx: Ctx, game: BracketGame, id: string, extra: number): number | null {
  const values = game.weeks.map(week => ctx.odds.playoffScores[week]?.[id]).filter((v): v is number => v != null);
  return values.length ? values.reduce((a, b) => a + b, 0) + extra : null;
}

function GameCard({ game, ctx, games }: { game: BracketGame; ctx: Ctx; games: BracketGame[] }) {
  const { odds } = ctx;
  const mine = game.teams.some(t => ctx.team(t.rosterId).isMine);
  const done = odds.lastScored >= game.weeks[game.weeks.length - 1];
  const bowlOrPool = game.kind === "pool" || game.kind === "bye";
  const sides = bowlOrPool
    ? [game.teams]
    : [game.teams.filter(t => t.side === 0), game.teams.filter(t => t.side === 1)];
  const known = sides.every(side => side.every(t => t.reach >= CERTAIN));
  const top = game.pairs[0];
  const boosted = odds.custom && odds.regularSeasonOver && (game.kind === "game" || game.kind === "bonus");
  const opponentOf = (id: string) => game.teams.find(t => t.rosterId !== id)?.rosterId;
  const bonusWinner = games.find(g => g.kind === "bonus")?.teams.find(t => t.win >= CERTAIN)?.rosterId;
  const extraOf = (id: string) => {
    if (boosted && known) {
      const opp = opponentOf(id);
      return opp ? winBoost(ctx.team(id).wins, ctx.team(opp).wins) : 0;
    }
    return game.kind === "pool" && bonusWinner === id ? NISKAYUNA_FINAL_BONUS : 0;
  };

  if (game.kind === "bye") {
    return (
      <div className={`${css.game} ${css.bye} ${mine && known ? css.mine : ""}`}>
        <div className={css.gameHead}>
          <span>First-round bye</span>
        </div>
        {game.teams.slice(0, MAX_ROWS).map(t => (
          <div className={css.row} key={t.rosterId}>
            <Name id={t.rosterId} ctx={ctx} />
            {!known && <small>{formatOdds(t.reach)}</small>}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={`${css.game} ${mine && known ? css.mine : ""} ${game.kind === "bowl" ? css.bowl : ""}`}>
      <div className={css.gameHead}>
        <span>{game.title}</span>
        <small>
          {game.kind === "bonus"
            ? `Both in the final · winner gets +${NISKAYUNA_FINAL_BONUS}`
            : game.kind === "bowl"
              ? "Total points, three weeks"
              : known
                ? done
                  ? "Final score"
                  : "Win chance"
                : "Gets here · win chance if so"}
        </small>
      </div>
      {sides.map((side, index) => (
        <div key={index} className={css.side}>
          {index > 0 && <div className={css.vs}>vs</div>}
          {side.slice(0, bowlOrPool ? 8 : MAX_ROWS).map(t => {
            const cond = t.reach ? t.win / t.reach : 0;
            const extra = extraOf(t.rosterId);
            const score = known ? scoreOf(ctx, game, t.rosterId, extra) : null;
            const projected =
              known &&
              score == null &&
              odds.projected &&
              game.weeks.length === 1 &&
              odds.projected.week === game.weeks[0]
                ? odds.projected.points[t.rosterId]
                : undefined;
            return (
              <div className={css.team} key={t.rosterId}>
                <div className={css.row}>
                  <Name id={t.rosterId} ctx={ctx} />
                  {known && done ? (
                    <span className={css.nums}>
                      <b>{score != null ? score.toFixed(2) : "—"}</b>
                      {t.win >= CERTAIN && <em className={css.won}>Won</em>}
                    </span>
                  ) : (
                    <span className={css.nums}>
                      {t.reach < CERTAIN && <small>{formatOdds(t.reach)}</small>}
                      <b>{formatOdds(cond)}</b>
                    </span>
                  )}
                </div>
                {known && !done && (
                  <div className={css.bar} aria-hidden="true">
                    <i style={{ width: `${cond * 100}%` }} />
                  </div>
                )}
                {known && (extra > 0 || (!done && (score != null || projected != null))) && (
                  <small className={css.sub}>
                    {!done && score != null
                      ? `${score.toFixed(2)} so far`
                      : projected != null
                        ? `Projected ${(projected + extra).toFixed(1)}`
                        : ""}
                    {extra > 0 && (
                      <em className={css.boost}>
                        +{extra} {game.kind === "pool" ? "bonus" : "boost"}
                      </em>
                    )}
                  </small>
                )}
              </div>
            );
          })}
          {!bowlOrPool && side.length > MAX_ROWS && (
            <small className={css.more}>
              +{side.length - MAX_ROWS} more, {formatOdds(side.slice(MAX_ROWS).reduce((sum, t) => sum + t.reach, 0))}{" "}
              combined
            </small>
          )}
        </div>
      ))}
      {!known && top && (
        <p className={css.likely}>
          Most likely: <b>{ctx.team(top.a).label}</b> vs <b>{ctx.team(top.b).label}</b> ({formatOdds(top.p)}).{" "}
          {ctx.team(top.aWin >= 0.5 ? top.a : top.b).label} wins {formatOdds(Math.max(top.aWin, 1 - top.aWin))}.
        </p>
      )}
    </div>
  );
}

/** Each opponent I could face, how likely that is, and my chance to beat them. */
function Road({ games, myId, ctx }: { games: BracketGame[]; myId: string; ctx: Ctx }) {
  // Standard leagues: one step per round (before seeds lock I could land in either half). Niskayuna: one step per game, since each means something different.
  const ahead = games.filter(g => ctx.odds.lastScored < g.weeks[g.weeks.length - 1]);
  const groups = ctx.odds.custom
    ? ahead.map(g => [g])
    : [...new Set(ahead.map(g => g.round))]
        .flatMap(round => [
          ahead.filter(g => g.round === round && g.kind !== "bye"),
          ahead.filter(g => g.round === round && g.kind === "bye"),
        ])
        .filter(list => list.length);
  const steps = groups
    .map(list => {
      const game = list[0];
      const faced = new Map<string, { p: number; win: number }>();
      for (const pair of list.flatMap(g => g.pairs)) {
        if (pair.a !== myId && pair.b !== myId) continue;
        const opp = pair.a === myId ? pair.b : pair.a,
          win = pair.a === myId ? pair.aWin : 1 - pair.aWin;
        const item = faced.get(opp) || { p: 0, win: 0 };
        faced.set(opp, { p: item.p + pair.p, win: item.win + pair.p * win });
      }
      const spots = list.flatMap(g => g.teams).filter(t => t.rosterId === myId);
      const reach = spots.reduce((sum, t) => sum + t.reach, 0);
      return {
        game,
        reach,
        win: spots.reduce((sum, t) => sum + t.win, 0),
        opponents: [...faced.entries()]
          .map(([id, v]) => ({ id, p: v.p, win: v.p ? v.win / v.p : 0 }))
          .sort((a, b) => b.p - a.p),
      };
    })
    .filter(step => step.reach > 0);
  if (!steps.length) return null;
  return (
    <section className={css.panel}>
      <h3>Your road</h3>
      <p className={css.hint}>Who you could face each week, how likely it is, and your chance to beat them.</p>
      <ol className={css.road}>
        {steps.map(({ game, reach, win, opponents }) => (
          <li key={game.id}>
            <div className={css.roadHead}>
              <strong>
                {weeksText(game.weeks)} · {game.title}
              </strong>
              <span>{reach >= CERTAIN ? "" : `You get here ${formatOdds(reach)}`}</span>
            </div>
            {game.kind === "bye" ? (
              <p className={css.hint}>First-round bye.</p>
            ) : game.kind === "pool" ? (
              <p className={css.hint}>
                Four teams, highest score wins. Your chance: {formatOdds(reach ? win / reach : 0)}
                {reach >= CERTAIN ? "" : " if you get there"}.
              </p>
            ) : (
              opponents.map(o => (
                <div className={css.roadRow} key={o.id}>
                  <Name id={o.id} ctx={ctx} />
                  <small>
                    {opponents.length > 1 || reach < CERTAIN ? `${formatOdds(reach ? o.p / reach : 0)} likely` : ""}
                  </small>
                  <b>Win {formatOdds(o.win)}</b>
                </div>
              ))
            )}
          </li>
        ))}
      </ol>
      {steps.some(s => s.opponents.length > 1) && (
        <p className={css.hint}>&ldquo;Likely&rdquo; assumes you reach that game.</p>
      )}
    </section>
  );
}

function LeagueBracket({
  league,
  odds,
  onOpenManager,
}: {
  league: LeagueData;
  odds: SeasonOdds;
  onOpenManager?: (id: string) => void;
}) {
  const oddsTeams = new Map(odds.teams.map(t => [t.rosterId, t]));
  const leagueTeams = new Map((league.teams || []).map(t => [t.rosterId, t]));
  const ctx: Ctx = {
    odds,
    onOpenManager,
    team: id => {
      const o = oddsTeams.get(id),
        t = leagueTeams.get(id);
      return {
        label: t ? teamLabel(t) : o?.name || "Team",
        ownerId: t?.ownerId,
        isMine: Boolean(o?.isMine || t?.isMine),
        seed: seedOf(o),
        wins: o?.expectedWins ?? 0,
        record: o?.record || "",
      };
    },
  };
  const games = odds.games;
  const rounds = [...new Set(games.map(g => g.round))].sort((a, b) => a - b);
  const last = rounds[rounds.length - 1];
  const contenders = odds.teams
    .filter(t => t.playoffs > 0)
    .sort((a, b) => b.title - a.title || b.final - a.final || b.playoffs - a.playoffs);
  const semis = !odds.custom && rounds.length > 2;
  const reachRound = (id: string, round: number) =>
    games
      .filter(g => g.round === round && g.kind !== "bowl")
      .flatMap(g => g.teams)
      .filter(t => t.rosterId === id)
      .reduce((sum, t) => sum + t.reach, 0);
  const bonusOf = (id: string) =>
    games
      .find(g => g.kind === "bonus")
      ?.teams.filter(t => t.rosterId === id)
      .reduce((sum, t) => sum + t.win, 0) || 0;
  const best = contenders[0]?.title || 1;
  const me = odds.teams.find(t => t.isMine);
  const locked = odds.regularSeasonOver;

  return (
    <div className={base.panel}>
      {odds.warnings.map(w => (
        <p className={base.note} key={w}>
          <AlertTriangle size={13} /> {w}
        </p>
      ))}
      {odds.custom && (
        <p className={css.rules}>
          <b>League rules:</b> seeds 1–4 are double elimination and 5–8 are single elimination. In Weeks 15 and 16 the
          team with more regular-season wins adds the difference to its score. A top-4 seed that wins both weeks gets +
          {NISKAYUNA_FINAL_BONUS} in the four-team final.
        </p>
      )}
      {odds.reseed && (
        <p className={css.rules}>
          <b>League rules:</b> this league re-seeds after each round, so the best seed left plays the worst seed left.
        </p>
      )}

      <section className={css.panel}>
        <h3>Title odds</h3>
        <div className={css.tableWrap}>
          <table className={css.table}>
            <thead>
              <tr>
                <th>Team</th>
                {!locked && <th>Playoffs</th>}
                {semis && <th>Semis</th>}
                {odds.custom && <th>+{NISKAYUNA_FINAL_BONUS}</th>}
                <th>Final</th>
                <th>Title</th>
              </tr>
            </thead>
            <tbody>
              {contenders.map(t => (
                <tr key={t.rosterId} className={ctx.team(t.rosterId).isMine ? css.mineRow : ""}>
                  <td>
                    <Name id={t.rosterId} ctx={ctx} />
                    <small className={css.record}>{t.record}</small>
                  </td>
                  {!locked && <td>{formatOdds(t.playoffs)}</td>}
                  {semis && <td>{formatOdds(reachRound(t.rosterId, last - 1))}</td>}
                  {odds.custom && <td>{formatOdds(bonusOf(t.rosterId))}</td>}
                  <td>{formatOdds(t.final)}</td>
                  <td className={css.titleCell}>
                    <b>{formatOdds(t.title)}</b>
                    <div className={css.bar} aria-hidden="true">
                      <i style={{ width: `${(t.title / best) * 100}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={css.panel}>
        <h3>Bracket</h3>
        {!locked && (
          <p className={css.hint}>Seeds aren&rsquo;t final, so each spot shows the teams most likely to fill it.</p>
        )}
        <div className={css.rounds} style={{ ["--rounds" as string]: rounds.length }}>
          {rounds.map(round => {
            const list = games.filter(g => g.round === round);
            const main = list.find(g => g.kind !== "bowl") || list[0];
            return (
              <div className={css.round} key={round}>
                <h4>
                  {odds.custom ? (round === last ? "Final" : `Round ${round + 1}`) : main.title}
                  <small>{weeksText(main.weeks)}</small>
                </h4>
                {list.map(game => (
                  <GameCard
                    key={game.id}
                    game={
                      odds.custom
                        ? game
                        : {
                            ...game,
                            title:
                              list.length > 1
                                ? `Game ${list.filter(g => g.kind === "game").indexOf(game) + 1}`
                                : "Title game",
                          }
                    }
                    games={games}
                    ctx={ctx}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </section>

      {me && odds.state === "live" && <Road games={games} myId={me.rosterId} ctx={ctx} />}
      <p className={base.footnote}>{odds.basis} Win chances are estimates from scoring so far, not guarantees.</p>
    </div>
  );
}

/** My standing in this league, shown above both halves of the page. */
function Summary({ league, odds }: { league: LeagueData; odds: SeasonOdds }) {
  const me = odds.teams.find(t => t.isMine),
    seed = seedOf(me);
  const champ = odds.state === "final" ? odds.teams.find(t => t.title >= CERTAIN) : undefined;
  const champTeam = champ && (league.teams || []).find(t => t.rosterId === champ.rosterId);
  return (
    <div className={base.summary}>
      {champ && (
        <span className={`${base.pill} ${base.status_in}`}>
          Champion: {champTeam ? teamLabel(champTeam) : champ.name}
        </span>
      )}
      {me && me.playoffs > 0 && (
        <>
          {seed && <span className={`${base.pill} ${base.status_in}`}>You are seed {seed}</span>}
          {!odds.regularSeasonOver && <span className={base.pill}>Playoffs {formatOdds(me.playoffs)}</span>}
          <span className={base.pill}>Reach the final {formatOdds(me.final)}</span>
          <span className={base.pill}>Win it all {formatOdds(me.title)}</span>
        </>
      )}
      {me && me.playoffs === 0 && <span className={`${base.pill} ${base.status_out}`}>You missed the playoffs</span>}
    </div>
  );
}

type View = "bracket" | "lineups";

export default function PlayoffsView({
  leagues,
  odds,
  error,
  refreshKey = 0,
  onOpenManager,
}: {
  leagues: LeagueData[];
  odds: Record<string, SeasonOdds>;
  error?: string;
  refreshKey?: number;
  onOpenManager?: (id: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [view, setView] = useState<View>("bracket");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setSelected(params.get("league") || "");
    if (params.get("view") === "lineups") setView("lineups");
  }, []);
  // Keep the league and view in the address, so a refresh or a saved link opens the same thing.
  const go = (league: string, next: View) => {
    setSelected(league);
    setView(next);
    window.history.replaceState(null, "", `?league=${league}${next === "lineups" ? "&view=lineups" : ""}`);
  };
  const shown = useMemo(() => sortLeagues(leagues).filter(l => !isGuillotine(l)), [leagues]);
  const active = shown.find(l => l.id === selected) || shown[0];
  const projections = usePlayoffProjections(shown, view === "lineups", refreshKey);
  const tabsRef = useRef<HTMLDivElement>(null);
  const activeId = active?.id;
  useEffect(() => {
    const box = tabsRef.current,
      tab = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (box && tab) box.scrollLeft = tab.offsetLeft - box.offsetLeft - (box.clientWidth - tab.clientWidth) / 2;
  }, [activeId]);
  const activeOdds = active ? odds[active.id] : undefined;
  const loaded = Object.keys(odds).length > 0;
  return (
    <section className={base.page}>
      <div className={base.hero}>
        <div className={base.icon}>
          <Trophy size={19} />
        </div>
        <div>
          <div className={base.kicker}>Playoffs</div>
          <h2>Playoffs</h2>
          <p>
            Pick a league, then switch between its bracket and odds and your best lineup for each playoff week. Odds
            come from playing out the season 100,000 times.
          </p>
        </div>
      </div>
      {leagues.length === 0 && (
        <div className={base.empty}>
          <RefreshCw size={18} className={base.spin} />
          <strong>Loading Sleeper league data</strong>
        </div>
      )}
      {active && (
        <>
          <div ref={tabsRef} className={base.tabs} role="tablist" aria-label="Leagues">
            {shown.map(league => {
              const me = odds[league.id]?.teams.find(t => t.isMine),
                seed = seedOf(me);
              return (
                <button
                  key={league.id}
                  type="button"
                  role="tab"
                  aria-selected={active.id === league.id}
                  className={`${base.tab} ${active.id === league.id ? base.tabOn : ""}`}
                  onClick={() => go(league.id, view)}
                >
                  <span>{league.type}</span>
                  <strong>{league.name}</strong>
                  <small>
                    {!me
                      ? "—"
                      : me.playoffs === 0
                        ? "Missed the playoffs"
                        : `${seed ? `Seed ${seed} · ` : ""}Title ${formatOdds(me.title)}`}
                  </small>
                </button>
              );
            })}
          </div>
          {activeOdds?.teams?.length ? <Summary league={active} odds={activeOdds} /> : null}
          <div className={css.toggle} role="group" aria-label="Show">
            <button type="button" aria-pressed={view === "bracket"} onClick={() => go(active.id, "bracket")}>
              Bracket &amp; odds
            </button>
            <button type="button" aria-pressed={view === "lineups"} onClick={() => go(active.id, "lineups")}>
              Your lineups
            </button>
          </div>
          {view === "lineups" ? (
            <PlayoffLineups key={active.id} league={active} odds={activeOdds} projections={projections} />
          ) : activeOdds?.games?.length ? (
            <LeagueBracket key={active.id} league={active} odds={activeOdds} onOpenManager={onOpenManager} />
          ) : error ? (
            <div className={base.errorBanner} role="alert">
              <AlertTriangle size={16} /> {error}
            </div>
          ) : !loaded ? (
            <div className={base.empty}>
              <RefreshCw size={18} className={base.spin} />
              <strong>Working out playoff odds…</strong>
            </div>
          ) : (
            <div className={base.empty}>
              <strong>No bracket for this league right now.</strong>
              <span>{activeOdds?.message || "Sleeper returned no playoff data."}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
