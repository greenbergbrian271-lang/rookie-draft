// NFL headshots for a Sleeper player.
// Order: (1) ESPN NFL headshot found on the player's current ESPN team roster (verified by team + name),
// (2) ESPN NFL headshot from the ESPN id Sleeper stores (often missing), (3) Sleeper's own photo.

export function nflHeadshots(sleeperId: string, espnId: unknown) {
  const sleeper = `https://sleepercdn.com/content/nfl/players/${sleeperId}.jpg`;
  const espn = /^\d+$/.test(String(espnId ?? "")) ? espnHeadshotUrl(String(espnId)) : "";
  return { headshot: espn || sleeper, headshotFallback: sleeper };
}

export const espnHeadshotUrl = (espnId: string) => `https://a.espncdn.com/i/headshots/nfl/players/full/${espnId}.png`;

// Sleeper and ESPN abbreviations differ for a few teams
const ESPN_TEAM: Record<string, string> = { WAS: "wsh", JAC: "jax", LA: "lar" };
const nameKey = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z ]/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

type RosterAthlete = { id: string; name: string; headshot: string | null };
const rosterMemo = new Map<string, { at: number; athletes: RosterAthlete[] }>();

async function espnTeamRoster(teamAbbr: string): Promise<RosterAthlete[]> {
  const team = ESPN_TEAM[teamAbbr.toUpperCase()] || teamAbbr.toLowerCase();
  const hit = rosterMemo.get(team);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.athletes;
  const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${team}/roster`, {
    next: { revalidate: 86400 },
  });
  if (!r.ok) return [];
  const j = await r.json();
  const athletes: RosterAthlete[] = [];
  for (const group of Array.isArray(j?.athletes) ? j.athletes : [])
    for (const a of Array.isArray(group?.items) ? group.items : []) {
      if (!a?.id) continue;
      athletes.push({
        id: String(a.id),
        name: String(a.fullName || a.displayName || ""),
        headshot: a.headshot?.href || null,
      });
    }
  rosterMemo.set(team, { at: Date.now(), athletes });
  return athletes;
}

/** Best NFL headshot for the card. Never throws; falls back to Sleeper's photo. */
export async function resolveNflHeadshots(
  sleeperId: string,
  name: string,
  teamAbbr: string | null,
  sleeperEspnId: unknown,
) {
  const base = nflHeadshots(sleeperId, sleeperEspnId);
  if (!teamAbbr) return base;
  try {
    const key = nameKey(name),
      roster = await espnTeamRoster(teamAbbr);
    const match = roster.find(a => nameKey(a.name) === key);
    if (match)
      return { headshot: match.headshot || espnHeadshotUrl(match.id), headshotFallback: base.headshotFallback };
  } catch {}
  return base;
}

/** name-key → ESPN headshot for every player on the given ESPN team rosters (one cached fetch per team). */
export async function espnRosterHeadshotIndex(teams: string[]): Promise<Map<string, string>> {
  const idx = new Map<string, string>();
  await Promise.all(
    [...new Set(teams.filter(Boolean).map(t => t.toUpperCase()))].map(async t => {
      try {
        for (const a of await espnTeamRoster(t)) {
          const url = a.headshot || espnHeadshotUrl(a.id);
          idx.set(t + "|" + nameKey(a.name), url);
        }
      } catch {}
    }),
  );
  return idx;
}
export const headshotNameKey = nameKey;
