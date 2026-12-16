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
  if (inflight >= 24) await new Promise<void>((r) => waiters.push(r));
  inflight++;
  try { return await run(); } finally { inflight--; waiters.shift()?.(); }
}
async function getJson(url: string, revalidate: number): Promise<Json | null> {
  return limited(async () => {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, next: { revalidate } });
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  });
}
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const ord = (r: number) => (r === 1 ? "1st" : r === 2 ? "2nd" : r === 3 ? "3rd" : r + "th");

/* ---------- types ---------- */

export type Asset =
  | { kind: "player"; id: string }
  | { kind: "pick"; season: number; round: number; orig: number }
  | { kind: "faab"; amount: number };

export type AssetView = { kind: Asset["kind"]; label: string; position?: string | null; pickKey?: string; playerId?: string };

export type TreeNode = {
  asset: AssetView;
  /** kept = still on that roster; traded = moved on in a trade (see `trade`); dropped / gone = left outside a trade;
   *  drafted = pick used (see `next`); held = pick not used yet; unknown = Sleeper has no record of what happened. */
  status: "kept" | "traded" | "dropped" | "gone" | "drafted" | "held" | "unknown" | "faab";
  note: string;
  date: number | null;
  trade?: { id: string; season: number; partners: string[]; got: TreeNode[] };
  next?: TreeNode;
};

export type TradeSummary = {
  id: string;
  ts: number;
  season: number;
  week: number;
  sides: { rosterId: number; name: string; currentName: string; isMine: boolean; got: AssetView[] }[];
  assetCount: number;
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
  result: { player: string; playerId: string; position: string | null; pick: string; by: string; now: "kept" | "elsewhere" | "gone"; nowWith: string | null } | null;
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
  roster: { name: string; position: string | null; how: string; howKind: keyof ManagerHistory["origins"]; season: number | null; arrived: number | null }[];
  futurePicks: { season: number; round: number; label: string; via: string | null }[];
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

type Move = { ts: number; season: number; type: "trade" | "waiver" | "free_agent" | "commissioner" | "draft"; to: number | null; from: number | null; tradeId?: string; bid?: number; label?: string };
type PickMove = { ts: number; tradeId: string; from: number; to: number };
type Trade = { id: string; ts: number; season: number; week: number; rosters: number[]; got: Map<number, Asset[]> };
type DraftResult = { playerId: string; by: number; label: string; ts: number; season: number; startup: boolean };

type Index = {
  key: string; leagueId: string; name: string; seasons: number[];
  trades: Trade[]; tradeById: Map<string, Trade>;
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
  warnings: string[];
};

const pickKey = (season: number, round: number, orig: number) => `${season}:${round}:${orig}`;

async function buildIndex(key: string): Promise<Index> {
  const { getIntegrations } = await import("@/lib/integrations");
  const { isMineRoster, nflPlayersCached } = await import("@/lib/in-season-leagues");
  const config = await getIntegrations();
  const integration = config.sleeper.leagues.find((l) => l.key === key);
  if (!integration?.leagueId) throw new Error("League not found in Integrations");
  const warnings: string[] = [];

  // League chain: current season back through previous_league_id.
  const chain: Json[] = [];
  let id: string | null = integration.leagueId;
  for (let i = 0; i < 15 && id && id !== "0"; i++) {
    const lg = await getJson(`${SLEEPER}/league/${id}`, 3600);
    if (!lg) { if (i === 0) throw new Error("Sleeper league unavailable"); break; }
    chain.push(lg);
    id = lg.previous_league_id ? String(lg.previous_league_id) : null;
  }
  const current = chain[0];
  const players = await nflPlayersCached().catch(() => ({} as Record<string, Json>));

  const seasonData = await Promise.all(chain.map(async (lg) => {
    const done = String(lg.status) === "complete";
    const ttl = done ? 86400 : 600;
    const [rosters, users, drafts, txLists] = await Promise.all([
      getJson(`${SLEEPER}/league/${lg.league_id}/rosters`, ttl),
      getJson(`${SLEEPER}/league/${lg.league_id}/users`, ttl),
      getJson(`${SLEEPER}/league/${lg.league_id}/drafts`, ttl),
      Promise.all(Array.from({ length: 19 }, (_, r) => getJson(`${SLEEPER}/league/${lg.league_id}/transactions/${r}`, ttl))),
    ]);
    const draftList = Array.isArray(drafts) ? drafts : [];
    const draftPicks = await Promise.all(draftList.map(async (d: Json) => ({
      draft: d,
      picks: String(d.status) === "pre_draft" ? [] : (await getJson(`${SLEEPER}/draft/${d.draft_id}/picks`, String(d.status) === "complete" ? 86400 : 300)) || [],
    })));
    const seen = new Set<string>(), txs: Json[] = [];
    for (const list of txLists) if (Array.isArray(list)) for (const t of list) { const tid = String(t.transaction_id); if (!seen.has(tid)) { seen.add(tid); txs.push(t); } }
    if (txLists.every((x) => x === null)) warnings.push(`Sleeper returned no transactions for ${lg.season}.`);
    return { lg, season: num(lg.season), rosters: Array.isArray(rosters) ? rosters : [], users: Array.isArray(users) ? users : [], drafts: draftPicks, txs };
  }));

  const nameAt = new Map<number, Map<number, string>>();
  for (const s of seasonData) {
    const userName = new Map<string, string>(s.users.map((u: Json) => [String(u.user_id), u.display_name || u.username || "Team"]));
    nameAt.set(s.season, new Map(s.rosters.map((r: Json) => [num(r.roster_id), userName.get(String(r.owner_id)) || `Roster ${r.roster_id}`])));
  }
  const cur = seasonData[0];
  const currentName = nameAt.get(cur.season) || new Map();
  const mine = new Set<number>(cur.rosters.filter((r: Json) => isMineRoster(integration, r, cur.users)).map((r: Json) => num(r.roster_id)));
  const currentRoster = new Map<number, Set<string>>(cur.rosters.map((r: Json) => [num(r.roster_id), new Set<string>((r.players || []).map(String))]));

  const playerMoves = new Map<string, Move[]>();
  const pushMove = (pid: string, m: Move) => (playerMoves.get(pid) || playerMoves.set(pid, []).get(pid)!).push(m);
  const pickMoves = new Map<string, PickMove[]>();
  const trades: Trade[] = [];
  const waivers: Index["waivers"] = [];
  const draftByPick = new Map<string, DraftResult>();
  const draftedSeasons = new Set<number>();
  let unmappedDrafts = 0;
  const firstSeason = Math.min(...seasonData.map((s) => s.season));

  for (const s of seasonData) {
    // Drafts: the earliest league season's first draft is the startup; later drafts are rookie drafts.
    const ordered = [...s.drafts].sort((a, b) => num(a.draft.start_time || a.draft.created) - num(b.draft.start_time || b.draft.created));
    ordered.forEach(({ draft, picks }, i) => {
      if (!Array.isArray(picks) || !picks.length) return;
      const startup = s.season === firstSeason && i === 0 && num(draft.settings?.rounds) > 6;
      const ts = num(draft.last_picked || draft.start_time || draft.created);
      const slotToRoster: Record<string, number> = {};
      for (const [slot, rid] of Object.entries(draft.slot_to_roster_id || {})) slotToRoster[slot] = num(rid);
      // Many drafts have no slot_to_roster_id; draft_order (user -> slot) plus that season's rosters gives the original owner.
      if (!Object.keys(slotToRoster).length && draft.draft_order) {
        for (const [uid, slot] of Object.entries(draft.draft_order as Record<string, number>)) {
          const r = s.rosters.find((x: Json) => String(x.owner_id) === uid || (x.co_owners || []).map(String).includes(uid));
          if (r) slotToRoster[String(slot)] = num(r.roster_id);
        }
      }
      const teams = num(draft.settings?.teams) || Object.keys(slotToRoster).length || 10;
      if (!startup && !Object.keys(slotToRoster).length) unmappedDrafts++;
      if (String(draft.status) === "complete" && !startup) draftedSeasons.add(num(draft.season || s.season));
      for (const p of picks) {
        const by = num(p.roster_id), round = num(p.round);
        const within = ((num(p.pick_no) - 1) % teams) + 1;
        const label = `${round}.${String(within).padStart(2, "0")}`;
        const pid = String(p.player_id || "");
        if (!pid) continue;
        // Offset by pick number so players from the same draft keep pick order (a few ms; never crosses another event).
        pushMove(pid, { ts: ts + num(p.pick_no), season: s.season, type: "draft", to: by, from: null, label: startup ? `startup pick ${p.pick_no}` : `rookie pick ${label}` });
        const orig = slotToRoster[String(p.draft_slot)];
        if (!startup && orig) draftByPick.set(pickKey(num(draft.season || s.season), round, orig), { playerId: pid, by, label, ts, season: s.season, startup });
      }
    });

    for (const t of s.txs) {
      if (String(t.status) !== "complete") continue;
      const ts = num(t.status_updated || t.created), type = String(t.type);
      const adds: Record<string, number> = t.adds || {}, drops: Record<string, number> = t.drops || {};
      if (type === "trade") {
        const tid = String(t.transaction_id);
        const got = new Map<number, Asset[]>();
        const add = (r: number, a: Asset) => (got.get(r) || got.set(r, []).get(r)!).push(a);
        for (const [pid, r] of Object.entries(adds)) { add(num(r), { kind: "player", id: pid }); pushMove(pid, { ts, season: s.season, type: "trade", to: num(r), from: drops[pid] != null ? num(drops[pid]) : null, tradeId: tid }); }
        for (const p of t.draft_picks || []) {
          const season = num(p.season), round = num(p.round), orig = num(p.roster_id), to = num(p.owner_id), from = num(p.previous_owner_id);
          add(to, { kind: "pick", season, round, orig });
          const k = pickKey(season, round, orig);
          (pickMoves.get(k) || pickMoves.set(k, []).get(k)!).push({ ts, tradeId: tid, from, to });
        }
        for (const w of t.waiver_budget || []) if (num(w.amount) > 0) add(num(w.receiver), { kind: "faab", amount: num(w.amount) });
        // Dropped in the same trade (to make roster room) without going to another team.
        for (const [pid, r] of Object.entries(drops)) if (adds[pid] == null) pushMove(pid, { ts, season: s.season, type: "trade", to: null, from: num(r), tradeId: tid });
        const rosters = [...new Set<number>([...(t.roster_ids || []).map(num), ...got.keys()])];
        trades.push({ id: tid, ts, season: s.season, week: num(t.leg), rosters, got });
      } else {
        const kind = type === "waiver" ? "waiver" : type === "free_agent" ? "free_agent" : "commissioner";
        for (const [pid, r] of Object.entries(adds)) {
          pushMove(pid, { ts, season: s.season, type: kind, to: num(r), from: drops[pid] != null ? num(drops[pid]) : null, bid: num(t.settings?.waiver_bid) });
          if (kind !== "commissioner") waivers.push({ ts, season: s.season, roster: num(r), playerId: pid, bid: kind === "waiver" ? num(t.settings?.waiver_bid) : 0, type: kind });
        }
        for (const [pid, r] of Object.entries(drops)) if (adds[pid] == null) pushMove(pid, { ts: ts - 1, season: s.season, type: kind, to: null, from: num(r) });
      }
    }
  }
  if (unmappedDrafts) warnings.push(`${unmappedDrafts} rookie draft${unmappedDrafts === 1 ? "" : "s"} had no draft order in Sleeper, so traded picks from ${unmappedDrafts === 1 ? "it" : "them"} can't be matched to the player drafted.`);
  for (const list of playerMoves.values()) list.sort((a, b) => a.ts - b.ts);
  for (const list of pickMoves.values()) list.sort((a, b) => a.ts - b.ts);
  trades.sort((a, b) => b.ts - a.ts);

  // Future picks: Sleeper's traded_picks for the current league (seasons after the current one).
  const traded = (await getJson(`${SLEEPER}/league/${current.league_id}/traded_picks`, 600)) || [];
  const rounds = num(current.settings?.draft_rounds) || 4;
  const nextDraft = draftedSeasons.has(num(current.season)) || noRookieDraft(key, current.season) ? num(current.season) + 1 : num(current.season);
  const futurePicks = new Map<number, { season: number; round: number; orig: number }[]>();
  const rosterIds = cur.rosters.map((r: Json) => num(r.roster_id));
  for (let season = nextDraft; season < nextDraft + 3; season++) {
    for (let round = 1; round <= rounds; round++) {
      for (const orig of rosterIds) {
        const hits = (Array.isArray(traded) ? traded : []).filter((p: Json) => num(p.season) === season && num(p.round) === round && num(p.roster_id) === orig);
        const owner = hits.length ? num(hits[hits.length - 1].owner_id) : orig;
        (futurePicks.get(owner) || futurePicks.set(owner, []).get(owner)!).push({ season, round, orig });
      }
    }
  }

  return {
    key, leagueId: integration.leagueId, name: current.name || integration.name, seasons: seasonData.map((s) => s.season).sort((a, b) => a - b),
    trades, tradeById: new Map(trades.map((t) => [t.id, t])), playerMoves, pickMoves, draftByPick, draftedSeasons, currentRoster,
    nameAt, currentName, mine, players, waivers, futurePicks, warnings,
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
  if (a.kind === "pick") return { kind: "pick", label: `${a.season} ${ord(a.round)} (${curName(ix, a.orig)}'s)`, pickKey: pickKey(a.season, a.round, a.orig) };
  return { kind: "faab", label: `$${a.amount} FAAB` };
}

const MAX_DEPTH = 14;

/** What `roster` did with `asset` after `after` (ms). */
function follow(ix: Index, asset: Asset, roster: number, after: number, depth: number, seen: Set<string>): TreeNode {
  const view = assetView(ix, asset);
  if (asset.kind === "faab") return { asset: view, status: "faab", note: "FAAB", date: null };
  const guard = `${view.label}|${roster}|${after}`;
  if (depth > MAX_DEPTH || seen.has(guard)) return { asset: view, status: "unknown", note: "…", date: null };
  seen.add(guard);

  if (asset.kind === "player") {
    const moves = ix.playerMoves.get(asset.id) || [];
    const leave = moves.find((m) => m.ts > after && m.from === roster && m.to !== roster);
    if (leave) {
      if (leave.type === "trade" && leave.tradeId && leave.to != null) return viaTrade(ix, view, roster, leave.tradeId, depth, seen);
      if (leave.type === "trade") return { asset: view, status: "dropped", note: "Dropped in a trade to make roster room", date: leave.ts };
      return { asset: view, status: "dropped", note: leave.type === "commissioner" ? "Removed by the commissioner" : "Dropped", date: leave.ts };
    }
    // Moved by the commissioner without a recorded drop.
    const moved = moves.find((m) => m.ts > after && m.type === "commissioner" && m.to != null && m.to !== roster);
    if (moved) return { asset: view, status: "gone", note: `Moved to ${curName(ix, moved.to!)} by the commissioner`, date: moved.ts };
    if (ix.currentRoster.get(roster)?.has(asset.id)) return { asset: view, status: "kept", note: "Still on the roster", date: null };
    return { asset: view, status: "gone", note: "No longer on the roster", date: null };
  }

  const k = pickKey(asset.season, asset.round, asset.orig);
  const move = (ix.pickMoves.get(k) || []).find((m) => m.ts > after && m.from === roster);
  if (move) return viaTrade(ix, view, roster, move.tradeId, depth, seen);
  const used = ix.draftByPick.get(k);
  if (used) {
    const next = follow(ix, { kind: "player", id: used.playerId }, used.by, used.ts, depth + 1, seen);
    return { asset: view, status: "drafted", note: `Used on ${playerName(used.playerId, ix.players)} (${used.label})`, date: used.ts, next };
  }
  if (ix.draftedSeasons.has(asset.season)) return { asset: view, status: "unknown", note: "Sleeper has no record of this pick being used", date: null };
  return { asset: view, status: "held", note: "Not used yet", date: null };
}

function viaTrade(ix: Index, view: AssetView, roster: number, tradeId: string, depth: number, seen: Set<string>): TreeNode {
  const t = ix.tradeById.get(tradeId);
  if (!t) return { asset: view, status: "unknown", note: "Traded", date: null };
  const got = (t.got.get(roster) || []).map((a) => follow(ix, a, roster, t.ts, depth + 1, seen));
  const partners = t.rosters.filter((r) => r !== roster).map((r) => nameIn(ix, t.season, r));
  return { asset: view, status: "traded", note: `Traded to ${partners.join(" & ") || "another team"}`, date: t.ts, trade: { id: t.id, season: t.season, partners, got } };
}

export function tradeTree(ix: Index, tradeId: string) {
  const t = ix.tradeById.get(tradeId);
  if (!t) return null;
  return {
    id: t.id, ts: t.ts, season: t.season,
    sides: t.rosters.map((r) => ({
      rosterId: r, name: nameIn(ix, t.season, r), currentName: curName(ix, r), isMine: ix.mine.has(r),
      got: (t.got.get(r) || []).map((a) => follow(ix, a, r, t.ts, 0, new Set())),
    })),
  };
}

function summarize(ix: Index): Omit<LeagueHistory, "warnings" | "builtAt"> {
  const trades: TradeSummary[] = ix.trades.map((t) => ({
    id: t.id, ts: t.ts, season: t.season, week: t.week,
    sides: t.rosters.map((r) => ({ rosterId: r, name: nameIn(ix, t.season, r), currentName: curName(ix, r), isMine: ix.mine.has(r), got: (t.got.get(r) || []).map((a) => assetView(ix, a)) })),
    assetCount: [...t.got.values()].reduce((n, list) => n + list.length, 0),
  }));

  const picks: PickTrack[] = [...ix.pickMoves.entries()].map(([k, moves]): PickTrack => {
    const [season, round, orig] = k.split(":").map(Number);
    const path: { rosterId: number; name: string }[] = [{ rosterId: orig, name: nameIn(ix, season, orig) }];
    for (const m of moves) if (path[path.length - 1].rosterId !== m.to) path.push({ rosterId: m.to, name: nameIn(ix, ix.trades.find((t) => t.id === m.tradeId)?.season || season, m.to) });
    const used = ix.draftByPick.get(k);
    const holder = used ? used.by : moves[moves.length - 1].to;
    let result: PickTrack["result"] = null;
    if (used) {
      const nowWith = [...ix.currentRoster.entries()].find(([, set]) => set.has(used.playerId))?.[0] ?? null;
      result = {
        player: playerName(used.playerId, ix.players), playerId: used.playerId, position: ix.players[used.playerId]?.position || null, pick: used.label, by: nameIn(ix, used.season, used.by),
        now: nowWith === used.by ? "kept" : nowWith != null ? "elsewhere" : "gone", nowWith: nowWith != null && nowWith !== used.by ? curName(ix, nowWith) : null,
      };
    }
    return {
      key: k, season, round, label: `${season} ${ord(round)}`, originalRoster: orig, originalName: curName(ix, orig), path,
      steps: moves.map((m) => ({ ts: m.ts, tradeId: m.tradeId, from: nameIn(ix, season, m.from), to: nameIn(ix, season, m.to) })),
      holder: { rosterId: holder, name: curName(ix, holder), isMine: ix.mine.has(holder) },
      result, status: used ? "used" : ix.draftedSeasons.has(season) ? "unknown" : "upcoming",
    };
  }).sort((a, b) => b.season - a.season || a.round - b.round || a.originalName.localeCompare(b.originalName));

  const managers: ManagerHistory[] = [...ix.currentRoster.keys()].sort((a, b) => a - b).map((r) => {
    const eras: ManagerHistory["eras"] = [];
    for (const season of ix.seasons) {
      const n = ix.nameAt.get(season)?.get(r);
      if (!n) continue;
      const last = eras[eras.length - 1];
      if (last && last.name === n) last.to = season; else eras.push({ name: n, from: season, to: season });
    }
    const mineTrades = ix.trades.filter((t) => t.rosters.includes(r));
    const tradesBySeason: Record<string, number> = {}, partnerCount = new Map<number, number>();
    for (const t of mineTrades) {
      tradesBySeason[t.season] = (tradesBySeason[t.season] || 0) + 1;
      for (const o of t.rosters) if (o !== r) partnerCount.set(o, (partnerCount.get(o) || 0) + 1);
    }
    const adds = ix.waivers.filter((w) => w.roster === r);
    const faabBySeason: Record<string, number> = {};
    let biggest: ManagerHistory["biggestBid"] = null;
    for (const w of adds) {
      if (w.bid > 0) faabBySeason[w.season] = (faabBySeason[w.season] || 0) + w.bid;
      if (w.bid > (biggest?.amount || 0)) biggest = { player: playerName(w.playerId, ix.players), amount: w.bid, season: w.season };
    }
    const origins = { drafted: 0, startup: 0, traded: 0, waivers: 0, freeAgent: 0, other: 0 };
    const roster = [...(ix.currentRoster.get(r) || [])].map((pid) => {
      const arrival = [...(ix.playerMoves.get(pid) || [])].reverse().find((m) => m.to === r);
      let howKind: keyof typeof origins = "other", how = "Unknown (before Sleeper's records)";
      if (arrival) {
        if (arrival.type === "draft") { howKind = arrival.label?.startsWith("startup") ? "startup" : "drafted"; how = `Drafted, ${arrival.label} (${arrival.season})`; }
        else if (arrival.type === "trade") { howKind = "traded"; const t = arrival.tradeId ? ix.tradeById.get(arrival.tradeId) : null; how = `Traded for (${arrival.season}${t ? ", from " + t.rosters.filter((x) => x !== r).map((x) => nameIn(ix, t.season, x)).join(" & ") : ""})`; }
        else if (arrival.type === "waiver") { howKind = "waivers"; how = `Waivers (${arrival.season}${arrival.bid ? ", $" + arrival.bid : ""})`; }
        else if (arrival.type === "free_agent") { howKind = "freeAgent"; how = `Free agent (${arrival.season})`; }
        else { how = `Commissioner move (${arrival.season})`; }
      }
      origins[howKind]++;
      return { name: playerName(pid, ix.players), position: ix.players[pid]?.position || null, how, howKind, season: arrival?.season ?? null, arrived: arrival?.ts ?? null };
    })
      // In the order they joined this roster (longest-tenured first); players with no record go last.
      .sort((a, b) => (a.arrived ?? Infinity) - (b.arrived ?? Infinity) || a.name.localeCompare(b.name));
    return {
      rosterId: r, name: curName(ix, r), isMine: ix.mine.has(r), eras,
      trades: mineTrades.length, tradesBySeason,
      partners: [...partnerCount.entries()].map(([o, count]) => ({ name: curName(ix, o), count })).sort((a, b) => b.count - a.count),
      waiverAdds: adds.filter((w) => w.type === "waiver").length, freeAgentAdds: adds.filter((w) => w.type === "free_agent").length,
      faabSpent: adds.reduce((s, w) => s + w.bid, 0), faabBySeason, biggestBid: biggest,
      origins, roster,
      futurePicks: (ix.futurePicks.get(r) || []).sort((a, b) => a.season - b.season || a.round - b.round)
        .map((p) => ({ season: p.season, round: p.round, label: `${p.season} ${ord(p.round)}`, via: p.orig !== r ? curName(ix, p.orig) : null })),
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
export const __test = { follow, summarize };
