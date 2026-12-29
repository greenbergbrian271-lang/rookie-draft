import { ensureTursoSchema, rows } from "@/lib/turso";
import { historicalLeagueDraft, historicalLeagueDrafts } from "@/lib/historical-draft-day";
import { getNflDraftPicks, normalizeDraftName } from "@/lib/nfl-draft-results";
import { getIntegrations } from "@/lib/integrations";
import { loadSeasonOdds } from "@/lib/season-odds";
import { noRookieDraft, projectedOrder, showsProjection, slotOwner, withSlotOwners } from "@/lib/draft-slots";

const LEAGUE_VIEWS = [
  {
    slug: "one-league",
    boardKey: "one-league",
    name: "One League to Rule them All",
    fallbackRounds: 5,
    fallbackTeams: 10,
    superflex: true,
  },
  {
    slug: "last-man-standing",
    boardKey: "last-man-standing",
    name: "Last Man Standing",
    fallbackRounds: 4,
    fallbackTeams: 12,
    superflex: true,
  },
  {
    slug: "last-minute",
    boardKey: "last-minute-dynasty",
    name: "Last Minute",
    fallbackRounds: 3,
    fallbackTeams: 10,
    superflex: true,
  },
  { slug: "dr", boardKey: "drew-ross", name: "D+R", fallbackRounds: 3, fallbackTeams: 12, superflex: true },
];

const NICKS: Record<string, string> = {
  nick: "nicholas",
  chris: "christopher",
  mike: "michael",
  matt: "matthew",
  will: "william",
  bill: "william",
  billy: "william",
  tom: "thomas",
  tommy: "thomas",
  jim: "james",
  jimmy: "james",
  joe: "joseph",
  joey: "joseph",
  dan: "daniel",
  danny: "daniel",
  rob: "robert",
  bob: "robert",
  bobby: "robert",
  tony: "anthony",
  andy: "andrew",
  drew: "andrew",
  alex: "alexander",
  ben: "benjamin",
  sam: "samuel",
  jake: "jacob",
  josh: "joshua",
  zach: "zachary",
  zack: "zachary",
  jon: "jonathan",
  jack: "john",
  johnny: "john",
  ricky: "richard",
  rich: "richard",
  rick: "richard",
  dave: "david",
  ted: "theodore",
  teddy: "theodore",
  tj: "thomas",
  dj: "daniel",
  cj: "christopher",
  aj: "anthony",
  deshaun: "deshaun",
  ollie: "oliver",
  ken: "kenneth",
  kenny: "kenneth",
  ron: "ronald",
  ronnie: "ronald",
  jeff: "jeffrey",
  greg: "gregory",
  steve: "steven",
  stevie: "steven",
  pat: "patrick",
  ty: "tyrese",
};
function fuzzyParts(name: any) {
  const t = String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.'’,]/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter(w => !/^(jr|sr|ii|iii|iv|v)$/.test(w));
  if (t.length < 2) return { first: t[0] || "", last: "" };
  const first = t[0].replace(/-/g, ""),
    last = t.slice(1).join("").replace(/-/g, "");
  return { first: NICKS[first] || first, last };
}

async function historicalDraftResult(draftClass: number, slug: string) {
  const source = historicalLeagueDraft(draftClass, slug);
  if (!source) return null;
  const db = await ensureTursoSchema();
  const playerRows = rows(
    await db.execute({ sql: "select id,name,position,college from players where draft_class=?", args: [draftClass] }),
  );
  const playerMap = new Map(playerRows.map((p: any) => [normalizeDraftName(p.name), p]));
  const nfl = await getNflDraftPicks(draftClass),
    nflMap = new Map(nfl.map(p => [normalizeDraftName(p.name), p]));
  const picks = source.picks.map(p => {
    const player = playerMap.get(normalizeDraftName(p.player)) as any,
      nflPick = nflMap.get(normalizeDraftName(p.player));
    return {
      round: p.round,
      pickNo: p.pickNo,
      slot: p.slot,
      rosterId: null,
      team: p.team,
      isMine: /^me$/i.test(p.team),
      playerId: player?.id ? String(player.id) : null,
      player: p.player,
      position: player?.position || nflPick?.pos || null,
      proTeam: nflPick?.team || null,
    };
  });
  return {
    draftClass,
    historical: true,
    exists: source.exists,
    league: source.name,
    slug: source.slug,
    boardKey: source.slug === "dr" ? "drew-ross" : source.slug === "last-minute" ? "last-minute-dynasty" : source.slug,
    status: source.status,
    total: source.total,
    teams: source.teams,
    rounds: source.rounds,
    picks,
    slots: picks,
    sourceSheet: source.sourceSheet,
  };
}

async function j(url: string) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Sleeper returned " + r.status);
  return r.json();
}

async function leagueConfigs() {
  const config = await getIntegrations();
  return LEAGUE_VIEWS.map(view => {
    const integration = config.sleeper.leagues.find(x => x.key === view.boardKey);
    return {
      ...view,
      leagueId: integration?.leagueId || "",
      teamIdentity: String(integration?.teamIdentity || ""),
      tePremium: Boolean(integration?.tePremium),
    };
  }).filter(x => x.leagueId);
}

async function adp() {
  const all = await j("https://api.sleeper.app/v1/players/nfl"),
    year = new Date().getFullYear();
  return Object.entries(all)
    .map(([playerId, p]: any) => ({ ...p, playerId }))
    .filter(
      (p: any) =>
        ["QB", "RB", "WR", "TE"].includes(p.position) &&
        p.search_rank &&
        (p.years_exp === 0 || Number(p.rookie_year) === year),
    )
    .map((p: any) => ({
      name: `${p.first_name || ""} ${p.last_name || ""}`.trim(),
      position: p.position,
      team: p.team || "FA",
      college: p.college || "",
      adp: Number(p.search_rank),
      playerId: p.playerId,
    }));
}

async function leaguePeople(leagueId: string, teamIdentity: string) {
  const [users, rosters] = await Promise.all([
    j(`https://api.sleeper.app/v1/league/${leagueId}/users`),
    j(`https://api.sleeper.app/v1/league/${leagueId}/rosters`),
  ]);
  const identity = teamIdentity.trim().toLowerCase();
  const byUser: Record<string, string> = {};
  const matchedUsers = new Set<string>();
  for (const u of users) {
    byUser[u.user_id] = u.metadata?.team_name || u.display_name || u.user_id;
    const candidates = [u.user_id, u.display_name, u.username, u.metadata?.team_name]
      .map((v: any) =>
        String(v || "")
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean);
    if (identity && candidates.includes(identity)) matchedUsers.add(String(u.user_id));
  }
  const byRoster: Record<number, string> = {};
  const mine = new Set<number>();
  for (const r of rosters) {
    const rosterId = Number(r.roster_id);
    byRoster[rosterId] = byUser[r.owner_id] || `Roster ${rosterId}`;
    if ((identity && String(rosterId) === identity) || matchedUsers.has(String(r.owner_id))) mine.add(rosterId);
  }
  return { byRoster, mine, users, rosters };
}

function currentOwner(originalRosterId: number, round: number, traded: any[], season?: number) {
  const matches = traded.filter(
    (p: any) =>
      Number(p.roster_id) === originalRosterId &&
      Number(p.round) === round &&
      (!season || !p.season || Number(p.season) === season),
  );
  const latest = matches[matches.length - 1];
  return Number(latest?.owner_id || originalRosterId);
}

function slotForPick(pickNo: number, teams: number, type: string) {
  const round = Math.floor((pickNo - 1) / teams) + 1;
  const within = ((pickNo - 1) % teams) + 1;
  return String(type || "").toLowerCase() === "snake" && round % 2 === 0 ? teams - within + 1 : within;
}

async function leaguePicks(l: any) {
  const [league, drafts, traded] = await Promise.all([
    j(`https://api.sleeper.app/v1/league/${l.leagueId}`),
    j(`https://api.sleeper.app/v1/league/${l.leagueId}/drafts`),
    j(`https://api.sleeper.app/v1/league/${l.leagueId}/traded_picks`).catch(() => []),
  ]);
  const draft = await withSlotOwners(
    [...drafts].sort((a: any, b: any) => (b.start_time || 0) - (a.start_time || 0))[0],
    j,
  );
  const teams = Number(league?.total_rosters || l.fallbackTeams || 0);
  const rounds = Number(draft?.settings?.rounds || l.fallbackRounds || 0);
  const total = teams * rounds;
  if (!draft)
    return {
      league: l.name,
      slug: l.slug,
      boardKey: l.boardKey,
      draftId: null,
      total,
      status: "No draft",
      teams,
      rounds,
      picks: [],
      slots: [],
    };

  const [rawPicks, people] = await Promise.all([
    j(`https://api.sleeper.app/v1/draft/${draft.draft_id}/picks`),
    leaguePeople(l.leagueId, l.teamIdentity),
  ]);

  const selectedByNo = new Map<number, any>(rawPicks.map((p: any) => [Number(p.pick_no), p]));
  const skipped = noRookieDraft(l.boardKey, draft.season || league?.season);
  const slots = Array.from({ length: skipped ? 0 : total }, (_, index) => {
    const pickNo = index + 1;
    const round = Math.floor(index / teams) + 1;
    const slot = slotForPick(pickNo, teams, draft.type);
    const originalRosterId = slotOwner(draft, people.rosters, slot);
    const selected = selectedByNo.get(pickNo);
    // Once a pick is made, Sleeper records exactly who made it; trades made later can't change that.
    const rosterId =
      Number(selected?.roster_id || 0) ||
      currentOwner(originalRosterId, round, traded, Number(draft.season || league?.season || 0));
    return {
      round,
      pickNo,
      slot,
      rosterId,
      team: people.byRoster[rosterId] || `Roster ${rosterId}`,
      isMine: people.mine.has(rosterId),
      playerId: selected?.player_id || null,
      player: selected?.metadata
        ? `${selected.metadata.first_name || ""} ${selected.metadata.last_name || ""}`.trim()
        : null,
      position: selected?.metadata?.position || null,
      proTeam: selected?.metadata?.team || null,
    };
  });

  const db = await ensureTursoSchema();
  const known = rows(
    await db.execute("select id,name,headshot_url,draft_class from players order by draft_class desc"),
  );
  const byName = new Map<string, any>(),
    byLast = new Map<string, any[]>();
  for (const k of known as any[]) {
    const f = fuzzyParts(k.name);
    if (!f.last) continue;
    const key = f.first + "|" + f.last,
      cur = byName.get(key);
    if (!cur || (!cur.headshot_url && k.headshot_url)) byName.set(key, k);
    byLast.set(f.last, [...(byLast.get(f.last) || []), k]);
  }
  for (const s of slots as any[]) {
    if (!s.player) continue;
    const f = fuzzyParts(s.player);
    let k = byName.get(f.first + "|" + f.last);
    if (!k) {
      const c = (byLast.get(f.last) || []).filter((x: any) => {
        const o = fuzzyParts(x.name);
        return (
          o.first === f.first ||
          (o.first.length >= 3 && f.first.length >= 3 && (o.first.startsWith(f.first) || f.first.startsWith(o.first)))
        );
      });
      const uniq = new Map(c.map((x: any) => [x.id, x]));
      if (uniq.size >= 1)
        k = [...uniq.values()].sort(
          (x: any, y: any) =>
            Number(!!y.headshot_url) - Number(!!x.headshot_url) || Number(y.draft_class) - Number(x.draft_class),
        )[0];
    }
    if (k) {
      s.dbPlayerId = k.id;
      s.headshotUrl = k.headshot_url || null;
    }
  }
  const picks = slots.filter((p: any) => p.playerId);
  let projection: any = null;
  const leagueSeason = Number(league?.season || 0);
  if (showsProjection(draft, league, l.boardKey)) {
    const nextSeason = leagueSeason + 1;
    const standing = projectedOrder(people.rosters);
    const orderByRoster = new Map<number, any>(
      standing.map((x: any, i: number) => [x.rosterId, { ...x, draftSlot: i + 1 }]),
    );
    const nTeams = standing.length || teams;
    const pSlots = Array.from({ length: nTeams * rounds }, (_, index) => {
      const pickNo = index + 1,
        round = Math.floor(index / nTeams) + 1;
      const slot = slotForPick(pickNo, nTeams, draft.type);
      const original = standing[slot - 1]?.rosterId || slot;
      const owner = currentOwner(original, round, traded, nextSeason);
      const o = orderByRoster.get(original);
      return {
        round,
        pickNo,
        slot,
        rosterId: owner,
        team: people.byRoster[owner] || `Roster ${owner}`,
        isMine: people.mine.has(owner),
        playerId: null,
        player: null,
        position: null,
        proTeam: null,
        projected: true,
        via: owner !== original ? people.byRoster[original] || `Roster ${original}` : null,
        record: o ? `${o.wins}-${o.losses}${o.ties ? "-" + o.ties : ""}` : null,
      };
    });
    // Slot odds from the season simulation (same reverse-standings rule). Optional: the projection still works without them.
    let oddsTable: any[] | null = null,
      oddsNote = "";
    try {
      const odds = await loadSeasonOdds(String(l.leagueId), {
        entry: { id: l.leagueId, teamIdentity: l.teamIdentity, type: "Dynasty", name: l.name },
      });
      if (odds.state === "live" && odds.teams.some(t => t.draftSlotDist)) {
        const distOf = new Map(odds.teams.map(t => [Number(t.rosterId), t.draftSlotDist || []]));
        const label = (round: number, s: number) => {
          const within = String(draft.type || "").toLowerCase() === "snake" && round % 2 === 0 ? nTeams - s + 1 : s;
          return round + "." + String(within).padStart(2, "0");
        };
        for (const p of pSlots as any[]) {
          const original = standing[p.slot - 1]?.rosterId || p.slot,
            dist = distOf.get(original) || [];
          p.slotOdds = dist
            .map((pr: number, i: number) => ({ label: label(p.round, i + 1), p: pr }))
            .filter((x: any) => x.p > 0)
            .sort((a: any, b: any) => b.p - a.p)
            .slice(0, 3);
        }
        oddsTable = standing.map((x: any) => {
          const firstOwner = currentOwner(x.rosterId, 1, traded, nextSeason);
          return {
            rosterId: x.rosterId,
            team: people.byRoster[x.rosterId] || `Roster ${x.rosterId}`,
            record: `${x.wins}-${x.losses}${x.ties ? "-" + x.ties : ""}`,
            firstOwner: firstOwner !== x.rosterId ? people.byRoster[firstOwner] || `Roster ${firstOwner}` : null,
            isMine: people.mine.has(x.rosterId),
            firstIsMine: people.mine.has(firstOwner),
            dist: distOf.get(x.rosterId) || [],
          };
        });
        oddsNote = odds.regularSeasonOver
          ? " Regular season is final, so the order is locked."
          : ` Slot odds come from ${odds.runs.toLocaleString("en-US")} simulations of the rest of the regular season.`;
      }
    } catch {}
    projection = {
      season: nextSeason,
      basis:
        "Reverse regular-season standings (win %, then points for), with traded " +
        nextSeason +
        " picks applied." +
        oddsNote,
      picks: pSlots,
      oddsTable,
    };
  }
  return {
    league: l.name,
    slug: l.slug,
    boardKey: l.boardKey,
    draftId: draft.draft_id,
    total: skipped ? 0 : total,
    status: skipped || draft.status,
    noDraft: skipped,
    teams,
    rounds,
    picks,
    slots,
    projection,
  };
}

export async function GET(req: Request) {
  try {
    const u = new URL(req.url),
      draftClass = Number(u.searchParams.get("draftClass") || 2027),
      slug = u.searchParams.get("slug");
    if (draftClass < 2027) {
      if (slug) {
        const result = await historicalDraftResult(draftClass, slug);
        if (!result) return Response.json({ error: "Draft league not found" }, { status: 404 });
        return Response.json(result);
      }
      const leagues = historicalLeagueDrafts(draftClass).map(x => ({
        slug: x.slug,
        boardKey: x.slug === "dr" ? "drew-ross" : x.slug === "last-minute" ? "last-minute-dynasty" : x.slug,
        name: x.name,
        rounds: x.rounds,
        teams: x.teams,
        tePremium: x.slug === "last-man-standing" || x.slug === "last-minute",
        exists: x.exists,
        status: x.status,
        historical: true,
      }));
      return Response.json({ draftClass, historical: true, leagues });
    }
    const leagues = await leagueConfigs();
    if (slug) {
      const league = leagues.find(x => x.slug === slug);
      if (!league) return Response.json({ error: "Draft league not found" }, { status: 404 });
      return Response.json(await leaguePicks(league));
    }
    return Response.json({
      leagues: leagues.map(({ leagueId, teamIdentity, fallbackRounds, fallbackTeams, ...l }) => ({
        ...l,
        rounds: fallbackRounds,
        teams: fallbackTeams,
      })),
    });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Draft-day data unavailable" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const u = new URL(req.url),
      draftClass = Number(u.searchParams.get("draftClass") || 2027);
    if (draftClass < 2027) return Response.json({ error: "Historical drafts are read-only." }, { status: 409 });
    const { action } = await req.json(),
      q = await ensureTursoSchema(),
      now = new Date().toISOString(),
      leagues = await leagueConfigs();
    if (action === "adp" || action === "force-adp") {
      const base = await adp();
      const lists = leagues.map(l => ({
        league: l.name,
        slug: l.slug,
        top75: base
          .map(p => ({
            ...p,
            adjustedADP:
              p.adp * (l.superflex && p.position === "QB" ? 0.7 : 1) * (l.tePremium && p.position === "TE" ? 0.85 : 1),
          }))
          .sort((a, b) => a.adjustedADP - b.adjustedADP)
          .slice(0, 75),
      }));
      await q.execute({
        sql: "insert into settings(key,value,updated_at) values('sleeper_adp',?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
        args: [JSON.stringify({ action, lists }), now],
      });
      return Response.json({ message: `Sleeper ADP updated for ${lists.length} league(s), top 75 each.`, lists });
    }
    const results: any[] = [];
    for (const l of leagues) {
      try {
        results.push(await leaguePicks(l));
      } catch (e: any) {
        results.push({ league: l.name, slug: l.slug, boardKey: l.boardKey, error: e.message, picks: [], slots: [] });
      }
    }
    await q.execute({
      sql: "insert into settings(key,value,updated_at) values('draft_day_status',?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
      args: [JSON.stringify({ action, results }), now],
    });
    return Response.json({
      message: `${action || "sync"}: refreshed ${results.filter(x => !x.error).length} league(s).`,
      results,
    });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Draft-day action failed" }, { status: 500 });
  }
}
