import { glossaryNumber, type GlossaryRows } from "./scouting-formulas";

export type FinalBoardPos = "QB" | "RB" | "WR" | "TE";
export type FinalBoardGradeRow = {
  id: string | number;
  name: string;
  position: FinalBoardPos;
  college?: string;
  draft_class: number;
  scouting_status: string;
  headshot_url?: string;
  scoutingGrade: number | null;
  preDraftGrade: number | null;
  finalGrade: number | null;
  authoritativeGrade: number | null;
  gradeSource: "Pre-Draft" | "Final";
  draftResult?: string | null;
  draftTeam?: string | null;
  scoutingGradeOrigin?: string;
  hasFilmGrade?: boolean;
};
/** Why a player's scouting grade is a stand-in from his stats, or null when it is a real film grade. */
export function provisionalNote(
  row: Pick<FinalBoardGradeRow, "position" | "scoutingGradeOrigin" | "hasFilmGrade">,
): string | null {
  if (!String(row.scoutingGradeOrigin || "").startsWith("NO_GAMES_")) return null;
  const source = row.position === "QB" ? "his Analytical Grade" : "the average of his Production and Analytical Grades";
  return (
    "Scouting grade is " +
    source +
    ", not film. " +
    (row.hasFilmGrade
      ? "Your film grades are in; log a game to use them."
      : "Log a game and enter film grades to replace it.")
  );
}
export type FinalBoardCoverageItem = { slot: string; name: string; team?: string };
type FinalBoardRosterPlayer = { name?: string; position?: string; team?: string; slot?: string };
export type FinalBoardRoster = {
  startingCoverage?: FinalBoardCoverageItem[];
  benchCoverage?: FinalBoardCoverageItem[];
  // used only to name the roster player(s) behind a handcuff bonus
  starters?: FinalBoardRosterPlayer[];
  benchPlayers?: FinalBoardRosterPlayer[];
  players?: FinalBoardRosterPlayer[];
};
export type FinalBoardScoredRow = FinalBoardGradeRow & {
  sourceGrade: number | null;
  multiplier: number;
  handcuffAdjustment: number;
  handcuffPlayers: string[];
  boardGrade: number | null;
  overallRank: number | null;
  positionRank: number | null;
  tier: number | null;
  tierGapBefore: number | null;
};

/** The short league names on the board tabs. */
export const LEAGUE_SHORT_LABELS: Record<string, string> = {
  "one-league": "One League",
  "drew-ross": "D+R",
  "last-man-standing": "Last Man Standing",
  "last-minute-dynasty": "Last Minute",
};

export const FINAL_BOARD_POSITIONS: FinalBoardPos[] = ["QB", "RB", "WR", "TE"];
export const FINAL_BOARD_TIER_GAP = 2.5;
// Tiers larger than this are split at their biggest internal grade drop (repeatedly) so a dense
// middle of the board doesn't collapse into one giant tier. Split pieces keep at least MIN players.
export const FINAL_BOARD_MAX_TIER_SIZE = 10;
export const FINAL_BOARD_MIN_SPLIT_TIER_SIZE = 3;

/** Returns the indexes (into the grade-sorted list) where a new tier starts, excluding 0. */
export function finalBoardTierBreaks(
  grades: number[],
  gap = FINAL_BOARD_TIER_GAP,
  maxSize = FINAL_BOARD_MAX_TIER_SIZE,
  minSize = FINAL_BOARD_MIN_SPLIT_TIER_SIZE,
): number[] {
  const breaks: number[] = [];
  // 1) a drop of `gap`+ points always starts a new tier (the original rule)
  const hard = [0];
  for (let i = 1; i < grades.length; i++) if (grades[i - 1] - grades[i] >= gap) hard.push(i);
  hard.push(grades.length);
  // 2) split oversized tiers at their largest internal drop until every tier fits
  const split = (lo: number, hi: number) => {
    if (hi - lo <= maxSize) return;
    let best = -1,
      bestGap = -Infinity,
      bestCentre = Infinity;
    for (let i = lo + minSize; i <= hi - minSize; i++) {
      const d = grades[i - 1] - grades[i],
        centre = Math.abs(i - (lo + hi) / 2);
      if (d > bestGap + 1e-9 || (Math.abs(d - bestGap) <= 1e-9 && centre < bestCentre)) {
        best = i;
        bestGap = d;
        bestCentre = centre;
      }
    }
    if (best < 0) return;
    split(lo, best);
    breaks.push(best);
    split(best, hi);
  };
  for (let t = 0; t < hard.length - 1; t++) {
    if (t > 0) breaks.push(hard[t]);
    split(hard[t], hard[t + 1]);
  }
  return breaks.sort((a, b) => a - b);
}
const POS_MULTIPLIER_ROW: Record<FinalBoardPos, number> = { QB: 4, RB: 5, WR: 6, TE: 7 };
const HANDCUFF_ROW: Record<FinalBoardPos, number> = { QB: 15, RB: 16, WR: 17, TE: 18 };
const NFL_TEAM_ALIASES: Record<string, string[]> = {
  "49ers": ["49ers", "san francisco 49ers"],
  bears: ["bears", "chicago bears"],
  bengals: ["bengals", "cincinnati bengals"],
  bills: ["bills", "buffalo bills"],
  broncos: ["broncos", "denver broncos"],
  browns: ["browns", "cleveland browns"],
  buccaneers: ["buccaneers", "bucs", "tampa bay buccaneers"],
  cardinals: ["cardinals", "arizona cardinals"],
  chargers: ["chargers", "los angeles chargers"],
  chiefs: ["chiefs", "kansas city chiefs"],
  colts: ["colts", "indianapolis colts"],
  commanders: ["commanders", "washington commanders"],
  cowboys: ["cowboys", "dallas cowboys"],
  dolphins: ["dolphins", "miami dolphins"],
  eagles: ["eagles", "philadelphia eagles"],
  falcons: ["falcons", "atlanta falcons"],
  giants: ["giants", "new york giants"],
  jaguars: ["jaguars", "jacksonville jaguars"],
  jets: ["jets", "new york jets"],
  lions: ["lions", "detroit lions"],
  packers: ["packers", "green bay packers"],
  panthers: ["panthers", "carolina panthers"],
  patriots: ["patriots", "new england patriots"],
  raiders: ["raiders", "las vegas raiders"],
  rams: ["rams", "los angeles rams"],
  ravens: ["ravens", "baltimore ravens"],
  saints: ["saints", "new orleans saints"],
  seahawks: ["seahawks", "seattle seahawks"],
  steelers: ["steelers", "pittsburgh steelers"],
  texans: ["texans", "houston texans"],
  titans: ["titans", "tennessee titans"],
  vikings: ["vikings", "minnesota vikings"],
};
const norm = (v: any) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
function teamKey(value: any) {
  const n = norm(value);
  if (!n) return "";
  for (const [key, aliases] of Object.entries(NFL_TEAM_ALIASES))
    if (
      aliases.some(alias => {
        const a = norm(alias);
        return n === a || n.endsWith(a) || n.includes(a);
      })
    )
      return key;
  return n;
}
/** Names of the roster players whose NFL team triggered a handcuff bonus (starters at the rookie's position, or bench players). */
function handcuffNames(
  roster: FinalBoardRoster | undefined,
  kind: "starter" | "bench",
  position: string | undefined,
  team: string,
): string[] {
  if (!roster || !team) return [];
  const posByName = new Map(
    (roster.players || []).map(p => [String(p.name || ""), String(p.position || "").toUpperCase()]),
  );
  const list = kind === "starter" ? roster.starters || [] : roster.benchPlayers || [];
  const names = list
    .filter(
      p =>
        teamKey(p.team) === team &&
        (!position || (posByName.get(String(p.name || "")) || String(p.slot || "").toUpperCase()) === position),
    )
    .map(p => String(p.name || "").trim())
    .filter(Boolean);
  return [...new Set(names)];
}
function coverageHasTeam(items: FinalBoardCoverageItem[] | undefined, slot: string | undefined, team: string) {
  if (!team) return false;
  return (items || []).some(item => {
    if (slot && norm(item.slot) !== norm(slot)) return false;
    return String(item.name || "")
      .split(",")
      .map(teamKey)
      .filter(Boolean)
      .includes(team);
  });
}

export function buildFinalBoardRows(
  grades: FinalBoardGradeRow[],
  options: { tePremium: boolean },
  activeRoster: FinalBoardRoster | undefined,
  glossary: GlossaryRows | undefined,
): FinalBoardScoredRow[] {
  const provisional = grades.map(row => {
    const sourceGrade = row.finalGrade ?? row.preDraftGrade ?? null;
    const multiplierRow = row.position === "TE" && options.tePremium ? 8 : POS_MULTIPLIER_ROW[row.position];
    const multiplier = glossaryNumber(multiplierRow, glossary);
    const rookieTeam = teamKey(row.draftTeam || row.draftResult || "");
    const positionHit = coverageHasTeam(activeRoster?.startingCoverage, row.position, rookieTeam);
    const benchHit = !positionHit && coverageHasTeam(activeRoster?.benchCoverage, undefined, rookieTeam);
    const handcuffAdjustment = positionHit
      ? glossaryNumber(HANDCUFF_ROW[row.position], glossary)
      : benchHit
        ? glossaryNumber(20, glossary)
        : 0;
    const handcuffPlayers = positionHit
      ? handcuffNames(activeRoster, "starter", row.position, rookieTeam)
      : benchHit
        ? handcuffNames(activeRoster, "bench", undefined, rookieTeam)
        : [];
    const boardGrade = sourceGrade == null ? null : sourceGrade * multiplier + handcuffAdjustment;
    return {
      ...row,
      sourceGrade,
      multiplier,
      handcuffAdjustment,
      handcuffPlayers,
      boardGrade,
      overallRank: null,
      positionRank: null,
      tier: null,
      tierGapBefore: null,
    };
  });
  const positionRanks = new Map<string, number>();
  for (const pos of FINAL_BOARD_POSITIONS) {
    provisional
      .filter(x => x.position === pos && x.boardGrade != null)
      .sort((a, b) => (b.boardGrade ?? -Infinity) - (a.boardGrade ?? -Infinity) || a.name.localeCompare(b.name))
      .forEach((row, index) => positionRanks.set(String(row.id), index + 1));
  }
  const sorted = [...provisional].sort((a, b) => {
    if (a.boardGrade == null && b.boardGrade == null)
      return a.position.localeCompare(b.position) || a.name.localeCompare(b.name);
    if (a.boardGrade == null) return 1;
    if (b.boardGrade == null) return -1;
    return b.boardGrade - a.boardGrade || a.position.localeCompare(b.position) || a.name.localeCompare(b.name);
  });
  const graded = sorted.filter(row => row.boardGrade != null).map(row => row.boardGrade as number);
  const breaks = new Set(finalBoardTierBreaks(graded));
  let rank = 0,
    tier = 1,
    previousGrade: number | null = null;
  return sorted.map(row => {
    const overallRank = row.boardGrade == null ? null : ++rank;
    let rowTier: number | null = null,
      tierGapBefore: number | null = null;
    if (row.boardGrade != null) {
      if (previousGrade != null && breaks.has(rank - 1)) {
        tier++;
        tierGapBefore = previousGrade - row.boardGrade;
      }
      rowTier = tier;
      previousGrade = row.boardGrade;
    }
    return {
      ...row,
      overallRank,
      positionRank: positionRanks.get(String(row.id)) ?? null,
      tier: rowTier,
      tierGapBefore,
    };
  });
}
