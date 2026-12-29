// Playoffs page, "Your lineups": pure helpers (no fetching, no React) so the logic can be unit tested.
// Advice only. Nothing here edits a lineup in Sleeper.
import {
  buildStandings,
  findMine,
  isGuillotine,
  playerFlag,
  playoffFormat,
  slotLabel,
  teamLabel,
  SLOT_ELIGIBILITY,
  type LeagueData,
  type PlayerDetail,
  type StandingRow,
  type TeamData,
} from "./in-season";
import { roundName, roundWeeksFor, type BracketGame } from "./season-sim";

/* ---------- data the API route supplies ---------- */

export type PlayoffGame = { opp: string; home: boolean } | null;
export type PlayoffSchedule = Record<string, Record<number, PlayoffGame>>;
export type PlayoffProjectionLeague = {
  leagueId: string;
  /** playerId -> NFL week -> projected points under THIS league's scoring. Missing = Sleeper has no projection. */
  points: Record<string, Record<number, number>>;
  error?: string;
};
export type PlayoffProjectionPayload = {
  season: string;
  week: number;
  weeks: number[];
  /** A nearer week used only to estimate a player Sleeper has not projected yet for a week he is playing. */
  fallbackWeek: number | null;
  schedule: PlayoffSchedule | null;
  leagues: Record<string, PlayoffProjectionLeague>;
  fetchedAt: string;
};

/* ---------- playoff weeks and who qualifies ---------- */

const MAX_WEEK = 18;

/** The fantasy weeks a league plays its playoffs, or null when neither Sleeper nor the app defines them. */
export function playoffWeeks(league: LeagueData): number[] | null {
  const format = playoffFormat(league);
  if (format.weeks) return [format.weeks.round1, format.weeks.round2, format.weeks.final];
  const start = Number(league.playoffWeekStart || league.settings?.playoff_week_start || 0);
  const teams = format.teams;
  if (!start || teams < 2) return null;
  const rounds = Math.ceil(Math.log2(teams));
  const type = Number(league.settings?.playoff_round_type ?? 0);
  // Sleeper: 0 = one-week rounds, 1 = two-week championship, 2 = every round is two weeks.
  const length = type === 2 ? rounds * 2 : type === 1 ? rounds + 1 : rounds;
  const end = Math.min(MAX_WEEK, start + length - 1);
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

export type Qualification = {
  row: StandingRow;
  seed: number;
  cutoff: number;
  /** Wins ahead of the first team out (negative if outside). */
  margin: number | null;
  status: "in" | "bubble" | "out";
  /** Seeds that skip the first playoff round in a standard bracket. */
  hasBye: boolean;
};

/**
 * Where my team would be seeded if the season ended today. "bubble" = inside the field but within one win of the first team out,
 * or outside it by one win or less. Standings-based, not a rest-of-season simulation.
 */
export function qualification(league: LeagueData): Qualification | null {
  if (!league.ok || league.eliminated || isGuillotine(league) || league.status === "complete") return null;
  const mine = findMine(league);
  if (!mine || mine.eliminated) return null;
  const format = playoffFormat(league);
  const standings = buildStandings(league, mine.rosterId);
  const row = standings.find(item => item.team.rosterId === mine.rosterId);
  if (!row || !format.teams) return null;
  const firstOut = standings[format.teams];
  const lastIn = standings[format.teams - 1];
  const gameWins = (r: StandingRow) => r.wins + r.ties / 2;
  const margin = firstOut ? gameWins(row) - gameWins(firstOut) : lastIn ? gameWins(row) - gameWins(lastIn) : null;
  const inField = row.rank <= format.teams;
  const status: Qualification["status"] = inField
    ? margin != null && margin <= 1
      ? "bubble"
      : "in"
    : margin != null && margin >= -1
      ? "bubble"
      : "out";
  return {
    row,
    seed: row.rank,
    cutoff: format.teams,
    margin,
    status,
    hasBye: format.kind === "standard" && inField && row.rank <= format.topTier,
  };
}

/* ---------- weekly values ---------- */

export type ValueBasis = "projection" | "estimate" | "bye" | "none";
export type WeekValue = { pts: number; basis: ValueBasis; opp: string | null; home: boolean | null };

/** What a player is expected to score in an NFL week, with how much we trust it. Never invents a number. */
export function weekValue(
  payload: PlayoffProjectionPayload | null | undefined,
  leagueId: string,
  player: PlayerDetail,
  week: number,
): WeekValue {
  const schedule = payload?.schedule;
  const game = schedule ? schedule[player.team]?.[week] : undefined;
  if (game === null) return { pts: 0, basis: "bye", opp: null, home: null };
  const points = payload?.leagues?.[leagueId]?.points?.[player.id];
  const direct = points?.[week];
  const opp = game?.opp ?? null,
    home = game ? game.home : null;
  if (typeof direct === "number") return { pts: direct, basis: "projection", opp, home };
  // Estimate only when the schedule confirms he plays that week and a nearer week has a projection.
  const near = payload?.fallbackWeek != null ? points?.[payload.fallbackWeek] : undefined;
  if (game && typeof near === "number") return { pts: near, basis: "estimate", opp, home };
  return { pts: 0, basis: "none", opp, home };
}

/* ---------- optimal lineup ---------- */

const eligibleFor = (slot: string, position: string) => (SLOT_ELIGIBILITY[slot] || [slot]).includes(position);

/** Can every player in `ids` be matched to its own distinct slot? (Kuhn's augmenting paths.) */
function matchable(slots: string[], ids: string[], byId: Map<string, PlayerDetail>): Map<number, string> | null {
  const owner = new Map<number, string>();
  const place = (id: string, seen: Set<number>): boolean => {
    const player = byId.get(id)!;
    for (let s = 0; s < slots.length; s++) {
      if (seen.has(s) || !eligibleFor(slots[s], player.position)) continue;
      seen.add(s);
      const holder = owner.get(s);
      if (holder === undefined || place(holder, seen)) {
        owner.set(s, id);
        return true;
      }
    }
    return false;
  };
  for (const id of ids) if (!place(id, new Set())) return null;
  return owner;
}

export type LineupRow = { slot: string; label: string; player: PlayerDetail | null; value: WeekValue | null };

/**
 * Highest-total lineup the slots allow. Greedy by value is optimal here because lineup slots form a matroid
 * (a player set is valid when it can be matched to slots). Players with no usable value (bye, nothing projected) only fill a slot as a last resort.
 */
export function optimalLineup(
  slots: string[],
  players: PlayerDetail[],
  valueOf: (player: PlayerDetail) => WeekValue,
): { rows: LineupRow[]; total: number } {
  const byId = new Map(players.map(p => [p.id, p]));
  const usable = players.filter(p => valueOf(p).basis !== "bye");
  const ranked = [...usable].sort((a, b) => valueOf(b).pts - valueOf(a).pts || a.name.localeCompare(b.name));
  const chosen: string[] = [];
  for (const player of ranked) {
    if (chosen.length >= slots.length) break;
    if (matchable(slots, [...chosen, player.id], byId)) chosen.push(player.id);
  }
  // Fill display slots most-specific first (QB, RB, ... before FLEX) with the best chosen player who still leaves the rest placeable.
  const specificity = (slot: string) => (SLOT_ELIGIBILITY[slot] || [slot]).length;
  const order = slots
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => specificity(a.slot) - specificity(b.slot) || a.index - b.index);
  const remaining = [...chosen].sort(
    (a, b) =>
      valueOf(byId.get(b)!).pts - valueOf(byId.get(a)!).pts || byId.get(a)!.name.localeCompare(byId.get(b)!.name),
  );
  const rows: LineupRow[] = slots.map(slot => ({ slot, label: slotLabel(slot), player: null, value: null }));
  const openSlots = order.map(o => o.index);
  for (const { index } of order) {
    const slot = slots[index];
    const rest = openSlots.filter(s => s !== index).map(s => slots[s]);
    const pick = remaining.find(
      id =>
        eligibleFor(slot, byId.get(id)!.position) &&
        matchable(
          rest,
          remaining.filter(x => x !== id),
          byId,
        ),
    );
    openSlots.splice(openSlots.indexOf(index), 1);
    if (!pick) continue;
    remaining.splice(remaining.indexOf(pick), 1);
    const player = byId.get(pick)!;
    rows[index] = { slot, label: slotLabel(slot), player, value: valueOf(player) };
  }
  return { rows, total: Math.round(rows.reduce((sum, row) => sum + (row.value?.pts ?? 0), 0) * 100) / 100 };
}

/** Only long-term trouble counts for playoff planning: Out/IR/PUP/suspended/no team. Questionable and Doubtful should be back by then. */
export function longTermFlag(player: PlayerDetail): { label: string } | null {
  const flag = playerFlag(player);
  return flag && flag.severity === "critical" ? { label: flag.label } : null;
}

/** Roster players who can start: not on IR/reserve or taxi. */
export function startablePlayers(team: TeamData): PlayerDetail[] {
  const reserve = new Set(team.reserve || []),
    taxi = new Set(team.taxi || []);
  return (team.playerDetails || []).filter(p => !reserve.has(p.id) && !taxi.has(p.id));
}

export const activeSlots = (league: LeagueData) => (league.rosterPositions || []).filter(slot => slot !== "BN");

/* ---------- the plan for one team ---------- */

export type PlayoffWeekPlan = {
  week: number;
  /** "Round 1" etc. when the league defines the rounds. */
  round: string;
  lineup: LineupRow[];
  total: number;
  bench: { player: PlayerDetail; value: WeekValue }[];
  /** Players on a bye this week who would otherwise be in the best lineup. */
  byeStarters: PlayerDetail[];
  /** Points lost to byes: best lineup if nobody were on a bye minus the real best lineup. */
  byeCost: number;
  estimated: PlayerDetail[];
  unprojected: PlayerDetail[];
  flagged: { player: PlayerDetail; label: string }[];
  fieldRank: number | null;
  fieldSize: number;
  fieldMedian: number | null;
  /** Every compared team's best lineup this week: total and points by position group. */
  rivals: { rosterId: string; total: number; groups: Record<string, number> }[];
  /** Another playoff team's best total (the strongest rival this week). */
  fieldBest: number | null;
};

export type GroupTeam = {
  rosterId: string;
  label: string;
  seed: number;
  bubble: boolean;
  isMine: boolean;
  rank: number;
  avg: number;
  weeks: number[];
  players: { name: string; avg: number }[];
};
export type GroupGap = {
  group: string;
  teams: GroupTeam[];
  weeks: { week: number; mine: number; median: number; rank: number; of: number }[];
  avgRank: number;
  avgGap: number;
};
export type Weakness = { id: string; severity: "high" | "watch"; title: string; detail: string; weeks: number[] };

export type PlayoffTeamPlan = {
  leagueId: string;
  weeks: PlayoffWeekPlan[];
  groups: GroupGap[];
  weaknesses: Weakness[];
  qualification: Qualification;
  /** The regular season is fully scored, so teams outside the cutoff are out, not on the bubble. */
  seedsLocked: boolean;
  tradeDeadlineWeek: number | null;
  dataNotes: string[];
};

const GROUPS = ["QB", "RB", "WR", "TE", "K", "DEF"] as const;
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Round names for the weeks, using the league's bracket when we know it. */
function roundLabels(league: LeagueData, weeks: number[]): string[] {
  const format = playoffFormat(league);
  if (format.weeks) return ["Round 1", "Round 2", "Final"];
  // Same names as the bracket. Rounds can last two weeks, so work out which round each week belongs to.
  const rounds = roundWeeksFor(format.teams, Number(league.settings?.playoff_round_type ?? 0));
  const names = rounds.flatMap((length, round) => Array.from({ length }, () => roundName(round, rounds.length)));
  return weeks.map((_, i) => names[i] || `Round ${i + 1}`);
}

/** A group's points in a lineup: the players in a position's own slot plus any who fill a flex slot count toward their position. */
function groupPoints(rows: LineupRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows)
    if (row.player) out[row.player.position] = (out[row.player.position] || 0) + (row.value?.pts ?? 0);
  return out;
}

export function buildPlayoffPlan(league: LeagueData, payload: PlayoffProjectionPayload | null): PlayoffTeamPlan | null {
  const qual = qualification(league);
  const weeks = playoffWeeks(league);
  const mine = findMine(league);
  if (!qual || !weeks || !mine) return null;
  const slots = activeSlots(league);
  const standings = buildStandings(league, mine.rosterId);
  // Playoff teams plus bubble teams (outside the cutoff but within a win of the last team in), so the comparison covers who you could face or displace.
  const wins = (r: StandingRow) => r.wins + r.ties / 2;
  const lastIn = standings[qual.cutoff - 1];
  const seedsLocked = (league.lastScoredLeg || 0) >= weeks[0] - 1;
  const fieldRows = standings.filter(
    row =>
      row.rank <= qual.cutoff ||
      row.team.rosterId === mine.rosterId ||
      (!seedsLocked && lastIn && wins(row) >= wins(lastIn) - 1),
  );
  const field = fieldRows.map(row => row.team);
  const fieldInfo = new Map(fieldRows.map(row => [row.team.rosterId, row]));
  const teamAcc: Record<
    string,
    Map<string, { weekPts: number[]; players: Map<string, { name: string; total: number; n: number }> }>
  > = {};
  const labels = roundLabels(league, weeks);
  const dataNotes: string[] = [];
  if (!payload) dataNotes.push("Projections have not loaded yet.");
  else {
    if (!payload.schedule) dataNotes.push("The NFL schedule was unavailable, so bye weeks are not accounted for.");
    const err = payload.leagues?.[league.id]?.error;
    if (err) dataNotes.push(`Projections for this league failed: ${err}`);
  }

  const planWeeks: PlayoffWeekPlan[] = [];
  const groupAcc: Record<string, GroupGap["weeks"]> = {};
  for (let i = 0; i < weeks.length; i++) {
    const week = weeks[i];
    const valueFor = (player: PlayerDetail) => weekValue(payload, league.id, player, week);
    const startable = startablePlayers(mine);
    const best = optimalLineup(slots, startable, valueFor);
    // The same week with byes ignored: a bye player counts at his nearer-week projection, so the gap shows what the bye costs.
    const noByeValue = (player: PlayerDetail): WeekValue => {
      const v = valueFor(player);
      if (v.basis !== "bye") return v;
      const near =
        payload?.fallbackWeek != null
          ? payload.leagues?.[league.id]?.points?.[player.id]?.[payload.fallbackWeek]
          : undefined;
      return { pts: typeof near === "number" ? near : 0, basis: "estimate", opp: null, home: null };
    };
    const ignoringByes = optimalLineup(slots, startable, noByeValue);
    const used = new Set(best.rows.map(r => r.player?.id).filter(Boolean) as string[]);
    const byeStarters = ignoringByes.rows
      .map(r => r.player)
      .filter((p): p is PlayerDetail => Boolean(p) && valueFor(p!).basis === "bye");
    const starters = best.rows.map(r => r.player).filter(Boolean) as PlayerDetail[];

    // Every playoff team's best total this week, using the same projections.
    const rivals = field.map(team => {
      const result = optimalLineup(slots, startablePlayers(team), p => weekValue(payload, league.id, p, week));
      for (const row of result.rows) {
        if (!row.player) continue;
        const group = (teamAcc[row.player.position] ||= new Map());
        const entry = group.get(team.rosterId) || { weekPts: [], players: new Map() };
        group.set(team.rosterId, entry);
        const player = entry.players.get(row.player.id) || { name: row.player.name, total: 0, n: 0 };
        player.total += row.value?.pts ?? 0;
        player.n += 1;
        entry.players.set(row.player.id, player);
      }
      const groupTotals = groupPoints(result.rows);
      for (const group of GROUPS) {
        if (!slots.some(slot => eligibleFor(slot, group))) continue;
        const map = (teamAcc[group] ||= new Map());
        const entry = map.get(team.rosterId) || { weekPts: [], players: new Map() };
        map.set(team.rosterId, entry);
        entry.weekPts[i] = groupTotals[group] || 0;
      }
      return { rosterId: team.rosterId, total: result.total, groups: groupTotals };
    });
    const totals = rivals.map(r => r.total);
    const mineTotal = best.total;
    const others = rivals.filter(r => r.rosterId !== mine.rosterId);
    const rank = rivals.length
      ? 1 + rivals.filter(r => r.rosterId !== mine.rosterId && r.total > mineTotal).length
      : null;
    const myGroups = groupPoints(best.rows);
    for (const group of GROUPS) {
      if (!slots.some(slot => eligibleFor(slot, group))) continue;
      const mineGroup = myGroups[group] || 0;
      const rivalGroup = others.map(r => r.groups[group] || 0);
      (groupAcc[group] ||= []).push({
        week,
        mine: mineGroup,
        median: median(rivalGroup) ?? 0,
        rank: 1 + rivalGroup.filter(v => v > mineGroup).length,
        of: rivalGroup.length + 1,
      });
    }

    planWeeks.push({
      week,
      round: labels[i] || `Week ${week}`,
      lineup: best.rows,
      total: mineTotal,
      bench: startable
        .filter(p => !used.has(p.id))
        .map(player => ({ player, value: valueFor(player) }))
        .sort((a, b) => b.value.pts - a.value.pts)
        .slice(0, 6),
      byeStarters,
      byeCost: round1(Math.max(0, ignoringByes.total - best.total)),
      estimated: starters.filter(p => valueFor(p).basis === "estimate"),
      unprojected: starters.filter(p => valueFor(p).basis === "none"),
      flagged: starters
        .map(player => ({ player, flag: longTermFlag(player) }))
        .filter(x => x.flag)
        .map(x => ({ player: x.player, label: x.flag!.label })),
      rivals,
      fieldRank: rank,
      fieldSize: rivals.length,
      fieldMedian: median(totals),
      fieldBest: others.length ? Math.max(...others.map(r => r.total)) : null,
    });
  }

  const groups: GroupGap[] = Object.entries(groupAcc).map(([group, list]) => ({
    group,
    weeks: list,
    teams: [...(teamAcc[group] || new Map()).entries()]
      .map(([rosterId, entry]) => {
        const info = fieldInfo.get(rosterId)!;
        const weekPts = weeks.map((_, w) => entry.weekPts[w] ?? 0);
        return {
          rosterId,
          label: teamLabel(info.team),
          seed: info.rank,
          bubble: info.rank > qual.cutoff,
          isMine: rosterId === mine.rosterId,
          rank: 0,
          avg: round1(weekPts.reduce((a, b) => a + b, 0) / weekPts.length),
          weeks: weekPts.map(round1),
          players: [...entry.players.values()]
            .map(p => ({ name: p.name, avg: round1(p.total / p.n) }))
            .sort((a, b) => b.avg - a.avg),
        };
      })
      .sort((a, b) => b.avg - a.avg || a.seed - b.seed)
      .map((team, index) => ({ ...team, rank: index + 1 })),
    avgRank: round1(list.reduce((s, w) => s + w.rank, 0) / list.length),
    avgGap: round1(list.reduce((s, w) => s + (w.mine - w.median), 0) / list.length),
  }));

  return {
    leagueId: league.id,
    weeks: planWeeks,
    groups,
    qualification: qual,
    seedsLocked,
    dataNotes,
    tradeDeadlineWeek:
      Number(league.settings?.trade_deadline || 0) > 0 && Number(league.settings?.trade_deadline) < 99
        ? Number(league.settings?.trade_deadline)
        : null,
    weaknesses: findWeaknesses(
      planWeeks,
      groups,
      startablePlayers(mine),
      slots,
      (mine.playerDetails || []).filter(p => (mine.reserve || []).includes(p.id)),
    ),
  };
}

export type WeekOpponent =
  | { kind: "bye" }
  /** p = chance this is the opponent, given my team is still playing that week. winP = my chance to beat them, from the simulated bracket. */
  | { kind: "opponent"; rosterId: string; p: number; winP: number }
  /** A final with more than two teams: the most likely other finalists. */
  | { kind: "pool"; rosterIds: string[]; /** My chance to win the whole game if I reach it. */ winP: number };

/** Who my team is most likely to face in an NFL week, from the simulated bracket. Null when there is no game to look at. */
export function projectedOpponent(games: BracketGame[], myId: string, week: number): WeekOpponent | null {
  const here = games.filter(g => g.weeks.includes(week) && g.teams.some(t => t.rosterId === myId && t.reach > 0));
  const met = new Map<string, number>(),
    won = new Map<string, number>();
  for (const pair of here.flatMap(g => g.pairs)) {
    if (pair.a !== myId && pair.b !== myId) continue;
    const opp = pair.a === myId ? pair.b : pair.a;
    met.set(opp, (met.get(opp) || 0) + pair.p);
    won.set(opp, (won.get(opp) || 0) + pair.p * (pair.a === myId ? pair.aWin : 1 - pair.aWin));
  }
  const bye = here
    .filter(g => g.kind === "bye")
    .flatMap(g => g.teams)
    .filter(t => t.rosterId === myId)
    .reduce((sum, t) => sum + t.reach, 0);
  const played = [...met.values()].reduce((a, b) => a + b, 0);
  if (bye > played) return { kind: "bye" };
  if (met.size) {
    const [rosterId, p] = [...met.entries()].sort((a, b) => b[1] - a[1])[0];
    return { kind: "opponent", rosterId, p: p / played, winP: (won.get(rosterId) || 0) / p };
  }
  const pool = here.find(g => g.kind === "pool");
  if (!pool) return null;
  const me = pool.teams.find(t => t.rosterId === myId)!;
  return {
    kind: "pool",
    winP: me.win / me.reach,
    rosterIds: pool.teams
      .filter(t => t.rosterId !== myId)
      .sort((a, b) => b.reach - a.reach)
      .slice(0, 3)
      .map(t => t.rosterId),
  };
}

export type OpponentComparison =
  | { kind: "bye" }
  | {
      kind: "opponent" | "pool";
      rosterId: string;
      p: number;
      winP: number;
      total: number;
      boost: number;
      diff: number;
    };

/**
 * My best lineup against the projected opponent's best lineup that week. In a multi-team final it is the strongest of the likely finalists.
 * boost = league win boost for me minus theirs, already included in diff.
 */
export function compareWeek(
  week: PlayoffWeekPlan,
  games: BracketGame[],
  myId: string,
  boostFor: (rosterId: string, week: number) => number = () => 0,
): OpponentComparison | null {
  const who = projectedOpponent(games, myId, week.week);
  if (!who || who.kind === "bye") return who;
  const ids = who.kind === "opponent" ? [who.rosterId] : who.rosterIds;
  const rival = week.rivals.filter(r => ids.includes(r.rosterId)).sort((a, b) => b.total - a.total)[0];
  if (!rival) return null;
  const boost = who.kind === "opponent" ? boostFor(rival.rosterId, week.week) : 0;
  return {
    kind: who.kind,
    rosterId: rival.rosterId,
    p: who.kind === "opponent" ? who.p : 1,
    winP: who.winP,
    total: rival.total,
    boost,
    diff: round1(week.total + boost - rival.total),
  };
}

/** A position group's average points per week above (+) or below (-) the projected opponents, over the weeks that have one. */
export function groupVsOpponents(
  group: GroupGap,
  weeks: PlayoffWeekPlan[],
  comparisons: (OpponentComparison | null)[],
): number | null {
  const gaps = weeks.flatMap((w, i) => {
    const c = comparisons[i];
    if (!c || c.kind === "bye") return [];
    const rival = w.rivals.find(r => r.rosterId === c.rosterId),
      mine = group.weeks[i];
    return rival && mine ? [mine.mine - (rival.groups[group.group] || 0)] : [];
  });
  return gaps.length ? round1(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
}

/** Plain-language problems worth fixing before the deadline, most serious first. */
export function findWeaknesses(
  weeks: PlayoffWeekPlan[],
  groups: GroupGap[],
  roster: PlayerDetail[],
  slots: string[],
  injuredReserve: PlayerDetail[] = [],
): Weakness[] {
  const out: Weakness[] = [];
  // 0. Long-term injuries sitting on IR: they are left out of every lineup above.
  const longTerm = injuredReserve.map(player => ({ player, flag: longTermFlag(player) })).filter(x => x.flag);
  if (longTerm.length) {
    out.push({
      id: "ir",
      severity: "watch",
      weeks: weeks.map(w => w.week),
      title: `${longTerm.length} long-term injur${longTerm.length === 1 ? "y" : "ies"} on IR`,
      detail:
        longTerm.map(x => `${x.player.name} (${x.player.position}, ${x.flag!.label})`).join(", ") +
        ". They are left out of the lineups above, so check whether any could be back for the playoffs.",
    });
  }
  // 1. Byes that cost points or leave a slot empty.
  for (const w of weeks) {
    const empty = w.lineup.filter(row => !row.player).length;
    if (w.byeStarters.length || w.byeCost >= 1 || empty) {
      out.push({
        id: `bye:${w.week}`,
        severity: w.byeCost >= 5 || empty ? "high" : "watch",
        weeks: [w.week],
        title: `Week ${w.week}: ${w.byeStarters.length ? `${w.byeStarters.map(p => p.name).join(", ")} ${w.byeStarters.length === 1 ? "is" : "are"} on a bye` : "lineup has holes"}`,
        detail: `${empty ? `${empty} slot${empty === 1 ? "" : "s"} cannot be filled with a player who has a game. ` : ""}The bye costs about ${w.byeCost.toFixed(1)} projected points versus a fully healthy week.`,
      });
    }
  }
  // 2. Position groups that trail the rest of the playoff field.
  for (const g of groups) {
    const of = g.weeks[0]?.of ?? 0;
    if (of < 3) continue;
    const bottomThird = g.avgRank > of * (2 / 3);
    if (bottomThird && g.avgGap <= -1.5) {
      out.push({
        id: `group:${g.group}`,
        severity: g.avgRank > of * 0.85 || g.avgGap <= -6 ? "high" : "watch",
        weeks: g.weeks.map(w => w.week),
        title: `${g.group} trails the other playoff teams`,
        detail: `Your best ${g.group} lineup projects about ${Math.abs(g.avgGap).toFixed(1)} points per week below the median of the teams compared and ranks about ${Math.round(g.avgRank)} of ${of}.`,
      });
    }
  }
  // 3. Thin depth: fewer healthy, projected players than the position needs plus one.
  for (const position of ["QB", "RB", "WR", "TE"]) {
    const needed = slots.filter(
      slot => eligibleFor(slot, position) && (SLOT_ELIGIBILITY[slot] || [slot]).length === 1,
    ).length;
    if (!needed) continue;
    const healthy = roster.filter(p => p.position === position && !longTermFlag(p));
    if (healthy.length <= needed) {
      out.push({
        id: `depth:${position}`,
        severity: "watch",
        weeks: weeks.map(w => w.week),
        title: `No ${position} depth`,
        detail: `You carry ${healthy.length} healthy ${position}${healthy.length === 1 ? "" : "s"} for ${needed} dedicated slot${needed === 1 ? "" : "s"}. One injury or bye leaves the slot to a flex or an empty spot.`,
      });
    }
  }
  // 4. Trust problems in the plan itself.
  for (const w of weeks) {
    if (w.flagged.length)
      out.push({
        id: `injury:${w.week}`,
        severity: "watch",
        weeks: [w.week],
        title: `Week ${w.week}: ${w.flagged.length} planned starter${w.flagged.length === 1 ? " has" : "s have"} a long-term injury or status`,
        detail:
          w.flagged.map(f => `${f.player.name} (${f.label})`).join(", ") + ". Check these before relying on the plan.",
      });
  }
  const noProj = [...new Set(weeks.flatMap(w => w.unprojected.map(p => p.name)))];
  if (noProj.length)
    out.push({
      id: "noproj",
      severity: "watch",
      weeks: weeks.map(w => w.week),
      title: "Some starters have no projection yet",
      detail: `${noProj.join(", ")} ${noProj.length === 1 ? "has" : "have"} no Sleeper projection for a playoff week, so the plan counts them as 0 and may undersell them.`,
    });
  return out.sort((a, b) => Number(b.severity === "high") - Number(a.severity === "high") || a.id.localeCompare(b.id));
}
