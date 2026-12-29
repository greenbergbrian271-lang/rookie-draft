// NFLSE (NFL Stock Exchange) fills in Draft Projection and WR/TE Archetype on the scouting pages.
// Source: https://nflseshow.com/demo.json, their predictive big board. The values are only displayed: they are never
// saved into Brian's scouting inputs, never enter a grade, and anything he picks himself wins.
import { levenshteinDistance, playerNameKey, likelySamePlayer } from "./player-name";

export const NFLSE_URL = "https://nflseshow.com/demo.json";
export type FantasyPosition = "QB" | "RB" | "WR" | "TE";
const FANTASY = new Set<string>(["QB", "RB", "WR", "TE"]);

// Draft Projection by NFLSE predictive overall rank (all positions), as Brian set them. His list had 20 and 32 in two
// groups each; they go to the earlier one.
export const PROJECTION_CUTOFFS = [
  { max: 5, label: "Top 5" },
  { max: 10, label: "Top 10" },
  { max: 20, label: "Mid 1st Round" },
  { max: 32, label: "Late 1st Round" },
  { max: 64, label: "Round 2" },
  { max: 100, label: "Round 3" },
  { max: 135, label: "Round 4" },
  { max: 170, label: "Round 5" },
  { max: 215, label: "Round 6" },
  { max: 270, label: "Round 7" },
] as const;
export const PROJECTIONS: readonly string[] = [...PROJECTION_CUTOFFS.map(c => c.label), "UDFA"];
/** Labels the dropdown used before Dec 17, 2026. Still shown where they were saved. */
export const OLD_PROJECTIONS: readonly string[] = ["First Round", "Day 2", "Day 3", "Early Day 3", "Late Day 3"];
/** Projections saved before this were typed in from NFLSE's site, so NFLSE's live rank replaces them on screen. */
export const PROJECTIONS_LIVE_SINCE = "2026-12-17T05:00:00.000Z";
export function copiedFromNflse(value: string, savedAt: string) {
  return OLD_PROJECTIONS.includes(value) || String(savedAt || "") < PROJECTIONS_LIVE_SINCE;
}
export function projectionFromRank(rank: number) {
  if (!Number.isFinite(rank) || rank < 1) return null;
  for (const c of PROJECTION_CUTOFFS) if (rank <= c.max) return c.label;
  return "UDFA";
}

// NFLSE detailed position -> the archetype options already used in the scouting workspaces.
// QB and RB are not subdivided by NFLSE, so those archetypes stay manual.
const ARCHETYPE_MAP: Record<string, Record<string, string>> = {
  WR: { "X-WR": "X WR", "Z-WR": "Z WR", "SLOT WR": "Slot WR" },
  TE: { "F-TE": "F-TE", "Y-TE": "Y-TE" },
};
/** TE archetypes now use NFLSE's names. Ones saved under the old names are shown under the new. */
export function currentArchetype(value: string) {
  return value.replace("Move TE / Big Slot", "F-TE").replace("Blocking TE", "Y-TE");
}
/** On Dec 17, 2026 Brian asked for every existing archetype to match NFLSE. Ones he picks after this are his own. */
export const ARCHETYPES_LIVE_SINCE = "2026-12-17T05:30:00.000Z";
export function archetypeFromNflse(position: string, advancedPosition: string) {
  const raw = String(advancedPosition || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
  return ARCHETYPE_MAP[position]?.[raw] || null;
}

/** One ranking of a player: overall, by position, and among QB/RB/WR/TE only (how Brian's board is ranked). */
export type Ranking = { overall: number; position: number | null; fantasy: number };
export type NflsePlayer = {
  id: string;
  name: string;
  position: string;
  school: string;
  rank: number;
  advancedPosition: string;
  trevor: Ranking | null;
  connor: Ranking | null;
  bigBoard: Ranking | null;
};
export type NflseBoard = {
  version: string;
  label: string;
  draftClass: number;
  players: NflsePlayer[];
  removed: { name: string; position: string }[];
  fetchedAt: string;
};
/** Reads the board, and throws if it doesn't look like a full one, so a bad day never replaces a good copy. */
const numberOrNull = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export function parseNflseBoard(j: any, now = new Date()): NflseBoard {
  if (!j || !Array.isArray(j.players)) throw new Error("NFLSE's board is in a format the site doesn't recognize");
  const draftClass = Number(String(j.label || "").match(/\b(20\d\d)\b/)?.[1]);
  if (!draftClass) throw new Error("NFLSE's board doesn't say which draft class it covers");
  const removed: NflseBoard["removed"] = [],
    players: NflsePlayer[] = [],
    ranking = (overall: unknown, position: unknown): Ranking | null => {
      const o = numberOrNull(overall);
      return o == null ? null : { overall: o, position: numberOrNull(position), fantasy: 0 };
    };
  for (const p of j.players) {
    const position = String(p?.sourcePosition || p?.position || "").toUpperCase();
    if (p?.inactive) {
      if (p.name && FANTASY.has(position)) removed.push({ name: String(p.name), position });
      continue;
    }
    const raw = p?.predictiveRank ?? p?.rank,
      rank = Number(raw);
    if (!p?.name || !FANTASY.has(position) || raw == null || !Number.isFinite(rank) || rank < 1) continue;
    players.push({
      id: String(p.id || ""),
      name: String(p.name),
      position,
      school: String(p.school || ""),
      rank,
      advancedPosition: String(p.advancedPosition || p.detailedPosition || ""),
      trevor: ranking(p.trevorRank, p.trevorPositionRank),
      connor: ranking(p.connorRank, p.connorPositionRank),
      bigBoard: ranking(p.nflseRank, p.nflsePositionRank),
    });
  }
  for (const key of ["trevor", "connor", "bigBoard"] as const)
    players
      .filter(p => p[key])
      .sort((a, b) => a[key]!.overall - b[key]!.overall)
      .forEach((p, i) => {
        p[key]!.fantasy = i + 1;
      });
  if (players.length < 100)
    throw new Error(`NFLSE's board only had ${players.length} QBs, RBs, WRs and TEs, so it was ignored`);
  return {
    version: String(j.version || ""),
    label: String(j.label || ""),
    draftClass,
    players,
    removed,
    fetchedAt: now.toISOString(),
  };
}

const schoolKey = (v: unknown) =>
  String(v || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");
export type DbPlayer = { id: number | string; name: string; position: string; college: string | null };
export type NflseMatch = {
  playerId: number | string;
  name: string;
  position: string;
  nflse: NflsePlayer;
  archetype: string | null;
  projection: string | null;
  how: "exact" | "exact+school" | "spelling";
};
export function matchPlayers(db: DbPlayer[], board: NflsePlayer[]) {
  const byKey = new Map<string, NflsePlayer[]>();
  for (const b of board) {
    const k = playerNameKey(b.name);
    if (!k) continue;
    byKey.set(k, [...(byKey.get(k) || []), b]);
  }
  const matches: NflseMatch[] = [],
    unmatched: DbPlayer[] = [],
    ambiguous: { player: DbPlayer; candidates: NflsePlayer[] }[] = [],
    possible: { player: DbPlayer; candidate: NflsePlayer }[] = [];
  for (const p of db) {
    const pos = String(p.position || "").toUpperCase();
    if (!FANTASY.has(pos)) {
      continue;
    }
    const cands = (byKey.get(playerNameKey(p.name)) || []).filter(c => c.position === pos);
    let pick: NflsePlayer | null = null,
      how: NflseMatch["how"] = "exact";
    if (cands.length === 1) pick = cands[0];
    else if (cands.length > 1) {
      const bySchool = cands.filter(c => schoolKey(c.school) && schoolKey(c.school) === schoolKey(p.college));
      if (bySchool.length === 1) {
        pick = bySchool[0];
        how = "exact+school";
      } else ambiguous.push({ player: p, candidates: cands });
    }
    if (!cands.length) {
      // One letter off at the same school and position (Connor/Conner Weigman) is the same player.
      const close = board.filter(
        b =>
          b.position === pos &&
          schoolKey(b.school) &&
          schoolKey(b.school) === schoolKey(p.college) &&
          levenshteinDistance(b.name, p.name) === 1,
      );
      if (close.length === 1) {
        pick = close[0];
        how = "spelling";
      }
    }
    if (pick)
      matches.push({
        playerId: p.id,
        name: p.name,
        position: pos,
        nflse: pick,
        archetype: archetypeFromNflse(pos, pick.advancedPosition),
        projection: projectionFromRank(pick.rank),
        how,
      });
    else if (!cands.length) {
      unmatched.push(p);
      const near = board.find(
        b =>
          b.position === pos &&
          likelySamePlayer(p.name, b.name, {
            collegeA: p.college,
            collegeB: b.school,
            positionA: pos,
            positionB: b.position,
          }),
      );
      if (near) possible.push({ player: p, candidate: near });
    }
  }
  return { matches, unmatched, ambiguous, possible };
}

export type ReportClip = { episode: string; date: string; time: string; url: string };
export type NflseReport = Record<"trevor" | "connor", { text: string | null; clips: ReportClip[] }>;
/** The reports file named in one of NFLSE's scripts, e.g. const k=`6fd6…`; fetch(`/scouting/${k}.json`). */
export function findReportsPath(script: string): string | null {
  const direct = script.match(/\/scouting\/([0-9a-f]{16})\.json/);
  if (direct) return direct[0];
  const name = script.match(/\/scouting\/\$\{([\w$]+)\}\.json/)?.[1];
  if (!name) return null;
  const id = script.match(
    new RegExp("(?:^|[^\\w$])" + name.replace(/\$/g, "\\$") + "=[`\"']([0-9a-f]{16})[`\"']"),
  )?.[1];
  return id ? `/scouting/${id}.json` : null;
}
export function parseReports(j: any): Record<string, NflseReport> {
  if (!j || typeof j !== "object" || Array.isArray(j))
    throw new Error("NFLSE's reports are in a format the site doesn't recognize");
  const written = (v: unknown) => {
    const t = String(v ?? "").trim();
    return !t || /notes coming soon/i.test(t) ? null : t;
  };
  const out: Record<string, NflseReport> = {};
  for (const [id, r] of Object.entries(j) as [string, any][]) {
    const clips = (host: string): ReportClip[] =>
      (Array.isArray(r?.sources) ? r.sources : [])
        .filter(
          (s: any) =>
            String(s?.host).toLowerCase() === host &&
            /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(String(s?.url)),
        )
        .map((s: any) => ({
          episode: String(s.episode || "Episode"),
          date: String(s.date || ""),
          time: String(s.passage || "")
            .split(/[–-]/)[0]
            .trim()
            .replace(/^00:/, ""),
          url: String(s.url),
        }));
    const entry = {
      trevor: { text: written(r?.trevor), clips: clips("trevor") },
      connor: { text: written(r?.connor), clips: clips("connor") },
    };
    if (entry.trevor.text || entry.connor.text) out[id] = entry;
  }
  if (!Object.keys(out).length) throw new Error("NFLSE's reports file was empty");
  return out;
}
