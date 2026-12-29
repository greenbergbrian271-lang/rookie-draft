// The War Room's landing-spot model: environment scores, grade matching and draft capital. Pure functions with no page or
// browser code, so they are unit tested against the original page's results (scripts/war-room.test.mjs).
import { CAPITAL, DEFAULT_WEIGHTS, DEPTH_CHARTS, ENVIRONMENTS, GRADE_TEAM_ALIASES, TEAMS, TEAM_ALIASES } from "./data";

export type Pos = "QB" | "RB" | "WR" | "TE";
export const POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];
export type QbEnv = {
  score: number;
  quality: number;
  security: number;
  weapons: number;
  passBlock: number;
  wins: number;
  rookiePlaytime: boolean;
  playbook?: unknown;
};
export type RbEnv = {
  score: number;
  quarterback: number;
  runBlock: number;
  runPct: number;
  rbTargets: number;
  rookieRole: number;
};
export type PassEnv = { score: number; quarterback: number; passPct: number; rookieRole: number };
export type EnvTeam = { QB: QbEnv; RB: RbEnv; WR: PassEnv; TE: PassEnv };
export type Graded = [name: string, grade: number | null];
export type Lineman = [slot: string, name: string, pass: number | null, run: number | null];
export type DepthTeam = {
  qb?: Graded;
  rb1?: Graded;
  rb2?: Graded;
  wr1?: Graded;
  wr2?: Graded;
  wr3?: Graded;
  te1?: Graded;
  te2?: Graded;
  summary: { weapons: number | null; rb: number | null; wr: number | null; te: number | null };
  ol: Lineman[];
  teRun: Graded[];
  overallPassBlock: number | null;
  overallRunBlock: number | null;
};
export type ModelWeights = {
  QB: Record<string, number>;
  RB: Record<string, number>;
  WR: Record<string, number>;
  TE: Record<string, number>;
};
export type ManualInput = { quality?: number; security?: number; rookiePlaytime?: boolean };
export type GradeRow = {
  playerName?: string;
  normalizedName?: string;
  teamName?: string;
  position?: string;
  offense?: number | null;
  passBlock?: number | null;
  runBlock?: number | null;
};
export type WarRoomModel = {
  env: Record<string, EnvTeam>;
  depth: Record<string, DepthTeam>;
  matched: number;
  total: number;
  unmatched: string[];
};

export const WEIGHT_FIELDS: Record<Pos, [key: string, label: string, type: "pct" | "points"][]> = {
  QB: [
    ["quality", "HC/OC Quality", "pct"],
    ["security", "HC/OC Security", "pct"],
    ["weapons", "Weapons", "pct"],
    ["passBlock", "O-Line Pass Block", "pct"],
    ["wins", "Prior Wins", "pct"],
    ["rookiePlaytimeBonus", "Rookie Playtime Bonus", "points"],
  ],
  RB: [
    ["quarterback", "Quarterback", "pct"],
    ["runBlock", "O-Line Run Block", "pct"],
    ["runPct", "Run vs Pass", "pct"],
    ["rbTargets", "RB Targets", "pct"],
    ["rookieRole", "Rookie Role", "pct"],
  ],
  WR: [
    ["quarterback", "Quarterback", "pct"],
    ["passPct", "Run vs Pass", "pct"],
    ["rookieRole", "Rookie Role", "pct"],
  ],
  TE: [
    ["quarterback", "Quarterback", "pct"],
    ["passPct", "Run vs Pass", "pct"],
    ["rookieRole", "Rookie Role", "pct"],
  ],
};
export const COMPONENTS: Record<Pos, [key: string, label: string][]> = {
  QB: [
    ["weapons", "Weapons"],
    ["passBlock", "O-Line Pass Block"],
    ["wins", "2025 Wins"],
  ],
  RB: [
    ["quarterback", "Quarterback"],
    ["runBlock", "O-Line Run Block"],
    ["runPct", "Run %"],
    ["rbTargets", "RB Targets"],
    ["rookieRole", "Rookie Role"],
  ],
  WR: [
    ["quarterback", "Quarterback"],
    ["passPct", "Pass %"],
    ["rookieRole", "Rookie Role"],
  ],
  TE: [
    ["quarterback", "Quarterback"],
    ["passPct", "Pass %"],
    ["rookieRole", "Rookie Role"],
  ],
};

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const finite = (v: unknown): v is number => v != null && Number.isFinite(Number(v));
export const norm = (s: unknown) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");

export function scoreQb(d: QbEnv, w: Record<string, number>) {
  return Math.min(
    10,
    d.quality * w.quality +
      d.security * w.security +
      d.weapons * w.weapons +
      d.passBlock * w.passBlock +
      Math.min(d.wins, 10) * w.wins +
      (d.rookiePlaytime ? w.rookiePlaytimeBonus : 0),
  );
}
export function scoreRb(d: RbEnv, w: Record<string, number>) {
  return Math.min(
    10,
    d.quarterback * w.quarterback +
      d.runBlock * w.runBlock +
      d.runPct * w.runPct +
      d.rbTargets * w.rbTargets +
      d.rookieRole * w.rookieRole,
  );
}
export function scorePassCatcher(d: PassEnv, w: Record<string, number>) {
  return Math.min(10, d.quarterback * w.quarterback + d.passPct * w.passPct + d.rookieRole * w.rookieRole);
}

export function resolveTeam(value: unknown) {
  const raw = String(value || "").trim(),
    up = raw.toUpperCase();
  return GRADE_TEAM_ALIASES[up] || TEAM_ALIASES[up] || TEAMS.find(t => norm(t) === norm(raw)) || raw;
}
const gradePos = (v: unknown) => {
  const p = String(v || "")
    .trim()
    .toUpperCase();
  return p === "HB" ? "RB" : p;
};
const avg = (values: unknown[]) => {
  const a = values.map(Number).filter(Number.isFinite);
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
};

/** Each team's rank among all 32 as a 0-10 score; ties share the middle of their range. */
export function percentiles(get: (team: string) => unknown) {
  const vals = TEAMS.map(team => ({ team: team as string, value: Number(get(team)) }))
      .filter(x => Number.isFinite(x.value))
      .sort((a, b) => a.value - b.value),
    out: Record<string, number> = {};
  if (vals.length === 1) {
    out[vals[0].team] = 10;
    return out;
  }
  for (let i = 0; i < vals.length; i++) {
    let first = i,
      last = i;
    while (first > 0 && vals[first - 1].value === vals[i].value) first--;
    while (last < vals.length - 1 && vals[last + 1].value === vals[i].value) last++;
    out[vals[i].team] = ((first + last) / 2 / (vals.length - 1)) * 10;
  }
  return out;
}

const SLOTS: [key: "qb" | "rb1" | "rb2" | "wr1" | "wr2" | "wr3" | "te1" | "te2", pos: Pos][] = [
  ["qb", "QB"],
  ["rb1", "RB"],
  ["rb2", "RB"],
  ["wr1", "WR"],
  ["wr2", "WR"],
  ["wr3", "WR"],
  ["te1", "TE"],
  ["te2", "TE"],
];

/** Everything the War Room shows for the 32 teams, from the built-in data plus your imported grades, inputs and weights. */
export function buildModel({
  rows = [],
  weights = DEFAULT_WEIGHTS,
  manual = {},
}: {
  rows?: GradeRow[];
  weights?: ModelWeights;
  manual?: Record<string, ManualInput>;
}): WarRoomModel {
  const env = clone(ENVIRONMENTS),
    depth = clone(DEPTH_CHARTS),
    unmatched: string[] = [];
  let matched = 0,
    total = 0;
  if (rows.length) {
    const index = new Map<string, GradeRow[]>();
    for (const r of rows) {
      const k = norm(r.playerName || r.normalizedName);
      if (k) index.set(k, [...(index.get(k) || []), r]);
    }
    const find = (name: string, team: string, pos: Pos | null) => {
      const all = index.get(norm(name)) || [];
      if (!all.length) return null;
      const same = all.filter(r => {
          const t = resolveTeam(r.teamName);
          return !t || t === team;
        }),
        pool = same.length ? same : all;
      return pool.find(r => !pos || !r.position || gradePos(r.position) === pos) || pool[0] || null;
    };
    for (const team of TEAMS) {
      const d = depth[team];
      for (const [key, pos] of SLOTS) {
        const p = d[key];
        if (!p) continue;
        total++;
        const r = find(p[0], team, pos);
        if (r && finite(r.offense)) {
          p[1] = Number(r.offense);
          matched++;
        } else unmatched.push(`${team} · ${pos} · ${p[0]}`);
      }
      for (const x of d.ol || []) {
        total++;
        const r = find(x[1], team, null);
        let ok = false;
        if (r && finite(r.passBlock)) {
          x[2] = Number(r.passBlock);
          ok = true;
        }
        if (r && finite(r.runBlock)) {
          x[3] = Number(r.runBlock);
          ok = true;
        }
        if (ok) matched++;
        else unmatched.push(`${team} · ${x[0]} · ${x[1]}`);
      }
      for (const x of d.teRun || []) {
        const r = find(x[0], team, "TE");
        if (r && finite(r.runBlock)) x[1] = Number(r.runBlock);
      }
      const g = (k: (typeof SLOTS)[number][0]) => d[k]?.[1],
        pair = (a: unknown, b: unknown) =>
          finite(a) && finite(b) ? Number(a) * 0.75 + Number(b) * 0.25 : avg([a, b].filter(finite));
      d.summary = {
        weapons: avg([g("rb1"), g("rb2"), g("wr1"), g("wr2"), g("wr3"), g("te1"), g("te2")]),
        rb: pair(g("rb1"), g("rb2")),
        wr: avg([g("wr1"), g("wr2"), g("wr3")]),
        te: pair(g("te1"), g("te2")),
      };
      d.overallPassBlock = avg((d.ol || []).map(x => x[2]));
      d.overallRunBlock = avg([...(d.ol || []).map(x => x[3]), ...(d.teRun || []).map(x => x[1])]);
    }
    const qb = percentiles(t => depth[t].qb?.[1]),
      weapons = percentiles(t => depth[t].summary.weapons),
      pass = percentiles(t => depth[t].overallPassBlock),
      run = percentiles(t => depth[t].overallRunBlock);
    for (const t of TEAMS) {
      if (finite(qb[t])) {
        env[t].RB.quarterback = qb[t];
        env[t].WR.quarterback = qb[t];
        env[t].TE.quarterback = qb[t];
      }
      if (finite(weapons[t])) env[t].QB.weapons = weapons[t];
      if (finite(pass[t])) env[t].QB.passBlock = pass[t];
      if (finite(run[t])) env[t].RB.runBlock = run[t];
    }
  }
  for (const t of TEAMS) {
    const e = env[t],
      m = manual[t];
    if (m) {
      if (finite(m.quality)) e.QB.quality = Number(m.quality);
      if (finite(m.security)) e.QB.security = Number(m.security);
      if (typeof m.rookiePlaytime === "boolean") e.QB.rookiePlaytime = m.rookiePlaytime;
    }
    e.QB.score = scoreQb(e.QB, weights.QB);
    e.RB.score = scoreRb(e.RB, weights.RB);
    e.WR.score = scorePassCatcher(e.WR, weights.WR);
    e.TE.score = scorePassCatcher(e.TE, weights.TE);
  }
  return { env, depth, matched, total, unmatched };
}

export function mergeWeights(saved: any): ModelWeights {
  return {
    QB: { ...DEFAULT_WEIGHTS.QB, ...saved?.QB },
    RB: { ...DEFAULT_WEIGHTS.RB, ...saved?.RB },
    WR: { ...DEFAULT_WEIGHTS.WR, ...saved?.WR },
    TE: { ...DEFAULT_WEIGHTS.TE, ...saved?.TE },
  };
}
export const capitalAt = (overall: number, pos: Pos) => CAPITAL[pos]?.[overall - 1] ?? 0;
export const roundFor = (n: number) =>
  n <= 32 ? 1 : n <= 64 ? 2 : n <= 100 ? 3 : n <= 135 ? 4 : n <= 176 ? 5 : n <= 220 ? 6 : 7;
/** In January the season that just finished isn't fully graded yet, so the default is the one before it. */
export const latestGradedSeason = (d = new Date()) => (d.getMonth() === 0 ? d.getFullYear() - 2 : d.getFullYear() - 1);
