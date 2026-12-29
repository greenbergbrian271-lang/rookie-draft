import { noRookieDraft } from "./draft-slots";
// League history for a dynasty league, across every Sleeper season back to the league's first:
// trade trees (what each side turned a trade into), the full path of every traded rookie pick, and all-time manager
// history (eras, trade partners, FAAB, where each current roster came from, future picks).
// Read-only. Rosters are tracked by roster id, which Sleeper keeps across seasons in dynasty leagues, so a roster that
// changed hands keeps its history and is shown under its current (active) manager with the earlier managers listed as eras.
// Server-only modules are imported inside buildIndex so the pure tree / summary logic can be unit tested in plain Node.

function playerName(id: string, players: Record<string, any>) {
  const p = players[id] || {};
  return p.full_name || [p.first_name, p.last_name].filter(Boolean).join(" ") || "Player " + id;
}

const SLEEPER = "https://api.sleeper.app/v1";
type Json = any;

/* ---------- fetching (capped concurrency; finished seasons cache for a day) ---------- */

let inflight = 0;
const waiters: (() => void)[] = [];
async function limited<T>(run: () => Promise<T>): Promise<T> {
  if (inflight >= 24) await new Promise<void>(r => waiters.push(r));
  inflight++;
  try {
    return await run();
  } finally {
    inflight--;
    waiters.shift()?.();
  }
}
async function getJson(url: string, revalidate: number): Promise<Json | null> {
  return limited(async () => {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, next: { revalidate } });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  });
}
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const ord = (r: number) => (r === 1 ? "1st" : r === 2 ? "2nd" : r === 3 ? "3rd" : r + "th");

/* ---------- types ---------- */

export type Asset =
  | { kind: "player"; id: string }
  | { kind: "pick"; season: number; round: number; orig: number }
  | { kind: "faab"; amount: number };

export type AssetView = {
  kind: Asset["kind"];
  label: string;
  position?: string | null;
  pickKey?: string;
  playerId?: string;
};

export type TreeNode = {
  asset: AssetView;
  /** kept = still on that roster; traded = moved on in a trade (see `trade`); dropped / gone = left outside a trade;
   *  drafted = pick used (see `next`); held = pick not used yet; unknown = Sleeper has no record of what happened. */
  status: "kept" | "traded" | "dropped" | "gone" | "drafted" | "held" | "unknown" | "faab";
  note: string;
  date: number | null;
  /** share = this asset's slice of that trade's return (1 of `pieces` sent), applied to what came back. */
  trade?: { id: string; season: number; partners: string[]; got: TreeNode[]; share: number; pieces: number };
  next?: TreeNode;
  /** Starter points this asset scored for this team while it held it (before any later trade). */
  points: number;
  /** Current KTC value if it is still held (player on the roster, or a pick not yet used); otherwise 0. */
  value: number;
  /** This asset plus everything it later turned into. */
  total: { points: number; value: number };
};

/** One side's result: everything it got in the trade, followed to today. Shares are of the trade's total (null = nothing to compare yet). */
export type SideScore = {
  rosterId: number;
  points: number;
  value: number;
  pointsShare: number | null;
  valueShare: number | null;
  overallShare: number | null;
  result: "won" | "lost" | "even" | "pending";
};
/** leftOut = why this trade is not in anyone's record: "faab" can't be scored fairly, "minor" never amounted to much. */
export type TradeScore = { sides: SideScore[]; verdict: string; leftOut: "faab" | "minor" | null };

export type TradeSummary = {
  id: string;
  ts: number;
  season: number;
  week: number;
  sides: { rosterId: number; name: string; currentName: string; isMine: boolean; got: AssetView[] }[];
  assetCount: number;
  score: TradeScore;
};

export type PickTrack = {
  key: string;
  season: number;
  round: number;
  label: string;
  originalRoster: number;
  originalName: string;
  path: { rosterId: number; name: string }[];
  steps: { ts: number; tradeId: string; from: string; to: string }[];
  holder: { rosterId: number; name: string; isMine: boolean };
  result: {
    player: string;
    playerId: string;
    position: string | null;
    pick: string;
    by: string;
    now: "kept" | "elsewhere" | "gone";
    nowWith: string | null;
  } | null;
  status: "used" | "upcoming" | "unknown";
};

export type ManagerHistory = {
  rosterId: number;
  name: string;
  isMine: boolean;
  eras: { name: string; from: number; to: number }[];
  trades: number;
  tradesBySeason: Record<string, number>;
  partners: { name: string; count: number }[];
  waiverAdds: number;
  freeAgentAdds: number;
  faabSpent: number;
  faabBySeason: Record<string, number>;
  biggestBid: { player: string; amount: number; season: number } | null;
  origins: { drafted: number; startup: number; traded: number; waivers: number; freeAgent: number; other: number };
  roster: {
    name: string;
    position: string | null;
    how: string;
    howKind: keyof ManagerHistory["origins"];
    season: number | null;
    arrived: number | null;
  }[];
  futurePicks: { season: number; round: number; label: string; via: string | null }[];
  /** All-time trade results (each trade scored as described in scoreTrade). */
  tradeRecord: {
    won: number;
    lost: number;
    even: number;
    pending: number;
    leftOut: number;
    netPoints: number;
    netValue: number;
  };
};

export type LeagueHistory = {
  key: string;
  leagueId: string;
  name: string;
  seasons: number[];
  trades: TradeSummary[];
  picks: PickTrack[];
  managers: ManagerHistory[];
  warnings: string[];
  builtAt: string;
};

/* ---------- index ---------- */

type Move = {
  ts: number;
  /** season * 100 + week (0 = offseason / draft) */ wk: number;
  season: number;
  type: "trade" | "waiver" | "free_agent" | "commissioner" | "draft";
  to: number | null;
  from: number | null;
  tradeId?: string;
  bid?: number;
  label?: string;
};
type PickMove = { ts: number; tradeId: string; from: number; to: number };
type Trade = {
  id: string;
  ts: number;
  wk: number;
  season: number;
  week: number;
  rosters: number[];
  got: Map<number, Asset[]>;
  /** pieces each roster sent (players, picks, FAAB) */ gave: Map<number, number>;
};
type DraftResult = { playerId: string; by: number; label: string; ts: number; season: number; startup: boolean };

type Index = {
  key: string;
  leagueId: string;
  name: string;
  seasons: number[];
  trades: Trade[];
  tradeById: Map<string, Trade>;
  playerMoves: Map<string, Move[]>;
  pickMoves: Map<string, PickMove[]>;
  draftByPick: Map<string, DraftResult>;
  draftedSeasons: Set<number>;
  currentRoster: Map<number, Set<string>>;
  nameAt: Map<number, Map<number, string>>; // season -> roster -> manager name
  currentName: Map<number, string>;
  mine: Set<number>;
  players: Record<string, Json>;
  waivers: { ts: number; season: number; roster: number; playerId: string; bid: number; type: string }[];
  futurePicks: Map<number, { season: number; round: number; orig: number }[]>;
  /** "roster:player" -> weeks that player was in that roster's starting lineup, with his points. */
  started: Map<string, { wk: number; pts: number }[]>;
  /** Current KTC value of a player / a future pick (league's TE premium applied), or null when KTC has none. */
  ktcPlayer: (playerId: string) => number | null;
  ktcPick: (season: number, round: number) => number | null;
  warnings: string[];
};

const pickKey = (season: number, round: number, orig: number) => `${season}:${round}:${orig}`;

async function buildIndex(key: string): Promise<Index> {
  const { getIntegrations } = await import("@/lib/integrations");
  const { isMineRoster, nflPlayersCached } = await import("@/lib/in-season-leagues");
  const config = await getIntegrations();
  const integration = config.sleeper.leagues.find(l => l.key === key);
  if (!integration?.leagueId) throw new Error("League not found in Integrations");
  const warnings: string[] = [];

  // League chain: current season back through previous_league_id.
  const chain: Json[] = [];
  let id: string | null = integration.leagueId;
  for (let i = 0; i < 15 && id && id !== "0"; i++) {
    const lg = await getJson(`${SLEEPER}/league/${id}`, 3600);
    if (!lg) {
      if (i === 0) throw new Error("Sleeper league unavailable");
      break;
    }
    chain.push(lg);
    id = lg.previous_league_id ? String(lg.previous_league_id) : null;
  }
  const current = chain[0];
  const players = await nflPlayersCached().catch(() => ({}) as Record<string, Json>);

  const seasonData = await Promise.all(
    chain.map(async lg => {
      const done = String(lg.status) === "complete";
      const ttl = done ? 86400 : 600;
      const [rosters, users, drafts, txLists] = await Promise.all([
        getJson(`${SLEEPER}/league/${lg.league_id}/rosters`, ttl),
        getJson(`${SLEEPER}/league/${lg.league_id}/users`, ttl),
        getJson(`${SLEEPER}/league/${lg.league_id}/drafts`, ttl),
        Promise.all(
          Array.from({ length: 19 }, (_, r) => getJson(`${SLEEPER}/league/${lg.league_id}/transactions/${r}`, ttl)),
        ),
      ]);
      // Weekly lineups for every scored week: who started for each roster and what they scored.
      const lastScored = Math.min(18, num(lg.settings?.last_scored_leg) || (done ? 17 : 0));
      const matchups = await Promise.all(
        Array.from({ length: lastScored }, (_, i) =>
          getJson(`${SLEEPER}/league/${lg.league_id}/matchups/${i + 1}`, ttl),
        ),
      );
      const draftList = Array.isArray(drafts) ? drafts : [];
      const draftPicks = await Promise.all(
        draftList.map(async (d: Json) => ({
          draft: d,
          picks:
            String(d.status) === "pre_draft"
              ? []
              : (await getJson(
                  `${SLEEPER}/draft/${d.draft_id}/picks`,
                  String(d.status) === "complete" ? 86400 : 300,
                )) || [],
        })),
      );
      const seen = new Set<string>(),
        txs: Json[] = [];
      for (const list of txLists)
        if (Array.isArray(list))
          for (const t of list) {
            const tid = String(t.transaction_id);
            if (!seen.has(tid)) {
              seen.add(tid);
              txs.push(t);
            }
          }
      if (txLists.every(x => x === null)) warnings.push(`Sleeper returned no transactions for ${lg.season}.`);
      if (lastScored && matchups.every(x => x === null))
        warnings.push(`Sleeper returned no lineups for ${lg.season}, so trade points skip that season.`);
      return {
        lg,
        season: num(lg.season),
        rosters: Array.isArray(rosters) ? rosters : [],
        users: Array.isArray(users) ? users : [],
        drafts: draftPicks,
        txs,
        matchups,
      };
    }),
  );

  const nameAt = new Map<number, Map<number, string>>();
  for (const s of seasonData) {
    const userName = new Map<string, string>(
      s.users.map((u: Json) => [String(u.user_id), u.display_name || u.username || "Team"]),
    );
    nameAt.set(
      s.season,
      new Map(
        s.rosters.map((r: Json) => [num(r.roster_id), userName.get(String(r.owner_id)) || `Roster ${r.roster_id}`]),
      ),
    );
  }
  const cur = seasonData[0];
  const currentName = nameAt.get(cur.season) || new Map();
  const mine = new Set<number>(
    cur.rosters.filter((r: Json) => isMineRoster(integration, r, cur.users)).map((r: Json) => num(r.roster_id)),
  );
  const currentRoster = new Map<number, Set<string>>(
    cur.rosters.map((r: Json) => [num(r.roster_id), new Set<string>((r.players || []).map(String))]),
  );

  const playerMoves = new Map<string, Move[]>();
  const pushMove = (pid: string, m: Move) => (playerMoves.get(pid) || playerMoves.set(pid, []).get(pid)!).push(m);
  const pickMoves = new Map<string, PickMove[]>();
  const trades: Trade[] = [];
  const waivers: Index["waivers"] = [];
  const draftByPick = new Map<string, DraftResult>();
  const draftedSeasons = new Set<number>();
  let unmappedDrafts = 0;
  const firstSeason = Math.min(...seasonData.map(s => s.season));

  for (const s of seasonData) {
    // Drafts: the earliest league season's first draft is the startup; later drafts are rookie drafts.
    const ordered = [...s.drafts].sort(
      (a, b) => num(a.draft.start_time || a.draft.created) - num(b.draft.start_time || b.draft.created),
    );
    ordered.forEach(({ draft, picks }, i) => {
      if (!Array.isArray(picks) || !picks.length) return;
      const startup = s.season === firstSeason && i === 0 && num(draft.settings?.rounds) > 6;
      const ts = num(draft.last_picked || draft.start_time || draft.created);
      const slotToRoster: Record<string, number> = {};
      for (const [slot, rid] of Object.entries(draft.slot_to_roster_id || {})) slotToRoster[slot] = num(rid);
      // Many drafts have no slot_to_roster_id; draft_order (user -> slot) plus that season's rosters gives the original owner.
      if (!Object.keys(slotToRoster).length && draft.draft_order) {
        for (const [uid, slot] of Object.entries(draft.draft_order as Record<string, number>)) {
          const r = s.rosters.find(
            (x: Json) => String(x.owner_id) === uid || (x.co_owners || []).map(String).includes(uid),
          );
          if (r) slotToRoster[String(slot)] = num(r.roster_id);
        }
      }
      const teams = num(draft.settings?.teams) || Object.keys(slotToRoster).length || 10;
      if (!startup && !Object.keys(slotToRoster).length) unmappedDrafts++;
      if (String(draft.status) === "complete" && !startup) draftedSeasons.add(num(draft.season || s.season));
      for (const p of picks) {
        const by = num(p.roster_id),
          round = num(p.round);
        const within = ((num(p.pick_no) - 1) % teams) + 1;
        const label = `${round}.${String(within).padStart(2, "0")}`;
        const pid = String(p.player_id || "");
        if (!pid) continue;
        // Offset by pick number so players from the same draft keep pick order (a few ms; never crosses another event).
        pushMove(pid, {
          ts: ts + num(p.pick_no),
          wk: num(draft.season || s.season) * 100,
          season: s.season,
          type: "draft",
          to: by,
          from: null,
          label: startup ? `startup pick ${p.pick_no}` : `rookie pick ${label}`,
        });
        const orig = slotToRoster[String(p.draft_slot)];
        if (!startup && orig)
          draftByPick.set(pickKey(num(draft.season || s.season), round, orig), {
            playerId: pid,
            by,
            label,
            ts,
            season: s.season,
            startup,
          });
      }
    });

    for (const t of s.txs) {
      if (String(t.status) !== "complete") continue;
      const ts = num(t.status_updated || t.created),
        type = String(t.type),
        wk = s.season * 100 + num(t.leg);
      const adds: Record<string, number> = t.adds || {},
        drops: Record<string, number> = t.drops || {};
      if (type === "trade") {
        const tid = String(t.transaction_id);
        const got = new Map<number, Asset[]>(),
          gave = new Map<number, number>();
        const add = (r: number, a: Asset) => (got.get(r) || got.set(r, []).get(r)!).push(a);
        const sent = (r: number) => gave.set(r, (gave.get(r) || 0) + 1);
        for (const [pid, r] of Object.entries(adds))
          if (drops[pid] != null && num(drops[pid]) !== num(r)) sent(num(drops[pid]));
        for (const p of t.draft_picks || []) sent(num(p.previous_owner_id));
        for (const w of t.waiver_budget || []) if (num(w.amount) > 0) sent(num(w.sender));
        for (const [pid, r] of Object.entries(adds)) {
          add(num(r), { kind: "player", id: pid });
          pushMove(pid, {
            ts,
            wk,
            season: s.season,
            type: "trade",
            to: num(r),
            from: drops[pid] != null ? num(drops[pid]) : null,
            tradeId: tid,
          });
        }
        for (const p of t.draft_picks || []) {
          const season = num(p.season),
            round = num(p.round),
            orig = num(p.roster_id),
            to = num(p.owner_id),
            from = num(p.previous_owner_id);
          add(to, { kind: "pick", season, round, orig });
          const k = pickKey(season, round, orig);
          (pickMoves.get(k) || pickMoves.set(k, []).get(k)!).push({ ts, tradeId: tid, from, to });
        }
        for (const w of t.waiver_budget || [])
          if (num(w.amount) > 0) add(num(w.receiver), { kind: "faab", amount: num(w.amount) });
        // Dropped in the same trade (to make roster room) without going to another team.
        for (const [pid, r] of Object.entries(drops))
          if (adds[pid] == null)
            pushMove(pid, { ts, wk, season: s.season, type: "trade", to: null, from: num(r), tradeId: tid });
        const rosters = [...new Set<number>([...(t.roster_ids || []).map(num), ...got.keys()])];
        trades.push({ id: tid, ts, wk, season: s.season, week: num(t.leg), rosters, got, gave });
      } else {
        const kind = type === "waiver" ? "waiver" : type === "free_agent" ? "free_agent" : "commissioner";
        for (const [pid, r] of Object.entries(adds)) {
          pushMove(pid, {
            ts,
            wk,
            season: s.season,
            type: kind,
            to: num(r),
            from: drops[pid] != null ? num(drops[pid]) : null,
            bid: num(t.settings?.waiver_bid),
          });
          if (kind !== "commissioner")
            waivers.push({
              ts,
              season: s.season,
              roster: num(r),
              playerId: pid,
              bid: kind === "waiver" ? num(t.settings?.waiver_bid) : 0,
              type: kind,
            });
        }
        for (const [pid, r] of Object.entries(drops))
          if (adds[pid] == null)
            pushMove(pid, { ts: ts - 1, wk, season: s.season, type: kind, to: null, from: num(r) });
      }
    }
  }
  if (unmappedDrafts)
    warnings.push(
      `${unmappedDrafts} rookie draft${unmappedDrafts === 1 ? "" : "s"} had no draft order in Sleeper, so traded picks from ${unmappedDrafts === 1 ? "it" : "them"} can't be matched to the player drafted.`,
    );
  const started = new Map<string, { wk: number; pts: number }[]>();
  for (const s of seasonData) {
    s.matchups.forEach((list: Json, i: number) => {
      if (!Array.isArray(list)) return;
      const wk = s.season * 100 + i + 1;
      for (const m of list) {
        const starters: string[] = (m.starters || []).map(String),
          pts: number[] = m.starters_points || [];
        starters.forEach((pid, j) => {
          if (!pid || pid === "0") return;
          const k = `${num(m.roster_id)}:${pid}`;
          (started.get(k) || started.set(k, []).get(k)!).push({ wk, pts: num(pts[j]) });
        });
      }
    });
  }
  for (const list of playerMoves.values()) list.sort((a, b) => a.ts - b.ts);
  for (const list of pickMoves.values()) list.sort((a, b) => a.ts - b.ts);
  trades.sort((a, b) => b.ts - a.ts);

  // Future picks: Sleeper's traded_picks for the current league (seasons after the current one).
  const traded = (await getJson(`${SLEEPER}/league/${current.league_id}/traded_picks`, 600)) || [];
  const rounds = num(current.settings?.draft_rounds) || 4;
  const nextDraft =
    draftedSeasons.has(num(current.season)) || noRookieDraft(key, current.season)
      ? num(current.season) + 1
      : num(current.season);
  const futurePicks = new Map<number, { season: number; round: number; orig: number }[]>();
  const rosterIds = cur.rosters.map((r: Json) => num(r.roster_id));
  for (let season = nextDraft; season < nextDraft + 3; season++) {
    for (let round = 1; round <= rounds; round++) {
      for (const orig of rosterIds) {
        const hits = (Array.isArray(traded) ? traded : []).filter(
          (p: Json) => num(p.season) === season && num(p.round) === round && num(p.roster_id) === orig,
        );
        const owner = hits.length ? num(hits[hits.length - 1].owner_id) : orig;
        (futurePicks.get(owner) || futurePicks.set(owner, []).get(owner)!).push({ season, round, orig });
      }
    }
  }

  // Current KTC (superflex; TE premium where the league uses it), same source as the rest of the site.
  let ktcPlayer: Index["ktcPlayer"] = () => null,
    ktcPick: Index["ktcPick"] = () => null;
  try {
    const { loadKtcDataset, createKtcMatcher, getKtcPickValue, getKtcPickYears } = await import("@/lib/ktc");
    const dataset = await loadKtcDataset();
    const matcher = createKtcMatcher(dataset),
      tep = Boolean(integration.tePremium),
      years = getKtcPickYears(dataset);
    const cache = new Map<string, number | null>();
    ktcPlayer = pid => {
      if (cache.has(pid)) return cache.get(pid)!;
      const p = players[pid],
        pos = String(p?.position || "").toUpperCase();
      let v: number | null = null;
      if (p && ["QB", "RB", "WR", "TE"].includes(pos)) {
        const m = matcher(playerName(pid, players), pos);
        v = m ? (tep ? m.player.tepValue : m.player.value) || null : null;
      }
      cache.set(pid, v);
      return v;
    };
    // Unused picks valued as a "Mid" pick of that round; seasons beyond KTC's list use its furthest year.
    ktcPick = (season, round) => {
      const y = years.includes(season)
        ? season
        : years.length
          ? season > years[years.length - 1]
            ? years[years.length - 1]
            : years[0]
          : season;
      return getKtcPickValue(dataset, y, round, "Mid");
    };
  } catch {
    warnings.push("KTC values were unavailable, so trade value scores show 0.");
  }

  return {
    key,
    leagueId: integration.leagueId,
    name: current.name || integration.name,
    seasons: seasonData.map(s => s.season).sort((a, b) => a - b),
    trades,
    tradeById: new Map(trades.map(t => [t.id, t])),
    playerMoves,
    pickMoves,
    draftByPick,
    draftedSeasons,
    currentRoster,
    nameAt,
    currentName,
    mine,
    players,
    waivers,
    futurePicks,
    started,
    ktcPlayer,
    ktcPick,
    warnings,
  };
}

/* ---------- views ---------- */

function nameIn(ix: Index, season: number, roster: number): string {
  return ix.nameAt.get(season)?.get(roster) || ix.currentName.get(roster) || `Roster ${roster}`;
}
const curName = (ix: Index, roster: number) => ix.currentName.get(roster) || `Roster ${roster}`;

function assetView(ix: Index, a: Asset): AssetView {
  if (a.kind === "player") {
    const p = ix.players[a.id] || {};
    return { kind: "player", label: playerName(a.id, ix.players), position: p.position || null, playerId: a.id };
  }
  if (a.kind === "pick")
    return {
      kind: "pick",
      label: `${a.season} ${ord(a.round)} (${curName(ix, a.orig)}'s)`,
      pickKey: pickKey(a.season, a.round, a.orig),
    };
  return { kind: "faab", label: `$${a.amount} FAAB` };
}

const MAX_DEPTH = 14;
const END = Number.MAX_SAFE_INTEGER;

/** Starter points `pid` scored for `roster` in weeks from..to (inclusive, season * 100 + week). */
function startedPoints(ix: Index, roster: number, pid: string, from: number, to: number): number {
  let sum = 0;
  for (const e of ix.started.get(`${roster}:${pid}`) || []) if (e.wk >= from && e.wk <= to) sum += e.pts;
  return Math.round(sum * 100) / 100;
}

type Base = Omit<TreeNode, "points" | "value" | "total">;
function node(base: Base, points = 0, value = 0): TreeNode {
  const share = base.trade?.share ?? 1;
  const kids = [...(base.trade?.got || []).map(k => ({ k, f: share })), ...(base.next ? [{ k: base.next, f: 1 }] : [])];
  const total = kids.reduce(
    (t, { k, f }) => ({ points: t.points + f * k.total.points, value: t.value + f * k.total.value }),
    { points, value },
  );
  return {
    ...base,
    points,
    value,
    total: { points: Math.round(total.points * 100) / 100, value: Math.round(total.value) },
  };
}

/** What `roster` did with `asset` after `after` (ms). `fromWk` (season * 100 + week) is when it arrived, for counting points. */
function follow(
  ix: Index,
  asset: Asset,
  roster: number,
  after: number,
  depth: number,
  seen: Set<string>,
  fromWk = 0,
): TreeNode {
  const view = assetView(ix, asset);
  if (asset.kind === "faab") return node({ asset: view, status: "faab", note: "FAAB", date: null });
  const guard = `${view.label}|${roster}|${after}`;
  if (depth > MAX_DEPTH || seen.has(guard)) return node({ asset: view, status: "unknown", note: "…", date: null });
  seen.add(guard);

  if (asset.kind === "player") {
    const moves = ix.playerMoves.get(asset.id) || [];
    const leave = moves.find(m => m.ts > after && m.from === roster && m.to !== roster);
    const pts = (to: number) => startedPoints(ix, roster, asset.id, fromWk, to);
    if (leave) {
      if (leave.type === "trade" && leave.tradeId && leave.to != null)
        return viaTrade(ix, view, roster, leave.tradeId, depth, seen, pts(leave.wk));
      if (leave.type === "trade")
        return node(
          { asset: view, status: "dropped", note: "Dropped in a trade to make roster room", date: leave.ts },
          pts(leave.wk),
        );
      return node(
        {
          asset: view,
          status: "dropped",
          note: leave.type === "commissioner" ? "Removed by the commissioner" : "Dropped",
          date: leave.ts,
        },
        pts(leave.wk),
      );
    }
    // Moved by the commissioner without a recorded drop.
    const moved = moves.find(m => m.ts > after && m.type === "commissioner" && m.to != null && m.to !== roster);
    if (moved)
      return node(
        { asset: view, status: "gone", note: `Moved to ${curName(ix, moved.to!)} by the commissioner`, date: moved.ts },
        pts(moved.wk),
      );
    if (ix.currentRoster.get(roster)?.has(asset.id))
      return node(
        { asset: view, status: "kept", note: "Still on the roster", date: null },
        pts(END),
        ix.ktcPlayer(asset.id) || 0,
      );
    return node({ asset: view, status: "gone", note: "No longer on the roster", date: null }, pts(END));
  }

  const k = pickKey(asset.season, asset.round, asset.orig);
  const move = (ix.pickMoves.get(k) || []).find(m => m.ts > after && m.from === roster);
  if (move) return viaTrade(ix, view, roster, move.tradeId, depth, seen, 0);
  const used = ix.draftByPick.get(k);
  if (used) {
    const next = follow(
      ix,
      { kind: "player", id: used.playerId },
      used.by,
      used.ts,
      depth + 1,
      seen,
      asset.season * 100,
    );
    return node({
      asset: view,
      status: "drafted",
      note: `Used on ${playerName(used.playerId, ix.players)} (${used.label})`,
      date: used.ts,
      next,
    });
  }
  if (ix.draftedSeasons.has(asset.season))
    return node({ asset: view, status: "unknown", note: "Sleeper has no record of this pick being used", date: null });
  return node(
    { asset: view, status: "held", note: "Not used yet", date: null },
    0,
    ix.ktcPick(asset.season, asset.round) || 0,
  );
}

function viaTrade(
  ix: Index,
  view: AssetView,
  roster: number,
  tradeId: string,
  depth: number,
  seen: Set<string>,
  ownPoints: number,
): TreeNode {
  const t = ix.tradeById.get(tradeId);
  if (!t) return node({ asset: view, status: "unknown", note: "Traded", date: null }, ownPoints);
  const got = (t.got.get(roster) || []).map(a => follow(ix, a, roster, t.ts, depth + 1, seen, t.wk));
  const partners = t.rosters.filter(r => r !== roster).map(r => nameIn(ix, t.season, r));
  // Packaged with other pieces: this asset gets an equal slice of what came back.
  const pieces = Math.max(1, t.gave.get(roster) || 1);
  return node(
    {
      asset: view,
      status: "traded",
      note: `Traded to ${partners.join(" & ") || "another team"}`,
      date: t.ts,
      trade: { id: t.id, season: t.season, partners, got, share: 1 / pieces, pieces },
    },
    ownPoints,
  );
}

/** Below this many combined starter points the points comparison isn't meaningful yet. */
export const MIN_POINTS = 100;
/** A side within this much of an even split counts as even (e.g. 45–55% in a two-team trade). */
export const EVEN_BAND = 0.05;
/** A trade is minor when everything both sides got adds up to less than both of these. Any trade with a 1st-round pick always counts. */
export const MINOR = { points: 250, value: 2000 };

/**
 * Scores a trade. Each side's points = starter points everything it received (and later turned into) scored for that
 * team since the trade; value = current KTC of what it still holds from the trade. Shares are of the trade's total.
 * Overall share = the average of the points and value shares (whichever exist). Won / lost = more than EVEN_BAND above /
 * below an even split.
 */
export function scoreTrade(
  sides: { rosterId: number; points: number; value: number }[],
  names: Map<number, string>,
  assets: { kind: string; round?: number }[] = [],
): TradeScore {
  const n = sides.length || 1,
    fair = 1 / n;
  const tp = sides.reduce((s, x) => s + x.points, 0),
    tv = sides.reduce((s, x) => s + x.value, 0);
  const scored: SideScore[] = sides.map(x => {
    const pointsShare = tp >= MIN_POINTS ? x.points / tp : null,
      valueShare = tv > 0 ? x.value / tv : null;
    const parts = [pointsShare, valueShare].filter((v): v is number => v != null);
    const overallShare = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
    const result: SideScore["result"] =
      overallShare == null
        ? "pending"
        : overallShare > fair + EVEN_BAND
          ? "won"
          : overallShare < fair - EVEN_BAND
            ? "lost"
            : "even";
    return {
      rosterId: x.rosterId,
      points: Math.round(x.points * 10) / 10,
      value: Math.round(x.value),
      pointsShare,
      valueShare,
      overallShare,
      result,
    };
  });
  const leader = (key: "pointsShare" | "valueShare") => {
    const withShare = scored.filter(x => x[key] != null);
    if (!withShare.length) return null;
    const top = withShare.reduce((a, b) => ((b[key] as number) > (a[key] as number) ? b : a));
    return (top[key] as number) > fair + EVEN_BAND ? top : null;
  };
  const pl = leader("pointsShare"),
    vl = leader("valueShare"),
    nm = (r: number) => names.get(r) || `Roster ${r}`;
  const pending = scored.every(x => x.result === "pending");
  const leftOut: TradeScore["leftOut"] = assets.some(a => a.kind === "faab")
    ? "faab"
    : !pending && tp < MINOR.points && tv < MINOR.value && !assets.some(a => a.kind === "pick" && a.round === 1)
      ? "minor"
      : null;
  let verdict: string;
  if (leftOut === "faab") verdict = "Not scored (includes FAAB)";
  else if (pending) verdict = "Too early to tell";
  else if (pl && vl && pl.rosterId === vl.rosterId) verdict = `${nm(pl.rosterId)} won on production and value`;
  else if (pl && vl) verdict = `${nm(pl.rosterId)} won on production, ${nm(vl.rosterId)} on value`;
  else if (pl) verdict = `${nm(pl.rosterId)} won on production${tv > 0 ? ", value even" : ""}`;
  else if (vl) verdict = `${nm(vl.rosterId)} won on value${tp >= MIN_POINTS ? ", production even" : ""}`;
  else verdict = "Even trade";
  return { sides: scored, verdict, leftOut };
}

export function tradeTree(ix: Index, tradeId: string) {
  const t = ix.tradeById.get(tradeId);
  if (!t) return null;
  const sides = t.rosters.map(r => {
    const got = (t.got.get(r) || []).map(a => follow(ix, a, r, t.ts, 0, new Set(), t.wk));
    return {
      rosterId: r,
      name: nameIn(ix, t.season, r),
      currentName: curName(ix, r),
      isMine: ix.mine.has(r),
      got,
      points: got.reduce((s, x) => s + x.total.points, 0),
      value: got.reduce((s, x) => s + x.total.value, 0),
    };
  });
  return {
    id: t.id,
    ts: t.ts,
    season: t.season,
    sides,
    score: scoreTrade(sides, new Map(sides.map(x => [x.rosterId, x.name])), [...t.got.values()].flat()),
  };
}

function summarize(ix: Index): Omit<LeagueHistory, "warnings" | "builtAt"> {
  const trades: TradeSummary[] = ix.trades.map(t => ({
    id: t.id,
    ts: t.ts,
    season: t.season,
    week: t.week,
    sides: t.rosters.map(r => ({
      rosterId: r,
      name: nameIn(ix, t.season, r),
      currentName: curName(ix, r),
      isMine: ix.mine.has(r),
      got: (t.got.get(r) || []).map(a => assetView(ix, a)),
    })),
    assetCount: [...t.got.values()].reduce((n, list) => n + list.length, 0),
    score: tradeTree(ix, t.id)!.score,
  }));
  // All-time trade record per roster (net = this side minus the other sides combined). Minor and FAAB trades are left out.
  const records = new Map<number, ManagerHistory["tradeRecord"]>();
  for (const t of trades)
    for (const side of t.score.sides) {
      const rec = records.get(side.rosterId) || {
        won: 0,
        lost: 0,
        even: 0,
        pending: 0,
        leftOut: 0,
        netPoints: 0,
        netValue: 0,
      };
      if (t.score.leftOut) {
        rec.leftOut++;
        records.set(side.rosterId, rec);
        continue;
      }
      rec[side.result]++;
      const others = t.score.sides.filter(x => x.rosterId !== side.rosterId);
      rec.netPoints += side.points - others.reduce((s, x) => s + x.points, 0);
      rec.netValue += side.value - others.reduce((s, x) => s + x.value, 0);
      records.set(side.rosterId, rec);
    }

  const picks: PickTrack[] = [...ix.pickMoves.entries()]
    .map(([k, moves]): PickTrack => {
      const [season, round, orig] = k.split(":").map(Number);
      const path: { rosterId: number; name: string }[] = [{ rosterId: orig, name: nameIn(ix, season, orig) }];
      for (const m of moves)
        if (path[path.length - 1].rosterId !== m.to)
          path.push({
            rosterId: m.to,
            name: nameIn(ix, ix.trades.find(t => t.id === m.tradeId)?.season || season, m.to),
          });
      const used = ix.draftByPick.get(k);
      const holder = used ? used.by : moves[moves.length - 1].to;
      let result: PickTrack["result"] = null;
      if (used) {
        const nowWith = [...ix.currentRoster.entries()].find(([, set]) => set.has(used.playerId))?.[0] ?? null;
        result = {
          player: playerName(used.playerId, ix.players),
          playerId: used.playerId,
          position: ix.players[used.playerId]?.position || null,
          pick: used.label,
          by: nameIn(ix, used.season, used.by),
          now: nowWith === used.by ? "kept" : nowWith != null ? "elsewhere" : "gone",
          nowWith: nowWith != null && nowWith !== used.by ? curName(ix, nowWith) : null,
        };
      }
      return {
        key: k,
        season,
        round,
        label: `${season} ${ord(round)}`,
        originalRoster: orig,
        originalName: curName(ix, orig),
        path,
        steps: moves.map(m => ({
          ts: m.ts,
          tradeId: m.tradeId,
          from: nameIn(ix, season, m.from),
          to: nameIn(ix, season, m.to),
        })),
        holder: { rosterId: holder, name: curName(ix, holder), isMine: ix.mine.has(holder) },
        result,
        status: used ? "used" : ix.draftedSeasons.has(season) ? "unknown" : "upcoming",
      };
    })
    .sort((a, b) => b.season - a.season || a.round - b.round || a.originalName.localeCompare(b.originalName));

  const managers: ManagerHistory[] = [...ix.currentRoster.keys()]
    .sort((a, b) => a - b)
    .map(r => {
      const eras: ManagerHistory["eras"] = [];
      for (const season of ix.seasons) {
        const n = ix.nameAt.get(season)?.get(r);
        if (!n) continue;
        const last = eras[eras.length - 1];
        if (last && last.name === n) last.to = season;
        else eras.push({ name: n, from: season, to: season });
      }
      const mineTrades = ix.trades.filter(t => t.rosters.includes(r));
      const tradesBySeason: Record<string, number> = {},
        partnerCount = new Map<number, number>();
      for (const t of mineTrades) {
        tradesBySeason[t.season] = (tradesBySeason[t.season] || 0) + 1;
        for (const o of t.rosters) if (o !== r) partnerCount.set(o, (partnerCount.get(o) || 0) + 1);
      }
      const adds = ix.waivers.filter(w => w.roster === r);
      const faabBySeason: Record<string, number> = {};
      let biggest: ManagerHistory["biggestBid"] = null;
      for (const w of adds) {
        if (w.bid > 0) faabBySeason[w.season] = (faabBySeason[w.season] || 0) + w.bid;
        if (w.bid > (biggest?.amount || 0))
          biggest = { player: playerName(w.playerId, ix.players), amount: w.bid, season: w.season };
      }
      const origins = { drafted: 0, startup: 0, traded: 0, waivers: 0, freeAgent: 0, other: 0 };
      const roster = [...(ix.currentRoster.get(r) || [])]
        .map(pid => {
          const arrival = [...(ix.playerMoves.get(pid) || [])].reverse().find(m => m.to === r);
          let howKind: keyof typeof origins = "other",
            how = "Unknown (before Sleeper's records)";
          if (arrival) {
            if (arrival.type === "draft") {
              howKind = arrival.label?.startsWith("startup") ? "startup" : "drafted";
              how = `Drafted, ${arrival.label} (${arrival.season})`;
            } else if (arrival.type === "trade") {
              howKind = "traded";
              const t = arrival.tradeId ? ix.tradeById.get(arrival.tradeId) : null;
              how = `Traded for (${arrival.season}${
                t
                  ? ", from " +
                    t.rosters
                      .filter(x => x !== r)
                      .map(x => nameIn(ix, t.season, x))
                      .join(" & ")
                  : ""
              })`;
            } else if (arrival.type === "waiver") {
              howKind = "waivers";
              how = `Waivers (${arrival.season}${arrival.bid ? ", $" + arrival.bid : ""})`;
            } else if (arrival.type === "free_agent") {
              howKind = "freeAgent";
              how = `Free agent (${arrival.season})`;
            } else {
              how = `Commissioner move (${arrival.season})`;
            }
          }
          origins[howKind]++;
          return {
            name: playerName(pid, ix.players),
            position: ix.players[pid]?.position || null,
            how,
            howKind,
            season: arrival?.season ?? null,
            arrived: arrival?.ts ?? null,
          };
        })
        // In the order they joined this roster (longest-tenured first); players with no record go last.
        .sort((a, b) => (a.arrived ?? Infinity) - (b.arrived ?? Infinity) || a.name.localeCompare(b.name));
      return {
        rosterId: r,
        name: curName(ix, r),
        isMine: ix.mine.has(r),
        eras,
        trades: mineTrades.length,
        tradesBySeason,
        partners: [...partnerCount.entries()]
          .map(([o, count]) => ({ name: curName(ix, o), count }))
          .sort((a, b) => b.count - a.count),
        waiverAdds: adds.filter(w => w.type === "waiver").length,
        freeAgentAdds: adds.filter(w => w.type === "free_agent").length,
        faabSpent: adds.reduce((s, w) => s + w.bid, 0),
        faabBySeason,
        biggestBid: biggest,
        origins,
        roster,
        tradeRecord: (() => {
          const rec = records.get(r) || { won: 0, lost: 0, even: 0, pending: 0, leftOut: 0, netPoints: 0, netValue: 0 };
          return { ...rec, netPoints: Math.round(rec.netPoints), netValue: Math.round(rec.netValue) };
        })(),
        futurePicks: (ix.futurePicks.get(r) || [])
          .sort((a, b) => a.season - b.season || a.round - b.round)
          .map(p => ({
            season: p.season,
            round: p.round,
            label: `${p.season} ${ord(p.round)}`,
            via: p.orig !== r ? curName(ix, p.orig) : null,
          })),
      };
    });

  return { key: ix.key, leagueId: ix.leagueId, name: ix.name, seasons: ix.seasons, trades, picks, managers };
}

/* ---------- entry points (memoized per warm instance) ---------- */

const memo = new Map<string, { at: number; ix: Index }>();
async function indexFor(key: string): Promise<Index> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.ix;
  const ix = await buildIndex(key);
  memo.set(key, { at: Date.now(), ix });
  return ix;
}

export async function loadLeagueHistory(key: string): Promise<LeagueHistory> {
  const ix = await indexFor(key);
  return { ...summarize(ix), warnings: ix.warnings, builtAt: new Date().toISOString() };
}

export async function loadTradeTree(key: string, tradeId: string) {
  return tradeTree(await indexFor(key), tradeId);
}

/** For unit tests: build views from already-normalized data. */
export const __test = { follow, summarize, scoreTrade };
