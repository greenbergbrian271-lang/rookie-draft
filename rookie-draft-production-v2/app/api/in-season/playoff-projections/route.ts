import { loadLeagueEntries, sleeper } from "@/lib/in-season-leagues";
import { getNflSchedule } from "@/lib/espn-nfl-schedule";
import { getWeekProjections, projectPoints } from "@/lib/sleeper-projections";
import type { PlayoffProjectionLeague, PlayoffProjectionPayload, PlayoffSchedule } from "@/lib/in-season-playoffs";

export const maxDuration = 60;

/**
 * GET /api/in-season/playoff-projections?weeks=15,16,17
 * Projected points for every rostered player in every active league, under each league's own scoring, for the requested NFL weeks,
 * plus the NFL schedule (byes and opponents) for those weeks. One nearer week is also fetched so a player Sleeper has not projected
 * yet for a week he is playing can be estimated and clearly labelled as an estimate.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const fresh = url.searchParams.has("fresh");
  const weeks = [
    ...new Set(
      (url.searchParams.get("weeks") || "")
        .split(",")
        .map(Number)
        .filter(w => Number.isInteger(w) && w >= 1 && w <= 18),
    ),
  ].sort((a, b) => a - b);
  if (!weeks.length) return Response.json({ error: "Pass ?weeks=15,16,17" }, { status: 400 });

  const state = await sleeper<any>("/state/nfl", false).catch(() => null);
  const week = Number(state?.week || 0);
  const season = String(state?.league_season || state?.season || new Date().getFullYear());
  const fallbackWeek = week > 0 && week < Math.min(...weeks) ? week + 1 : null;
  const fetchWeeks = [...new Set([...weeks, ...(fallbackWeek ? [fallbackWeek] : [])])];

  const [rows, scheduleRaw] = await Promise.all([
    Promise.all(fetchWeeks.map(async w => [w, await getWeekProjections(season, w, fresh).catch(() => null)] as const)),
    getNflSchedule(season, weeks).catch(() => null),
  ]);
  const projections = new Map(rows);

  let schedule: PlayoffSchedule | null = null;
  if (scheduleRaw) {
    schedule = {};
    for (const [team, byWeek] of Object.entries(scheduleRaw)) {
      schedule[team] = {};
      for (const w of weeks) {
        const game = byWeek[w];
        if (game === undefined) continue;
        schedule[team][w] = game ? { opp: game.opponent, home: game.home } : null;
      }
    }
  }

  const entries = (await loadLeagueEntries()).filter(entry => !entry.eliminated);
  const leagues: Record<string, PlayoffProjectionLeague> = {};
  await Promise.all(
    entries.map(async entry => {
      try {
        const [league, rosters] = await Promise.all([
          sleeper<any>(`/league/${entry.id}`, false),
          sleeper<any[]>(`/league/${entry.id}/rosters`, false),
        ]);
        const scoring = league.scoring_settings as Record<string, number> | undefined;
        const points: PlayoffProjectionLeague["points"] = {};
        for (const roster of rosters) {
          for (const raw of [...(roster.players || []), ...(roster.reserve || [])]) {
            const id = String(raw);
            if (points[id]) continue;
            for (const w of fetchWeeks) {
              const row = projections.get(w)?.get(id);
              if (row) (points[id] ||= {})[w] = projectPoints(row.stats, scoring);
            }
          }
        }
        // Players projected at 0 in every week (inactive, not playing) add nothing but size, so they are left out.
        for (const id of Object.keys(points)) if (Object.values(points[id]).every(v => v <= 0)) delete points[id];
        leagues[entry.id] = { leagueId: entry.id, points };
      } catch (error) {
        leagues[entry.id] = {
          leagueId: entry.id,
          points: {},
          error: error instanceof Error ? error.message : "Projections unavailable",
        };
      }
    }),
  );

  const missing = fetchWeeks.filter(w => !projections.get(w));
  const payload: PlayoffProjectionPayload & { missingWeeks: number[] } = {
    season,
    week,
    weeks,
    fallbackWeek,
    schedule,
    leagues,
    fetchedAt: new Date().toISOString(),
    missingWeeks: missing,
  };
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
}
