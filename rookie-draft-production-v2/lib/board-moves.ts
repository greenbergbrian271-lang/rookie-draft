// What moved on the Final Draft Board since an earlier save, and why. Display only, and it never guesses: a reason is
// given only when it was logged or can be worked out from the two boards. No "@/" imports, so the unit test can load it.
import type { GlossaryRows } from "./scouting-formulas";

export type Since = "week" | "month" | "visit";
type Row = Record<string, any>;
export type SavedDay = { day: string; savedAt: string };
export type Edit = {
  playerId: string;
  category: string;
  before: string | null;
  after: string | null;
  at: string;
  auto: boolean;
};
export type Departure = { text: string };

export type Move = { spots: number; tag?: "New" | "Back" };
export type ChangeItem = {
  id: string;
  name: string;
  position: string;
  positionRank: number | null;
  from: number | null;
  to: number | null;
  gradeFrom: number | null;
  gradeTo: number | null;
  why: string[];
  /** False when he is no longer in the site, so his name can't open a card. */
  hasCard: boolean;
};
export type Changes = {
  risers: ChangeItem[];
  fallers: ChangeItem[];
  added: ChangeItem[];
  left: ChangeItem[];
  /** Rank changed, but only because of the players around him. */
  pushed: ChangeItem[];
};

export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const dayText = (day: string) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const atText = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
const SPAN = { week: 7, month: 30 } as const;

/** The save to compare with, or a plain sentence saying why there isn't one yet. `days` is oldest first. */
export function pickBaseline(
  days: SavedDay[],
  since: Since,
  today: string,
  lastVisit: string | null,
): { day: SavedDay | null; message: string | null } {
  if (!days.length)
    return {
      day: null,
      message: "Nothing has been saved for this board yet. The first nightly save runs around 1 AM ET.",
    };
  const first = days[0];
  if (since === "visit") {
    if (!lastVisit)
      return {
        day: null,
        message: "This is your first visit since board history began. Moves show from your next one.",
      };
    const day = days.filter(d => d.savedAt <= lastVisit).at(-1);
    return day
      ? { day, message: null }
      : {
          day: null,
          message: `Your last visit was before the first save (${dayText(first.day)}), so there is nothing to compare yet.`,
        };
  }
  const target = addDays(today, -SPAN[since]),
    day = days.filter(d => d.day <= target).at(-1);
  return day
    ? { day, message: null }
    : {
        day: null,
        message: `Not enough history for a ${since} yet. The first save was ${dayText(first.day)}, so ${since === "week" ? "weekly" : "monthly"} moves start ${dayText(addDays(first.day, SPAN[since]))}.`,
      };
}

const same = (a: unknown, b: unknown) =>
  a == null || b == null ? a == null && b == null : Math.abs(Number(a) - Number(b)) < 0.005;
const two = (v: number | null | undefined) => (v == null ? "none" : Number(v).toFixed(2));
const signed = (v: number) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2);
const trim = (v: number) => String(Math.round(v * 10000) / 10000);

/** Merges the edits to each category into one before → after, and drops any that ended where they started. */
export function mergeEdits(edits: Edit[]): Edit[] {
  const out = new Map<string, Edit>();
  for (const e of [...edits].sort((a, b) => a.at.localeCompare(b.at))) {
    const prev = out.get(e.category);
    out.set(e.category, prev ? { ...e, before: prev.before } : e);
  }
  return [...out.values()].filter(e => (e.before ?? "") !== (e.after ?? ""));
}

// Glossary rows that act on the board itself. Each is explained by the multiplier or handcuff saved with the player.
const BOARD_ROWS = new Set([4, 5, 6, 7, 8, 15, 16, 17, 18, 20]);
/** Names of the grade settings that differ between two glossaries. */
export function glossaryChanges(before: GlossaryRows, after: GlossaryRows): string[] {
  const out: string[] = [];
  for (let row = 2; row <= Math.max(before.length, after.length); row++) {
    if (BOARD_ROWS.has(row)) continue;
    const a = String(before[row - 1]?.[1] ?? ""),
      b = String(after[row - 1]?.[1] ?? "");
    if (a === b) continue;
    // A trait's weight sits on the row under its name.
    const name = [row, row - 1].map(r => String(after[r - 1]?.[0] || before[r - 1]?.[0] || "").trim()).find(Boolean);
    out.push(`${name || "Row " + row} ${a || "none"} → ${b || "none"}`);
  }
  return out;
}

const PARTS = [
  ["scoutingGrade", "Scouting grade"],
  ["productionGrade", "Production grade"],
  ["analyticalGrade", "Analytical grade"],
] as const;

/** Why one player's own board grade changed. Every line is a logged edit or a difference between the two boards. */
export function explain(
  before: Row,
  now: Row,
  context: { edits: Edit[]; glossaryEffect: number | null; glossaryNames: string[] },
): string[] {
  const why: string[] = [];
  const wasBonus = Number(before.handcuffAdjustment || 0),
    isBonus = Number(now.handcuffAdjustment || 0);
  if (!same(wasBonus, isBonus)) {
    const who = (isBonus ? now : before).handcuffPlayers?.join(", ");
    why.push(
      !wasBonus
        ? `Handcuff bonus ${signed(isBonus)} added${who ? ` (${who})` : ""}.`
        : !isBonus
          ? `Handcuff bonus ${signed(wasBonus)} removed${who ? ` (was for ${who})` : ""}.`
          : `Handcuff bonus went ${signed(wasBonus)} → ${signed(isBonus)}.`,
    );
  }
  if (before.multiplier != null && now.multiplier != null && Math.abs(before.multiplier - now.multiplier) > 1e-6)
    why.push(
      `Glossary change: the ${now.position} multiplier went ${trim(before.multiplier)} → ${trim(now.multiplier)}.`,
    );
  if (same(before.sourceGrade, now.sourceGrade)) return why;

  let logged = false;
  if (context.glossaryEffect != null && Math.abs(context.glossaryEffect) >= 0.005) {
    const names = context.glossaryNames,
      shown = names.slice(0, 3).join("; ") + (names.length > 3 ? `; and ${names.length - 3} more` : "");
    why.push(`Glossary change moved his grade ${signed(context.glossaryEffect)}${shown ? ` (${shown})` : ""}.`);
    logged = Math.abs(now.sourceGrade - before.sourceGrade - context.glossaryEffect) < 0.005;
  }
  if (now.gradeSource === "Final" && before.gradeSource !== "Final") {
    why.push(`NFL draft result added${now.draftResult ? `: ${now.draftResult}` : ""}.`);
    logged = true;
  }
  const edits = mergeEdits(context.edits);
  if (edits.length) {
    const line = (e: Edit) =>
      `${e.category.replace(/\?$/, "")} ${e.before ?? "blank"} → ${e.after ?? "blank"} (${atText(e.at)})`;
    const mine = edits.filter(e => !e.auto),
      auto = edits.filter(e => e.auto);
    if (mine.length) why.push("Grade edits: " + mine.map(line).join(", ") + ".");
    if (auto.length) why.push("Updated automatically: " + auto.map(line).join(", ") + ".");
    logged = true;
  }
  const wasFilm = !String(before.scoutingGradeOrigin || "").startsWith("NO_GAMES_"),
    isFilm = !String(now.scoutingGradeOrigin || "").startsWith("NO_GAMES_");
  if (before.scoutingGrade != null && now.scoutingGrade != null && wasFilm !== isFilm) {
    why.push(
      isFilm
        ? "His scouting grade now comes from film, because a game was logged."
        : "His scouting grade is a stand-in from his stats again, because he has no game logged.",
    );
    logged = true;
  }
  if (!logged) {
    const parts = PARTS.filter(([key]) => !same(before[key], now[key])).map(
      ([key, label]) => `${label} went ${two(before[key])} → ${two(now[key])}.`,
    );
    why.push(...parts, "No edit is logged for him.");
  }
  return why;
}

/** Compares the board now with an earlier save of it. */
export function compareBoards(input: {
  now: Row[];
  before: Row[];
  edits?: Edit[];
  /** His grade now, minus what it would be with the earlier glossary. */
  glossaryEffect?: Map<string, number>;
  glossaryNames?: string[];
  departures?: Map<string, Departure & { hasCard: boolean }>;
  /** First saved day each new player appears on, and whether he was saved before the earlier board. */
  arrivals?: Map<string, { firstDay: string | null; earlier: boolean }>;
}): { moves: Record<string, Move>; changes: Changes } {
  const old = new Map(input.before.map(p => [String(p.id), p])),
    current = new Set(input.now.map(p => String(p.id))),
    moves: Record<string, Move> = {},
    changes: Changes = { risers: [], fallers: [], added: [], left: [], pushed: [] };
  const byPlayer = new Map<string, Edit[]>();
  for (const e of input.edits || []) byPlayer.set(e.playerId, [...(byPlayer.get(e.playerId) || []), e]);

  for (const p of input.now) {
    const id = String(p.id),
      was = old.get(id);
    const item: ChangeItem = {
      id,
      name: p.name,
      position: p.position,
      positionRank: p.positionRank ?? null,
      from: was?.overallRank ?? null,
      to: p.overallRank ?? null,
      gradeFrom: was?.boardGrade ?? null,
      gradeTo: p.boardGrade ?? null,
      why: [],
      hasCard: true,
    };
    if (!was) {
      const seen = input.arrivals?.get(id);
      moves[id] = { spots: 0, tag: seen?.earlier ? "Back" : "New" };
      item.why = [
        seen?.earlier
          ? "Back on the board after being off it."
          : seen?.firstDay
            ? `First saved on the board ${dayText(seen.firstDay)}.`
            : "Added since the last nightly save.",
      ];
      if (item.to == null) item.why.push("Not ranked yet: his scouting is incomplete.");
      changes.added.push(item);
      continue;
    }
    if (item.from == null && item.to == null) continue;
    const why = () =>
      explain(was, p, {
        edits: byPlayer.get(id) || [],
        glossaryEffect: input.glossaryEffect?.get(id) ?? null,
        glossaryNames: input.glossaryNames || [],
      });
    if (item.from == null) {
      item.why = ["Ranked now. He had no grade in the earlier save.", ...why()];
      changes.added.push(item);
      continue;
    }
    if (item.to == null) {
      item.why = ["No longer ranked: his grade is incomplete.", ...why()];
      changes.left.push(item);
      continue;
    }
    const spots = item.from - item.to;
    if (!spots) continue;
    // An arrow means he moved on his own grade. If his grade went the other way, or not at all, others moved him.
    const gain = Number(p.boardGrade) - Number(was.boardGrade);
    if (Math.abs(gain) >= 0.005 && Math.sign(gain) === Math.sign(spots)) {
      moves[id] = { spots };
      item.why = why();
      (spots > 0 ? changes.risers : changes.fallers).push(item);
    } else {
      changes.pushed.push(item);
    }
  }
  for (const p of input.before) {
    const id = String(p.id);
    if (current.has(id)) continue;
    const gone = input.departures?.get(id);
    changes.left.push({
      id,
      name: p.name,
      position: p.position,
      positionRank: p.positionRank ?? null,
      from: p.overallRank ?? null,
      to: null,
      gradeFrom: p.boardGrade ?? null,
      gradeTo: null,
      why: [gone?.text || "No longer on this board. Nothing is logged about why."],
      hasCard: gone?.hasCard ?? false,
    });
  }
  const size = (x: ChangeItem) => Math.abs((x.from ?? 0) - (x.to ?? 0));
  changes.risers.sort((a, b) => size(b) - size(a) || a.to! - b.to!);
  changes.fallers.sort((a, b) => size(b) - size(a) || a.to! - b.to!);
  changes.added.sort((a, b) => (a.to ?? 9999) - (b.to ?? 9999));
  changes.left.sort((a, b) => (a.from ?? 9999) - (b.from ?? 9999));
  return { moves, changes };
}

/** One arrow up to 4 spots, two for 5 to 9, three for 10 or more. */
export const arrowCount = (spots: number) => (Math.abs(spots) >= 10 ? 3 : Math.abs(spots) >= 5 ? 2 : 1);

/** True when two glossaries differ in any setting that feeds a player's grade. */
export const gradesDiffer = (a: GlossaryRows, b: GlossaryRows) => glossaryChanges(a, b).length > 0;
