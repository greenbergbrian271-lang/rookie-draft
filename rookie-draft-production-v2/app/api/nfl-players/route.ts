// Compact list of NFL players at fantasy positions (QB/RB/WR/TE) for site-wide player search.
// Source: Sleeper's full NFL player database (already cached by lib/nfl-card for 6 hours).
// Included: everyone on an NFL team, plus free agents who recorded stats in the current (or, in the
// offseason, the most recent) NFL season. Long-retired players (Sleeper still lists many as free agents)
// have no recent stats, so they stay out.
import { loadPlayerDb, loadSeasonStats, loadState, FANTASY_POSITIONS } from "@/lib/nfl-card";
import { espnRosterHeadshotIndex, headshotNameKey, nflHeadshots } from "@/lib/nfl-headshots";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POS = new Set<string>(FANTASY_POSITIONS);

type NflSearchPlayer = {
  id: string;
  name: string;
  position: string;
  team: string | null;
  college: string | null;
  headshot: string;
  headshotFallback: string;
};

async function recentStatIds(db: Record<string, any>): Promise<Set<string>> {
  try {
    const state: any = await loadState();
    const seasonType = String(state.season_type || "regular");
    const stateSeason = Number(state.season) || new Date().getFullYear();
    const week = Math.max(1, Number(state.week) || 1);
    // regular season: this season through the current week; pre/offseason: last full season
    const season = seasonType === "regular" || seasonType === "post" ? stateSeason : stateSeason - 1;
    const through = seasonType === "regular" ? week : 18;
    const stats = await loadSeasonStats(season, through, db);
    const ids = new Set(stats.byPlayer.keys());
    // early in a season, also keep last year's players so injured / unsigned veterans don't vanish
    if (seasonType === "regular" && week <= 4) {
      const prev = await loadSeasonStats(stateSeason - 1, 18, db);
      for (const id of prev.byPlayer.keys()) ids.add(id);
    }
    return ids;
  } catch {
    return new Set();
  }
}

export async function GET() {
  try {
    const db = await loadPlayerDb();
    const played = await recentStatIds(db);
    const picked: [string, any, string, string][] = [];
    for (const [id, p] of Object.entries(db)) {
      const position = String(p?.position || "").toUpperCase();
      if (!POS.has(position)) continue;
      if (!p.team && !played.has(id)) continue;
      const name = String(p.full_name || `${p.first_name || ""} ${p.last_name || ""}`).trim();
      if (!name) continue;
      picked.push([id, p, position, name]);
    }
    // ESPN team rosters give a verified headshot for almost every rostered player (Sleeper's espn_id is often missing)
    const espn = await espnRosterHeadshotIndex(picked.map(([, p]) => String(p.team || "")));
    const players: (NflSearchPlayer & { rank: number })[] = picked.map(([id, p, position, name]) => {
      const base = nflHeadshots(id, p.espn_id);
      const roster = p.team ? espn.get(String(p.team).toUpperCase() + "|" + headshotNameKey(name)) : undefined;
      return {
        id,
        name,
        position,
        team: p.team || null,
        college: p.college || null,
        headshot: roster || base.headshot,
        headshotFallback: base.headshotFallback,
        rank: Number(p.search_rank) || 999999,
      };
    });
    players.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
    return Response.json(
      players.map(({ rank, ...p }) => p),
      { headers: { "cache-control": "private, max-age=3600" } },
    );
  } catch (e: any) {
    return Response.json({ error: "Could not load NFL players", detail: e?.message }, { status: 503 });
  }
}
