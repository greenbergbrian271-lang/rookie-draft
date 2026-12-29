"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import {
  buildRootingGuide,
  buildStandings,
  findMine,
  guillotineBoard,
  isDynasty,
  matchupProjected,
  isGuillotine,
  matchupPairs,
  playoffFormat,
  sortLeagues,
  teamLabel,
  type Intent,
  type Intents,
  type LeagueData,
  type StandingRow,
} from "@/lib/in-season";
import { formatOdds, mostLikely } from "@/lib/season-sim";
import type { SeasonOdds } from "@/lib/season-odds";
import { LeagueHeader, LeagueNav, ManagerLink } from "./league-nav";
import { useCollapsible } from "./use-collapsible";
import pcss from "./playoff-picture.module.css";
import styles from "./in-season-management.module.css";

const pts = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function WindowTag({ value }: { value?: string }) {
  if (!value) return <span className={styles.dash}>—</span>;
  const key =
    value === "Contender"
      ? styles.windowContender
      : value === "Rebuilder"
        ? styles.windowRebuilder
        : styles.windowMiddle;
  return <span className={`${styles.windowTag} ${key}`}>{value === "Stuck in the Middle" ? "Middle" : value}</span>;
}

type SortKey =
  | "rank"
  | "team"
  | "wkrank"
  | "tier"
  | "window"
  | "record"
  | "status"
  | "pf"
  | "avg"
  | "pa"
  | "max"
  | "eff"
  | "playoffs"
  | "bye"
  | "title"
  | "pick";
type Sort = { key: SortKey; dir: "asc" | "desc" };
/** Direction a column sorts in on its first click: best-first for stats and odds, A–Z / 1–N for names and ranks. */
const FIRST_DIR: Record<SortKey, "asc" | "desc"> = {
  rank: "asc",
  team: "asc",
  wkrank: "asc",
  tier: "asc",
  window: "asc",
  record: "desc",
  status: "asc",
  pf: "desc",
  avg: "desc",
  pa: "desc",
  max: "desc",
  eff: "desc",
  playoffs: "desc",
  bye: "desc",
  title: "desc",
  pick: "asc",
};
const WINDOW_ORDER: Record<string, number> = { Contender: 0, "Stuck in the Middle": 1, Middle: 1, Rebuilder: 2 };

function SortHeader({
  label,
  k,
  sort,
  onSort,
  className,
}: {
  label: string;
  k: SortKey;
  sort: Sort;
  onSort: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === k;
  return (
    <th className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        className={`${styles.sortBtn} ${active ? styles.sortActive : ""}`}
        onClick={() => onSort(k)}
        title={`Sort by ${label}`}
      >
        {label}
        {active ? (
          sort.dir === "asc" ? (
            <ArrowUp size={10} aria-hidden />
          ) : (
            <ArrowDown size={10} aria-hidden />
          )
        ) : (
          <span className={styles.sortSpacer} aria-hidden />
        )}
      </button>
    </th>
  );
}

function StandingsTable({
  league,
  rows,
  weekRank,
  onOpenManager,
  odds,
}: {
  league: LeagueData;
  rows: StandingRow[];
  weekRank: Map<string, number>;
  onOpenManager?: (id: string) => void;
  odds?: SeasonOdds;
}) {
  const guillotine = isGuillotine(league);
  const dynasty = isDynasty(league);
  const format = playoffFormat(league);
  const custom = format.custom;
  const showPa = rows.some(row => row.pa > 0);
  const showMax = rows.some(row => row.max > 0);
  const live = !guillotine && odds?.state === "live" ? odds : undefined;
  const oddsOf = new Map((live?.teams || []).map(t => [t.rosterId, t]));
  const showDraft = Boolean(live && dynasty && live.teams.some(t => t.draftSlotDist));
  const mineOdds =
    live?.teams.find(t => t.isMine) || (live ? oddsOf.get(rows.find(r => r.isMine)?.team.rosterId || "") : undefined);

  // Sorting: click a header to sort by it, click again to flip; "#" puts the table back in standings order.
  const [sort, setSort] = useState<Sort>({ key: "rank", dir: "asc" });
  const onSort = (key: SortKey) =>
    setSort(cur => (cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: FIRST_DIR[key] }));
  const value = (row: StandingRow, key: SortKey): number | string | null => {
    const o = oddsOf.get(row.team.rosterId);
    switch (key) {
      case "rank":
      case "tier":
        return row.rank;
      case "team":
        return teamLabel(row.team).toLowerCase();
      case "wkrank":
        return row.eliminated ? null : (weekRank.get(row.team.rosterId) ?? null);
      case "window":
        return row.window?.classification ? (WINDOW_ORDER[row.window.classification] ?? 1) : null;
      case "record": {
        const g = row.wins + row.losses + row.ties;
        return g ? (row.wins + row.ties / 2) / g + row.pf / 1e9 : null;
      }
      case "status":
        return row.eliminated ? 1 : 0;
      case "pf":
        return row.pf;
      case "avg":
        return row.avg;
      case "pa":
        return showPa ? row.pa : null;
      case "max":
        return row.max || null;
      case "eff":
        return row.efficiency;
      case "playoffs":
        return o?.playoffs ?? null;
      case "bye":
        return o?.bye ?? null;
      case "title":
        return o?.title ?? null;
      case "pick": {
        const m = mostLikely(o?.draftSlotDist);
        return m ? m.n - m.p / 10 : null;
      }
    }
  };
  const sorted =
    sort.key === "rank" && sort.dir === "asc"
      ? rows
      : [...rows].sort((a, b) => {
          const va = value(a, sort.key),
            vb = value(b, sort.key);
          if (va == null && vb == null) return a.rank - b.rank;
          if (va == null) return 1; // blanks always last
          if (vb == null) return -1;
          const cmp = typeof va === "string" ? va.localeCompare(String(vb)) : (va as number) - (vb as number);
          return (sort.dir === "asc" ? cmp : -cmp) || a.rank - b.rank;
        });
  // The tier / cut lines only make sense in standings order.
  const standingsOrder = sort.key === "rank" || sort.key === "tier" || (sort.key === "record" && sort.dir === "desc");
  const H = (label: string, k: SortKey, className?: string) => (
    <SortHeader label={label} k={k} sort={sort} onSort={onSort} className={className} />
  );
  return (
    <section className={styles.lineupPanel}>
      <div className={styles.lineupPanelTitle}>
        <b>Standings</b>
        <span>
          Click a column to sort; # resets · PF = points for · Avg/Wk = PF per scored week · PA = points against · Max
          PF = best possible lineup
        </span>
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.standingsTable}>
          <thead>
            <tr>
              {H("#", "rank")}
              {H("Team", "team")}
              {guillotine && H("Wk rank", "wkrank", styles.center)}
              {custom && H("Playoffs", "tier")}
              {dynasty && H("Window", "window")}
              {guillotine ? H("Status", "status") : H("Record", "record", styles.center)}
              {H("PF", "pf", styles.num)}
              {H("Avg/Wk", "avg", styles.num)}
              {showPa && H("PA", "pa", styles.num)}
              {showMax && H("Max PF", "max", styles.num)}
              {showMax && H("Eff.", "eff", styles.num)}
              {live && H("Playoffs", "playoffs", styles.num)}
              {live && H(live.byeLabel, "bye", styles.num)}
              {live && H("Title", "title", styles.num)}
              {showDraft && H("Likely pick", "pick", styles.num)}
            </tr>
          </thead>
          <tbody>
            {sorted.map(row => (
              <tr
                key={row.team.rosterId}
                className={`${row.isMine ? styles.mineRow : ""} ${row.eliminated ? styles.outRow : ""} ${custom && standingsOrder && row.rank === format.topTier ? pcss.divTier : ""} ${custom && standingsOrder && row.rank === format.teams ? pcss.divCut : ""}`}
              >
                <td>{row.rank}</td>
                <td>
                  <strong>
                    {row.isMine ? (
                      teamLabel(row.team)
                    ) : (
                      <ManagerLink ownerId={row.team.ownerId} onOpen={onOpenManager}>
                        {teamLabel(row.team)}
                      </ManagerLink>
                    )}
                  </strong>
                  {row.isMine && <span className={styles.youTag}>You</span>}
                </td>
                {guillotine && (
                  <td className={styles.center}>{row.eliminated ? "—" : (weekRank.get(row.team.rosterId) ?? "—")}</td>
                )}
                {custom && (
                  <td>
                    <span
                      className={`${pcss.tag} ${row.rank <= format.topTier ? pcss.tagUpper : row.rank <= format.teams ? pcss.tagLower : pcss.tagOut}`}
                    >
                      {row.rank <= format.topTier ? "Upper" : row.rank <= format.teams ? "Lower" : "Out"}
                    </span>
                  </td>
                )}
                {dynasty && (
                  <td>
                    <WindowTag value={row.window?.classification} />
                  </td>
                )}
                {guillotine ? (
                  <td>{row.eliminated ? "Eliminated" : "Alive"}</td>
                ) : (
                  <td className={styles.center}>
                    {row.wins}-{row.losses}
                    {row.ties ? `-${row.ties}` : ""}
                  </td>
                )}
                <td className={styles.num}>{pts(row.pf)}</td>
                <td className={styles.num}>{row.avg != null ? pts(row.avg) : "—"}</td>
                {showPa && <td className={styles.num}>{pts(row.pa)}</td>}
                {showMax && <td className={styles.num}>{row.max ? pts(row.max) : "—"}</td>}
                {showMax && (
                  <td className={styles.num}>
                    {row.efficiency != null ? `${(row.efficiency * 100).toFixed(1)}%` : "—"}
                  </td>
                )}
                {live && <td className={styles.num}>{formatOdds(oddsOf.get(row.team.rosterId)?.playoffs)}</td>}
                {live && <td className={styles.num}>{formatOdds(oddsOf.get(row.team.rosterId)?.bye)}</td>}
                {live && <td className={styles.num}>{formatOdds(oddsOf.get(row.team.rosterId)?.title)}</td>}
                {showDraft && (
                  <td className={styles.num}>
                    {(() => {
                      const m = mostLikely(oddsOf.get(row.team.rosterId)?.draftSlotDist);
                      return m ? `#${m.n} · ${formatOdds(m.p)}` : "—";
                    })()}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {live && mineOdds?.ifWin && mineOdds.ifLose && (
        <p className={pcss.legend}>
          <b>Your next game:</b> win and your playoff odds are {formatOdds(mineOdds.ifWin.playoffs)} (
          {live.byeLabel.toLowerCase()} {formatOdds(mineOdds.ifWin.bye)}); lose and they are{" "}
          {formatOdds(mineOdds.ifLose.playoffs)} ({live.byeLabel.toLowerCase()} {formatOdds(mineOdds.ifLose.bye)}).
        </p>
      )}
      {live && (
        <p className={pcss.legend}>
          Odds: {live.basis}
          {showDraft ? " Likely pick = your own pick's most likely slot next year." : ""}
          {live.warnings.length ? " " + live.warnings.join(" ") : ""}
        </p>
      )}
      {!guillotine && odds && odds.state === "error" && <p className={pcss.legend}>Odds unavailable: {odds.message}</p>}
      {custom && (
        <p className={pcss.legend}>
          Green line: the top {format.topTier} seeds get the double-elimination bracket. Red dashed line: the playoff
          cut at {format.teams}.
        </p>
      )}
    </section>
  );
}

function LeagueBlock({
  league,
  odds,
  intents,
  onIntent,
  onOpenManager,
  folded,
  onToggle,
}: {
  league: LeagueData;
  odds?: SeasonOdds;
  intents: Intents;
  onIntent: (leagueId: string, intent: Intent | null) => void;
  onOpenManager?: (id: string) => void;
  folded: boolean;
  onToggle: () => void;
}) {
  const guillotine = isGuillotine(league);
  const mine = findMine(league);
  const standings = buildStandings(league, mine?.rosterId, intents);
  const guide = buildRootingGuide(league, intents);
  const computed = mine ? league.windows?.[mine.rosterId]?.classification : undefined;
  const declared = intents[league.id];
  const teams = league.teams || [];
  const byRoster = new Map(teams.map(team => [team.rosterId, team]));
  const scoreOf = (rosterId: string) => league.matchups?.find(m => m.rosterId === rosterId)?.points;
  const pairs = matchupPairs(league);
  const board = guillotine ? guillotineBoard(league) : [];
  const weekRank = new Map<string, number>(board.map(row => [row.rosterId, row.rank]));
  const projOf = (rosterId: string) =>
    matchupProjected(
      league,
      league.matchups?.find(m => m.rosterId === rosterId),
    ) ?? 0;
  const low = board[board.length - 1];
  return (
    <article className={styles.leagueCard} id={`lg-${league.id}`}>
      <LeagueHeader
        type={league.type}
        name={league.name}
        meta={`Week ${league.week || "—"}`}
        collapsed={folded}
        onToggle={onToggle}
        summary={
          mine
            ? `${isGuillotine(league) ? "" : `${mine.wins}-${mine.losses} · `}#${standings.find(r => r.isMine)?.rank ?? "—"} of ${standings.length}${guide.headline ? ` · ${guide.headline}` : ""}`
            : undefined
        }
      />
      {!folded && (
        <>
          {isDynasty(league) && mine && (
            <div className={styles.intentBox}>
              <div>
                <strong>Your direction for this league</strong>
                <small>
                  League Intelligence reads you as <b>{computed || "unknown"}</b>.
                  {declared ? ` You declared ${declared}, which overrides it.` : " Declare a direction to override it."}
                </small>
              </div>
              <div className={styles.intentButtons} role="group" aria-label="Declare intent">
                <button
                  type="button"
                  className={declared === "Contend" ? styles.intentOn : ""}
                  onClick={() => onIntent(league.id, declared === "Contend" ? null : "Contend")}
                >
                  Go for it (Contend)
                </button>
                <button
                  type="button"
                  className={declared === "Rebuild" ? styles.intentOn : ""}
                  onClick={() => onIntent(league.id, declared === "Rebuild" ? null : "Rebuild")}
                >
                  Focus on next year (Rebuild)
                </button>
              </div>
            </div>
          )}

          <div className={styles.guideBox} data-mode={guide.mode}>
            <strong>{guide.headline}</strong>
            <p>{guide.detail}</p>
            {guillotine && low && (
              <p>
                Lowest projection this week: {teamLabel(low.team)} at {low.projected.toFixed(1)}. That team is on the
                chopping block.
              </p>
            )}
            {guide.note && <small>{guide.note}</small>}
          </div>

          {guide.items.length > 0 && (
            <ul className={styles.rootingList}>
              {guide.items.map(item => (
                <li
                  key={item.key}
                  className={`${item.mine ? styles.rootingMine : ""} ${item.impact === "low" ? styles.rootingLow : ""}`}
                >
                  <span className={styles.rootingArrow}>{item.mine ? "★" : item.impact === "high" ? "▲" : "–"}</span>
                  <div>
                    <strong>Root for {item.rootFor}</strong>
                    <small>
                      vs {item.rootAgainst} ({item.forRecord} vs {item.againstRecord}). {item.reason}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!guillotine && (
            <p className={pcss.bracketLink}>
              <Link href={`/in-season-management/playoffs?league=${league.id}`}>
                See the playoff bracket and matchup odds →
              </Link>
            </p>
          )}

          <StandingsTable
            league={league}
            rows={standings}
            weekRank={weekRank}
            onOpenManager={onOpenManager}
            odds={odds}
          />

          <h4 className={styles.subsectionTitle}>This week&rsquo;s {guillotine ? "projections" : "matchups"}</h4>
          {guillotine ? (
            <div className={styles.zoneBoard}>
              {(["chop", "danger", "safe"] as const).map(zone => {
                const rows = [...board].filter(row => row.zone === zone).reverse();
                if (!rows.length) return null;
                return (
                  <div key={zone} className={`${styles.zoneGroup} ${styles[`zone_${zone}`]}`}>
                    <div className={styles.zoneHead}>
                      <b>{zone === "chop" ? "Chop zone" : zone === "danger" ? "Danger zone" : "Safe"}</b>
                      <span>
                        {zone === "chop" ? "Lowest projection" : zone === "danger" ? "Next 3 lowest" : "Everyone above"}
                      </span>
                    </div>
                    {rows.map(row => (
                      <div className={`${styles.zoneRow} ${row.isMine ? styles.mineRow : ""}`} key={row.rosterId}>
                        <span className={styles.zoneRank}>{row.rank}</span>
                        <strong>
                          {row.isMine ? (
                            teamLabel(row.team)
                          ) : (
                            <ManagerLink ownerId={row.team.ownerId} onOpen={onOpenManager}>
                              {teamLabel(row.team)}
                            </ManagerLink>
                          )}
                          {row.isMine && <span className={styles.youTag}>You</span>}
                        </strong>
                        <span className={styles.zonePts}>
                          <b>{row.points > 0 ? pts(row.points) : "—"}</b>
                          <small>proj {row.projected.toFixed(1)}</small>
                        </span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={styles.matchupList}>
              {pairs.map(([a, b]) => {
                const ta = byRoster.get(a),
                  tb = byRoster.get(b);
                const mineGame = ta?.isMine || tb?.isMine;
                return (
                  <div className={`${styles.matchupRow} ${mineGame ? styles.mineRow : ""}`} key={`${a}-${b}`}>
                    <div>
                      <strong>
                        {ta?.isMine ? (
                          teamLabel(ta)
                        ) : (
                          <ManagerLink ownerId={ta?.ownerId} onOpen={onOpenManager}>
                            {teamLabel(ta)}
                          </ManagerLink>
                        )}
                      </strong>
                      <span>{ta ? `${ta.wins}-${ta.losses}` : ""}</span>
                    </div>
                    <b>
                      {pts(scoreOf(a) || 0)}
                      <small>proj {projOf(a).toFixed(1)}</small>
                    </b>
                    <span className={styles.matchupVersus}>vs</span>
                    <b>
                      {pts(scoreOf(b) || 0)}
                      <small>proj {projOf(b).toFixed(1)}</small>
                    </b>
                    <div>
                      <strong>
                        {tb?.isMine ? (
                          teamLabel(tb)
                        ) : (
                          <ManagerLink ownerId={tb?.ownerId} onOpen={onOpenManager}>
                            {teamLabel(tb)}
                          </ManagerLink>
                        )}
                      </strong>
                      <span>{tb ? `${tb.wins}-${tb.losses}` : ""}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </article>
  );
}

export default function LeagueOverviewView({
  leagues,
  odds = {},
  intents,
  onIntent,
  saveError,
  onOpenManager,
}: {
  leagues: LeagueData[];
  odds?: Record<string, SeasonOdds>;
  intents: Intents;
  onIntent: (leagueId: string, intent: Intent | null) => void;
  saveError?: string;
  onOpenManager?: (id: string) => void;
}) {
  const ordered = sortLeagues(leagues).filter(league => league.ok && !league.eliminated);
  const { collapsed, toggle, jump, collapseAll, expandAll } = useCollapsible(
    ordered.map(league => league.id),
    "ism-league-overview-collapsed",
  );
  return (
    <section className={styles.modulePage}>
      <div className={styles.moduleHero}>
        <div>
          <div className={styles.sectionKicker}>League-wide</div>
          <h2>League Overview &amp; Rooting Guide</h2>
          <p>
            Standings with points for, points against and max points, plus who to root for this week. Dynasty guides
            follow your team window from League Intelligence. Playoff, bye and title odds come from simulating the rest
            of the season 100,000 times.
          </p>
        </div>
      </div>
      {saveError && <p className={styles.leagueWarning}>{saveError}</p>}
      <LeagueNav leagues={ordered} onJump={jump} onCollapseAll={collapseAll} onExpandAll={expandAll} />
      {leagues.length === 0 ? (
        <div className={styles.emptyState}>
          <RefreshCw size={20} className={styles.spinning} />
          <strong>Loading league standings…</strong>
          <span>Fetching standings from Sleeper.</span>
        </div>
      ) : (
        ordered.map(league => (
          <LeagueBlock
            key={league.id}
            league={league}
            odds={odds[league.id]}
            intents={intents}
            onIntent={onIntent}
            onOpenManager={onOpenManager}
            folded={Boolean(collapsed[league.id])}
            onToggle={() => toggle(league.id)}
          />
        ))
      )}
    </section>
  );
}
