// Season simulation: plays out the rest of a Sleeper league's regular season and playoffs many times and counts outcomes.
// Pure (no fetching, no React) so it can be unit tested and used on both the server and the client.
//
// Scoring model: each team's weekly score is drawn from a normal distribution built from its own completed weeks this
// season, pulled a little toward the league average early on (so two good weeks don't look like a juggernaut).
// The week in progress uses Sleeper's live projection for that team's starters (actual points for games already played),
// with less spread the more of the week is already in. Weeks that are already scored use the real scores.

import { NISKAYUNA_FINAL_BONUS, winBoost } from "./in-season";

export type SimTeam = {
  rosterId: string;
  name: string;
  wins: number;
  losses: number;
  ties: number;
  /** Points for so far (regular season). */
  pf: number;
  /** Season-form scoring model for weeks not yet played. */
  mean: number;
  sd: number;
};

/** A remaining regular-season head-to-head game. */
export type SimGame = { week: number; a: string; b: string };

export type PlayoffSpec =
  /** Single-elimination bracket, Sleeper style. roundWeeks[i] = NFL weeks in round i (1 or 2). */
  | {
      kind: "standard";
      teams: number;
      startWeek: number;
      roundWeeks: number[];
      /** Sleeper "re-seed": after each round the best seed left plays the worst seed left. */ reseed?: boolean;
    }
  /** Niskayuna custom 8-team format (rules are in the simulation below). */
  | { kind: "niskayuna"; startWeek: number };

export type SimInput = {
  teams: SimTeam[];
  /** Regular-season games not yet scored (including the week in progress). */
  games: SimGame[];
  /** Weeks of the regular season still to be scored, in order. */
  remainingWeeks: number[];
  /** Real weekly scores for weeks already scored (used for playoff weeks that are done). week -> rosterId -> points. */
  actual: Record<number, Record<string, number>>;
  /** Live distribution for the week in progress. */
  current: { week: number; mean: Record<string, number>; sd: Record<string, number> } | null;
  /** League plays every team against the weekly median as an extra game. */
  medianGame: boolean;
  playoffs: PlayoffSpec | null;
  /** Official final seeds (roster ids, seed 1 first) when the regular season is over; otherwise seeds come from record, then points for. */
  seeds?: string[] | null;
  /** Count next year's rookie draft slots: reverse final regular-season standings (win %, then points for). */
  draftOrder: boolean;
  runs: number;
  seed: number;
};

export type TeamOdds = {
  rosterId: string;
  name: string;
  playoffs: number;
  /** Standard bracket: first-round bye. Niskayuna: top-4 (double-elimination) seed. */
  bye: number;
  final: number;
  title: number;
  /** seedDist[i] = chance of finishing the regular season (i + 1)th. */
  seedDist: number[];
  /** draftSlotDist[i] = chance of picking (i + 1)th in every round of next year's rookie draft (before trades). */
  draftSlotDist: number[] | null;
  expectedWins: number;
  /** Playoff / bye odds if this team wins or loses its next game (null when it has no game left). */
  ifWin: { playoffs: number; bye: number } | null;
  ifLose: { playoffs: number; bye: number } | null;
};

export type BracketGame = {
  id: string;
  /** 0 = first playoff round. */
  round: number;
  /** NFL weeks the game covers. */
  weeks: number[];
  title: string;
  /** bye = no opponent; bonus = both teams already advanced; pool = more than two teams, top score wins; bowl = outside the title bracket. */
  kind: "game" | "bye" | "bonus" | "pool" | "bowl";
  /** Every team that can be in the game. reach = chance to be in it; win = chance to be in it and win it. side 0 is listed first. */
  teams: { rosterId: string; side: 0 | 1; reach: number; win: number }[];
  /** Possible pairings, most likely first. p = chance the pairing happens; aWin = a's chance to win if it does. */
  pairs: { a: string; b: string; p: number; aWin: number }[];
};

export type SimResult = { runs: number; teams: TeamOdds[]; games: BracketGame[] };

/* ---------- random numbers (seeded so the same inputs give the same odds on every refresh) ---------- */

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSampler(rand: () => number) {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const v = spare;
      spare = null;
      return v;
    }
    let u = 0,
      v = 0;
    while (u <= Number.EPSILON) u = rand();
    v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

/** Small stable hash for seeding from inputs. */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/* ---------- scoring model ---------- */

/** How many league-average weeks each team's own average is blended with (shrinks small samples toward the league). */
export const SHRINK_WEEKS = 3;

/**
 * Builds each team's mean and spread from its completed weekly scores. Teams with few weeks lean on the league average and
 * the league-wide spread. Returns null values only when no team has a scored week.
 */
export function scoringModel(
  weekly: Record<string, number[]>,
): { mean: Record<string, number>; sd: Record<string, number>; leagueMean: number; leagueSd: number } | null {
  const all = Object.values(weekly)
    .flat()
    .filter(v => v > 0);
  if (!all.length) return null;
  const leagueMean = all.reduce((a, b) => a + b, 0) / all.length;
  // League spread = typical week-to-week swing around each team's own average (not the gap between teams).
  let ss = 0,
    n = 0;
  for (const scores of Object.values(weekly)) {
    const s = scores.filter(v => v > 0);
    if (s.length < 2) continue;
    const m = s.reduce((a, b) => a + b, 0) / s.length;
    for (const v of s) {
      ss += (v - m) ** 2;
      n++;
    }
  }
  const leagueSd = n > 1 ? Math.sqrt(ss / (n - 1)) : Math.max(15, leagueMean * 0.2);
  const mean: Record<string, number> = {},
    sd: Record<string, number> = {};
  for (const [id, scores] of Object.entries(weekly)) {
    const s = scores.filter(v => v > 0),
      k = s.length;
    const avg = k ? s.reduce((a, b) => a + b, 0) / k : leagueMean;
    mean[id] = (k * avg + SHRINK_WEEKS * leagueMean) / (k + SHRINK_WEEKS);
    const own = k > 1 ? s.reduce((a, b) => a + (b - avg) ** 2, 0) / (k - 1) : leagueSd ** 2;
    sd[id] = Math.sqrt(
      ((k - 1 > 0 ? k - 1 : 0) * own + SHRINK_WEEKS * leagueSd ** 2) / (Math.max(0, k - 1) + SHRINK_WEEKS),
    );
  }
  return { mean, sd, leagueMean, leagueSd };
}

/* ---------- brackets ---------- */

/** Standard bracket order for a power-of-two size, e.g. 8 -> [1,8,4,5,2,7,3,6]. Seeds above the field are byes. */
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap(s => [s, n + 1 - s]);
  }
  return order;
}

/** NFL weeks in each playoff round from Sleeper's playoff_round_type (0 = one week each, 1 = two-week final, 2 = two weeks each). */
export function roundWeeksFor(playoffTeams: number, roundType: number): number[] {
  const rounds = playoffTeams >= 2 ? Math.ceil(Math.log2(playoffTeams)) : 0;
  return Array.from({ length: rounds }, (_, i) => (roundType === 2 ? 2 : roundType === 1 && i === rounds - 1 ? 2 : 1));
}

/* ---------- formatting ---------- */

/** Odds as a percent with one decimal (e.g. 1.3%). Tiny-but-possible outcomes show as <0.1% / >99.9% rather than 0.0% / 100.0%. */
export function formatOdds(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return "—";
  if (p <= 0) return "0.0%";
  if (p >= 1) return "100.0%";
  const pct = p * 100;
  if (pct < 0.05) return "<0.1%";
  if (pct >= 99.95) return ">99.9%";
  return pct.toFixed(1) + "%";
}

/** "Championship", "Semifinals", "Quarterfinals", then "Round n" counting from the end of the bracket. */
export function roundName(round: number, rounds: number): string {
  return ["Championship", "Semifinals", "Quarterfinals"][rounds - 1 - round] || `Round ${round + 1}`;
}

/** Counts who reaches each bracket game, who wins it and every pairing, across all runs. */
class BracketCounter {
  private games = new Map<
    string,
    Omit<BracketGame, "teams" | "pairs"> & {
      reach: [Float64Array, Float64Array];
      win: Float64Array;
      met: Float64Array;
      beat: Float64Array;
    }
  >();
  private n: number;
  constructor(n: number) {
    this.n = n;
  }
  private get(id: string, round: number, weeks: number[], title: string, kind: BracketGame["kind"]) {
    let g = this.games.get(id);
    if (!g) {
      const n = this.n;
      g = {
        id,
        round,
        weeks,
        title,
        kind,
        reach: [new Float64Array(n), new Float64Array(n)],
        win: new Float64Array(n),
        met: new Float64Array(n * n),
        beat: new Float64Array(n * n),
      };
      this.games.set(id, g);
    }
    return g;
  }
  duel(
    id: string,
    round: number,
    weeks: number[],
    title: string,
    kind: BracketGame["kind"],
    a: number,
    b: number,
    aWon: boolean,
  ) {
    const g = this.get(id, round, weeks, title, kind),
      k = a * this.n + b;
    g.reach[0][a]++;
    g.reach[1][b]++;
    g.win[aWon ? a : b]++;
    g.met[k]++;
    if (aWon) g.beat[k]++;
  }
  solo(
    id: string,
    round: number,
    weeks: number[],
    title: string,
    kind: BracketGame["kind"],
    teams: number[],
    winner: number,
  ) {
    const g = this.get(id, round, weeks, title, kind);
    for (const i of teams) g.reach[0][i]++;
    g.win[winner]++;
  }
  result(runs: number, ids: string[]): BracketGame[] {
    const n = this.n;
    return [...this.games.values()]
      .sort((a, b) => a.round - b.round)
      .map(({ reach, win, met, beat, ...g }) => {
        const teams: BracketGame["teams"] = [];
        for (const side of [0, 1] as const) {
          const list: BracketGame["teams"] = [];
          for (let i = 0; i < n; i++)
            if (reach[side][i]) {
              // A team can land on either side of a game before seeds are set, so split its wins by side.
              let won = win[i];
              if (reach[0][i] && reach[1][i]) {
                won = 0;
                for (let j = 0; j < n; j++) won += side === 0 ? beat[i * n + j] : met[j * n + i] - beat[j * n + i];
              }
              list.push({ rosterId: ids[i], side, reach: reach[side][i] / runs, win: won / runs });
            }
          teams.push(...list.sort((a, b) => b.reach - a.reach || b.win - a.win));
        }
        const pairs: BracketGame["pairs"] = [];
        for (let k = 0; k < n * n; k++)
          if (met[k])
            pairs.push({ a: ids[Math.floor(k / n)], b: ids[k % n], p: met[k] / runs, aWin: beat[k] / met[k] });
        return { ...g, teams, pairs: pairs.sort((a, b) => b.p - a.p) };
      });
  }
}

/* ---------- the simulation ---------- */

export function simulateSeason(input: SimInput): SimResult {
  const teams = input.teams;
  const N = teams.length;
  const idx = new Map(teams.map((t, i) => [t.rosterId, i]));
  const rand = mulberry32(input.seed || 1);
  const gauss = normalSampler(rand);
  const runs = Math.max(1, Math.floor(input.runs));
  const spec = input.playoffs;
  const field = spec ? (spec.kind === "niskayuna" ? 8 : Math.min(spec.teams, N)) : 0;
  const byes =
    spec?.kind === "standard"
      ? Math.max(0, 2 ** Math.ceil(Math.log2(Math.max(2, field))) - field)
      : spec?.kind === "niskayuna"
        ? 4
        : 0;

  const seedCount = Array.from({ length: N }, () => new Float64Array(N));
  const slotCount = input.draftOrder ? Array.from({ length: N }, () => new Float64Array(N)) : null;
  const playoffs = new Float64Array(N),
    bye = new Float64Array(N),
    final = new Float64Array(N),
    title = new Float64Array(N),
    winsSum = new Float64Array(N);
  const curWeek = input.current?.week ?? null;
  // "If you win / lose" odds are for the next week to be decided (the week in progress, or the next unplayed week).
  const condWeek = curWeek ?? input.remainingWeeks[0] ?? null;
  const curGames = input.games.filter(g => g.week === condWeek);
  const gameOf = new Map<number, number>(); // team index -> index into curGames
  curGames.forEach((g, gi) => {
    const a = idx.get(g.a),
      b = idx.get(g.b);
    if (a != null) gameOf.set(a, gi);
    if (b != null) gameOf.set(b, gi);
  });
  const cond = {
    winN: new Float64Array(N),
    winPo: new Float64Array(N),
    winBye: new Float64Array(N),
    loseN: new Float64Array(N),
    losePo: new Float64Array(N),
    loseBye: new Float64Array(N),
  };

  const gamesByWeek = new Map<number, SimGame[]>();
  for (const g of input.games) (gamesByWeek.get(g.week) || gamesByWeek.set(g.week, []).get(g.week)!).push(g);

  const score = (i: number, week: number): number => {
    const id = teams[i].rosterId;
    const real = input.actual[week]?.[id];
    if (real != null) return real;
    if (curWeek === week && input.current) {
      const m = input.current.mean[id],
        s = input.current.sd[id];
      if (m != null) return Math.max(0, m + (s || 0) * gauss());
    }
    return Math.max(0, teams[i].mean + teams[i].sd * gauss());
  };

  const w = new Float64Array(N),
    l = new Float64Array(N),
    t = new Float64Array(N),
    pf = new Float64Array(N),
    wk = new Float64Array(N);
  const order = Array.from({ length: N }, (_, i) => i);
  const bracket = new BracketCounter(N);
  const seedOf = new Int32Array(N);
  const curWon = new Int8Array(N); // 1 won, -1 lost, 0 no game, for the week in progress

  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < N; i++) {
      w[i] = teams[i].wins;
      l[i] = teams[i].losses;
      t[i] = teams[i].ties;
      pf[i] = teams[i].pf;
      curWon[i] = 0;
    }
    for (const week of input.remainingWeeks) {
      for (let i = 0; i < N; i++) {
        wk[i] = score(i, week);
        pf[i] += wk[i];
      }
      for (const g of gamesByWeek.get(week) || []) {
        const a = idx.get(g.a),
          b = idx.get(g.b);
        if (a == null || b == null) continue;
        if (wk[a] > wk[b]) {
          w[a]++;
          l[b]++;
          if (week === condWeek) {
            curWon[a] = 1;
            curWon[b] = -1;
          }
        } else if (wk[b] > wk[a]) {
          w[b]++;
          l[a]++;
          if (week === condWeek) {
            curWon[b] = 1;
            curWon[a] = -1;
          }
        } else {
          t[a]++;
          t[b]++;
        }
      }
      if (input.medianGame) {
        const sorted = wk.slice().sort();
        const med = N % 2 ? sorted[(N - 1) / 2] : (sorted[N / 2 - 1] + sorted[N / 2]) / 2;
        for (let i = 0; i < N; i++) {
          if (wk[i] > med) w[i]++;
          else if (wk[i] < med) l[i]++;
          else t[i]++;
        }
      }
    }
    const pct = (i: number) => {
      const g = w[i] + l[i] + t[i];
      return g ? (w[i] + t[i] / 2) / g : 0;
    };
    order.sort((a, b) => pct(b) - pct(a) || pf[b] - pf[a] || (teams[a].rosterId < teams[b].rosterId ? -1 : 1));
    if (input.seeds)
      input.seeds.forEach((id, r) => {
        order[r] = idx.get(id)!;
      });
    for (let r = 0; r < N; r++) {
      const i = order[r];
      seedCount[i][r]++;
      winsSum[i] += w[i] + t[i] / 2;
      if (slotCount) slotCount[i][N - 1 - r]++;
      const inPo = r < field,
        hasBye = r < byes && inPo;
      if (inPo) playoffs[i]++;
      if (hasBye) bye[i]++;
      if (curWon[i] === 1) {
        cond.winN[i]++;
        if (inPo) cond.winPo[i]++;
        if (hasBye) cond.winBye[i]++;
      } else if (curWon[i] === -1) {
        cond.loseN[i]++;
        if (inPo) cond.losePo[i]++;
        if (hasBye) cond.loseBye[i]++;
      }
    }
    if (!spec || field < 2) continue;
    for (let r = 0; r < N; r++) seedOf[order[r]] = r + 1;

    if (spec.kind === "standard") {
      const size = 2 ** Math.ceil(Math.log2(field));
      let alive: (number | null)[] = bracketOrder(size).map(s => (s <= field ? order[s - 1] : null));
      let week = spec.startWeek;
      const rounds = Math.log2(size);
      for (let round = 0; alive.length > 1; round++) {
        const weeks = spec.roundWeeks[round] || 1;
        const played = Array.from({ length: weeks }, (_, x) => week + x),
          name = roundName(round, rounds);
        const next: (number | null)[] = [];
        for (let k = 0; k < alive.length; k += 2) {
          const a = alive[k],
            b = alive[k + 1],
            id = `r${round}g${k / 2}`;
          if (a == null || b == null) {
            const through = a ?? b;
            if (through != null) bracket.solo(id, round, played, name, "bye", [through], through);
            next.push(through);
            continue;
          }
          let sa = 0,
            sb = 0;
          for (let x = 0; x < weeks; x++) {
            sa += score(a, week + x);
            sb += score(b, week + x);
          }
          bracket.duel(id, round, played, name, "game", a, b, sa >= sb);
          next.push(sa >= sb ? a : b);
        }
        if (next.length === 2) {
          if (next[0] != null) final[next[0]]++;
          if (next[1] != null) final[next[1]]++;
        }
        alive = next;
        if (spec.reseed && alive.length > 2) {
          const left = (alive.filter(i => i != null) as number[]).sort((x, y) => seedOf[x] - seedOf[y]);
          alive = left.slice(0, left.length / 2).flatMap((i, k) => [i, left[left.length - 1 - k]]);
        }
        week += weeks;
      }
      if (alive[0] != null) title[alive[0]]++;
    } else {
      // Niskayuna: 1v4, 2v3 (winners to the final, losers to Round 2); 5v8, 6v7 (winners to Round 2).
      // Round 2: the upper winners play each other for +5 in the final; loser 1v4 plays winner 5v8, loser 2v3 plays winner 6v7.
      // Head-to-head games add the difference in regular-season wins to the team with more wins. Final: top scorer wins.
      const s = (n: number) => order[n - 1];
      const w1 = spec.startWeek,
        w2 = w1 + 1,
        w3 = w1 + 2;
      const wins = (i: number) => w[i] + t[i] / 2;
      const duel = (id: string, title: string, kind: BracketGame["kind"], a: number, b: number, week: number) => {
        const sa = score(a, week) + winBoost(wins(a), wins(b)),
          sb = score(b, week) + winBoost(wins(b), wins(a));
        bracket.duel(id, week - w1, [week], title, kind, a, b, sa >= sb);
        return sa >= sb ? [a, b] : [b, a];
      };
      if (N < 8) continue;
      const [u1, d1] = duel("u1", "Upper bracket", "game", s(1), s(4), w1),
        [u2, d2] = duel("u2", "Upper bracket", "game", s(2), s(3), w1),
        [l1] = duel("l1", "Lower bracket", "game", s(5), s(8), w1),
        [l2] = duel("l2", "Lower bracket", "game", s(6), s(7), w1);
      const [bonusTeam] = duel("bonus", "Bonus game", "bonus", u1, u2, w2);
      const [c1] = duel("c1", "Last chance", "game", d1, l1, w2),
        [c2] = duel("c2", "Last chance", "game", d2, l2, w2);
      const finalists = [u1, u2, c1, c2];
      for (const f of finalists) final[f]++;
      const champ = finalists
        .map(i => ({ i, p: score(i, w3) + (i === bonusTeam ? NISKAYUNA_FINAL_BONUS : 0) }))
        .sort((a, b) => b.p - a.p)[0].i;
      title[champ]++;
      bracket.solo("final", 2, [w3], "Final", "pool", finalists, champ);
      if (N >= 10) {
        const total = (i: number) => score(i, w1) + score(i, w2) + score(i, w3);
        const a = s(9),
          b = s(10);
        bracket.duel("bowl", 2, [w1, w2, w3], "Handelbowl", "bowl", a, b, total(a) >= total(b));
      }
    }
  }

  return {
    runs,
    games: bracket.result(
      runs,
      teams.map(team => team.rosterId),
    ),
    teams: teams.map((team, i) => ({
      rosterId: team.rosterId,
      name: team.name,
      playoffs: playoffs[i] / runs,
      bye: bye[i] / runs,
      final: final[i] / runs,
      title: title[i] / runs,
      seedDist: Array.from(seedCount[i], c => c / runs),
      draftSlotDist: slotCount ? Array.from(slotCount[i], c => c / runs) : null,
      expectedWins: winsSum[i] / runs,
      ifWin:
        gameOf.has(i) && cond.winN[i]
          ? { playoffs: cond.winPo[i] / cond.winN[i], bye: cond.winBye[i] / cond.winN[i] }
          : null,
      ifLose:
        gameOf.has(i) && cond.loseN[i]
          ? { playoffs: cond.losePo[i] / cond.loseN[i], bye: cond.loseBye[i] / cond.loseN[i] }
          : null,
    })),
  };
}

/** Most likely value in a distribution (1-based) and its chance. */
export function mostLikely(dist: number[] | null | undefined): { n: number; p: number } | null {
  if (!dist || !dist.length) return null;
  let best = 0;
  for (let i = 1; i < dist.length; i++) if (dist[i] > dist[best]) best = i;
  return { n: best + 1, p: dist[best] };
}
