// Server side of the season simulation: pulls one Sleeper league's standings, schedule, scores and this week's live
// projections, builds the simulation input and runs it. Used by Draft Day (rookie draft slot odds) and In-Season
// Management (playoff, bye and title odds). Read-only: nothing here writes to Sleeper.
import { classifyLeague, isMineRoster, sleeper } from "@/lib/in-season-leagues";
import { NISKAYUNA_LEAGUE_ID, lockedSeeds, regularSeasonRecords } from "@/lib/in-season";
import { getWeekProjections, projectPoints } from "@/lib/sleeper-projections";
import {
  hashSeed,
  roundWeeksFor,
  scoringModel,
  simulateSeason,
  type PlayoffSpec,
  type SimGame,
  type BracketGame,
  type SimInput,
  type TeamOdds,
} from "@/lib/season-sim";

export const SIM_RUNS = 100_000;

export type SeasonOdds = {
  leagueId: string;
  name: string;
  season: string;
  type: string;
  /** "live" = odds computed; otherwise the reason there are none. */
  state: "live" | "final" | "not-started" | "unsupported" | "error";
  message?: string;
  week: number | null;
  regularSeasonEnd: number | null;
  regularSeasonOver: boolean;
  runs: number;
  playoffTeams: number;
  byeLabel: string;
  basis: string;
  warnings: string[];
  /** Playoff bracket games with matchup odds, first round first. */
  games: BracketGame[];
  /** Real playoff scores so far: week -> roster id -> points. The week in progress holds live points. */
  playoffScores: Record<number, Record<string, number>>;
  /** Last week Sleeper has finished scoring. */
  lastScored: number;
  /** This week's projected team totals, when the week in progress is a playoff week. */
  projected: { week: number; points: Record<string, number> } | null;
  reseed: boolean;
  custom: boolean;
  teams: (TeamOdds & { record: string; pf: number; isMine?: boolean })[];
  asOf: string;
};

const todayET = (now: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find(part => part.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};

const memo = new Map<string, { at: number; value: SeasonOdds }>();

/** `entry` is the league's config (Integrations / core leagues); its teamIdentity marks which roster is yours. */
export async function loadSeasonOdds(
  leagueId: string,
  opts: { entry?: any; now?: Date; fresh?: boolean } = {},
): Promise<SeasonOdds> {
  const hit = memo.get(leagueId);
  if (hit && !opts.fresh && Date.now() - hit.at < 60 * 1000) return hit.value;
  const value = await compute(leagueId, opts.entry || { id: leagueId }, opts.now || new Date(), Boolean(opts.fresh));
  if (value.state !== "error") memo.set(leagueId, { at: Date.now(), value });
  return value;
}

async function compute(leagueId: string, entry: any, now: Date, fresh: boolean): Promise<SeasonOdds> {
  const base = {
    leagueId,
    name: "",
    season: "",
    type: "",
    week: null,
    regularSeasonEnd: null,
    regularSeasonOver: false,
    runs: 0,
    playoffTeams: 0,
    byeLabel: "Bye",
    basis: "",
    warnings: [] as string[],
    games: [],
    playoffScores: {},
    lastScored: 0,
    projected: null,
    reseed: false,
    custom: false,
    teams: [],
    asOf: now.toISOString(),
  };
  try {
    const [league, rosters, users, state] = await Promise.all([
      sleeper<any>(`/league/${leagueId}`, false),
      sleeper<any[]>(`/league/${leagueId}/rosters`, false),
      sleeper<any[]>(`/league/${leagueId}/users`, false),
      sleeper<any>("/state/nfl", false).catch(() => null),
    ]);
    const type = classifyLeague({ id: leagueId, type: entry.type, name: entry.name }, league);
    const mineIds = new Set(
      rosters.filter((r: any) => isMineRoster(entry, r, users)).map((r: any) => String(r.roster_id)),
    );
    const season = String(league.season || "");
    const out: SeasonOdds = { ...base, name: league.name || "League", season, type, state: "live" };
    if (type === "Guillotine")
      return {
        ...out,
        state: "unsupported",
        message: "Guillotine leagues have no head-to-head standings to simulate.",
      };
    if (league.status === "pre_draft" || league.status === "drafting")
      return { ...out, state: "not-started", message: "The season hasn't started yet." };

    const settings = league.settings || {};
    const playoffStart = Number(settings.playoff_week_start || 15);
    const regEnd = playoffStart - 1;
    const lastScored = Number(settings.last_scored_leg || 0);
    const sameSeason = String(state?.league_season || state?.season || season) === season;
    const nflWeek = sameSeason ? Number(state?.week || 0) : 99;
    const playoffTeamsSetting = Number(settings.playoff_teams || 0);
    const niskayuna = leagueId === NISKAYUNA_LEAGUE_ID;
    const playoffTeams = niskayuna ? 8 : Math.min(playoffTeamsSetting || 6, rosters.length);
    const roundWeeks = roundWeeksFor(playoffTeams, Number(settings.playoff_round_type || 0));
    const playoffWeeksTotal = niskayuna ? 3 : roundWeeks.reduce((a, b) => a + b, 0);
    const lastPlayoffWeek = regEnd + playoffWeeksTotal;
    out.week = nflWeek > 0 && nflWeek < 99 ? nflWeek : null;
    out.regularSeasonEnd = regEnd;
    out.playoffTeams = playoffTeams;
    out.byeLabel = niskayuna ? "Top 4" : "Bye";
    out.lastScored = lastScored;
    out.custom = niskayuna;
    out.reseed = !niskayuna && Number(settings.playoff_seed_type || 0) === 1;
    const finished = lastScored >= lastPlayoffWeek;
    if (league.status === "complete" && !finished)
      return { ...out, state: "final", regularSeasonOver: true, message: "The season is over." };

    // Every week from 1 to the end of the playoffs: real scores for weeks already scored, schedule for the rest.
    const weeks = Array.from({ length: lastPlayoffWeek }, (_, i) => i + 1);
    const matchupsByWeek = new Map<number, any[]>(
      await Promise.all(
        weeks.map(
          async week =>
            [
              week,
              await sleeper<any[]>(
                `/league/${leagueId}/matchups/${week}`,
                week < lastScored || week > lastScored + 1,
              ).catch(() => []),
            ] as [number, any[]],
        ),
      ),
    );

    const nameOf = new Map<string, string>(
      users.map((u: any) => [String(u.user_id), u.display_name || u.username || "Team"]),
    );
    const regWeekly: Record<string, number[]> = {};
    const actual: Record<number, Record<string, number>> = {};
    for (const [week, matchups] of matchupsByWeek) {
      if (week > lastScored) continue;
      for (const m of matchups) {
        const id = String(m.roster_id),
          p = Number(m.points || 0);
        (actual[week] ||= {})[id] = p;
        if (week <= regEnd) (regWeekly[id] ||= []).push(p);
      }
    }
    for (const [week, matchups] of matchupsByWeek) {
      if (week <= regEnd || week > lastScored + 1) continue;
      const row = Object.fromEntries(
        matchups
          .filter(m => week <= lastScored || Number(m.points || 0) > 0)
          .map(m => [String(m.roster_id), Number(m.points || 0)]),
      );
      if (Object.keys(row).length) out.playoffScores[week] = row;
    }
    const model = scoringModel(regWeekly);
    const leagueMean = model?.leagueMean ?? 110,
      leagueSd = model?.leagueSd ?? 25;

    const teams = rosters.map((r: any) => {
      const st = r.settings || {},
        id = String(r.roster_id);
      return {
        rosterId: id,
        name: nameOf.get(String(r.owner_id)) || `Roster ${id}`,
        wins: Number(st.wins || 0),
        losses: Number(st.losses || 0),
        ties: Number(st.ties || 0),
        pf: Number(st.fpts || 0) + Number(st.fpts_decimal || 0) / 100,
        mean: model?.mean[id] ?? leagueMean,
        sd: model?.sd[id] ?? leagueSd,
      };
    });

    // Sleeper keeps counting Niskayuna wins during the playoffs, so lock records at the end of the regular season.
    if (niskayuna && lastScored > regEnd) {
      const records = regularSeasonRecords(
        [...matchupsByWeek].map(([week, matchups]) => ({ week, matchups })),
        regEnd,
        rosters.length,
      );
      if (!records)
        throw new Error("Some regular-season weeks didn't load from Sleeper, so playoff seeds can't be confirmed.");
      for (const team of teams) {
        const rec = records.get(team.rosterId);
        if (rec) Object.assign(team, { wins: rec.wins, losses: rec.losses, ties: rec.ties, pf: rec.pf });
      }
    }

    const remainingWeeks = weeks.filter(w => w > lastScored && w <= regEnd);
    const games: SimGame[] = [];
    for (const week of remainingWeeks) {
      const byMatch = new Map<string, string[]>();
      for (const m of matchupsByWeek.get(week) || []) {
        if (m.matchup_id == null) continue;
        const key = String(m.matchup_id);
        (byMatch.get(key) || byMatch.set(key, []).get(key)!).push(String(m.roster_id));
      }
      for (const ids of byMatch.values()) if (ids.length === 2) games.push({ week, a: ids[0], b: ids[1] });
    }

    // Live projection for the week in progress: actual points for games already played, projection for the rest.
    let current: SimInput["current"] = null;
    const curWeek = lastScored + 1;
    if (curWeek <= lastPlayoffWeek && nflWeek >= curWeek) {
      try {
        const rows = await getWeekProjections(season, curWeek, fresh);
        const today = todayET(now);
        const mean: Record<string, number> = {},
          sd: Record<string, number> = {};
        for (const m of matchupsByWeek.get(curWeek) || []) {
          const id = String(m.roster_id),
            starters: string[] = (m.starters || []).map(String);
          let total = 0,
            remaining = 0;
          starters.forEach((pid, i) => {
            if (!pid || pid === "0") return;
            const got = Number((m.starters_points || [])[i] || 0),
              row = rows.get(pid);
            const proj = row ? projectPoints(row.stats, league.scoring_settings) : 0;
            if (!row) {
              total += got;
              return;
            }
            if (row.date && row.date < today) total += got;
            else if (row.date && row.date === today) {
              total += Math.max(got, proj);
              remaining += Math.max(0, proj - got);
            } else {
              total += proj;
              remaining += proj;
            }
          });
          const team = teams.find((t: any) => t.rosterId === id);
          if (!team || total <= 0) continue;
          mean[id] = total;
          // Spread shrinks with the share of the week still to play.
          sd[id] = team.sd * Math.sqrt(Math.min(1, remaining / Math.max(total, 1)));
        }
        if (Object.keys(mean).length) current = { week: curWeek, mean, sd };
        else out.warnings.push(`No live projections for week ${curWeek}, so it uses each team's season form.`);
      } catch {
        out.warnings.push(`Sleeper projections were unavailable, so week ${curWeek} uses each team's season form.`);
      }
    }

    const medianGame = Number(settings.league_average_match || 0) === 1;
    if (Number(settings.divisions || 0) > 1)
      out.warnings.push(
        "This league has divisions. Guaranteed seeds for division winners aren't modeled; seeding is by record, then points for.",
      );
    const playoffs: PlayoffSpec | null =
      playoffTeams >= 2
        ? niskayuna
          ? { kind: "niskayuna", startWeek: playoffStart }
          : { kind: "standard", teams: playoffTeams, startWeek: playoffStart, roundWeeks, reseed: out.reseed }
        : null;
    const draftOrder = type === "Dynasty";
    const seeds = lockedSeeds(
      leagueId,
      lastScored,
      teams.map((t: any) => t.rosterId),
    );
    const input: SimInput = {
      teams,
      games,
      remainingWeeks,
      actual,
      current,
      medianGame,
      playoffs,
      seeds,
      draftOrder,
      runs: SIM_RUNS,
      seed: hashSeed(
        JSON.stringify([
          leagueId,
          lastScored,
          teams.map((t: any) => [t.wins, t.losses, Math.round(t.pf)]),
          current ? Object.entries(current.mean).map(([k, v]) => [k, Math.round(v * 10)]) : null,
        ]),
      ),
    };
    if (curWeek > regEnd && current)
      out.projected = {
        week: curWeek,
        points: Object.fromEntries(Object.entries(current.mean).map(([id, v]) => [id, Math.round(v * 100) / 100])),
      };
    const result = simulateSeason(input);
    // Sleeper publishes its own first-round pairings for standard leagues. Say so if ours ever differ (a commissioner can edit seeds).
    if (!niskayuna && lastScored >= regEnd && playoffs) {
      const official = await sleeper<any[]>(`/league/${leagueId}/winners_bracket`, false).catch(() => null);
      const key = (a: unknown, b: unknown) => [String(a), String(b)].sort().join("-");
      const theirs = (official || [])
        .filter(g => g.r === 1 && g.t1 != null && g.t2 != null)
        .map(g => key(g.t1, g.t2))
        .sort()
        .join(",");
      const ours = result.games
        .filter(g => g.round === 0 && g.kind === "game")
        .map(g => key(g.pairs[0].a, g.pairs[0].b))
        .sort()
        .join(",");
      if (theirs && theirs !== ours)
        out.warnings.push(
          "Sleeper's first-round matchups differ from the seeds used here, so check the bracket in Sleeper.",
        );
    }
    const recordOf = new Map(teams.map((t: any) => [t.rosterId, `${t.wins}-${t.losses}${t.ties ? "-" + t.ties : ""}`]));
    const pfOf = new Map(teams.map((t: any) => [t.rosterId, t.pf]));
    const regularSeasonOver = lastScored >= regEnd;
    const pieces = [
      regularSeasonOver
        ? "Regular season is final; seeds are locked. Plays out the rest of"
        : `Plays out the rest of the regular season (weeks ${remainingWeeks[0]}–${regEnd})`,
      (regularSeasonOver ? "the playoffs " : "and the playoffs ") + SIM_RUNS.toLocaleString("en-US") + " times.",
      current ? `Week ${curWeek} uses Sleeper's live projections (actual points for games already played).` : "",
      "Other weeks use each team's scoring this season, blended with the league average.",
      seeds
        ? "Seeds are from the commissioner's bracket."
        : "Seeding: win %, then points for." + (medianGame ? " Includes the weekly median game." : ""),
      out.reseed
        ? "Sleeper re-seeds this league after each round, so the best seed left plays the worst seed left."
        : "",
      niskayuna
        ? "Includes the win-difference boost in Weeks 15–16 and the +5 final bonus for a top-4 seed that wins both weeks."
        : "",
      draftOrder ? "Rookie draft slots follow reverse final regular-season standings, before traded picks." : "",
    ];
    return {
      ...out,
      state: finished ? "final" : "live",
      message: finished ? "The season is over." : undefined,
      games: result.games,
      regularSeasonOver,
      runs: result.runs,
      basis: pieces.filter(Boolean).join(" "),
      teams: result.teams.map(t => ({
        ...t,
        record: recordOf.get(t.rosterId) || "",
        pf: pfOf.get(t.rosterId) || 0,
        isMine: mineIds.has(t.rosterId),
      })),
    };
  } catch (error) {
    return { ...base, state: "error", message: error instanceof Error ? error.message : "Sleeper data unavailable" };
  }
}
