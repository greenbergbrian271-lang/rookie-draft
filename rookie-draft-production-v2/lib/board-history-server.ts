// Feeds the real Final Draft Boards to lib/board-history.ts, through the same routes the page uses, so the saved
// ranks are the ranks on screen.
import { GET as getBoard } from "@/app/api/final-board/live/route";
import { GET as getRosters } from "@/app/api/dynasty-rosters/route";
import { getIntegrations } from "@/lib/integrations";
import { loadScoutingGlossary } from "@/lib/scouting-glossary-store";
import { ensureTursoSchema, rows } from "@/lib/turso";
import { LEAGUE_SHORT_LABELS } from "@/lib/final-board";
import {
  arrivals,
  historyDay,
  historyDays,
  readVisit,
  saveBoardHistory,
  savedBoard,
  type BoardSource,
} from "@/lib/board-history";
import {
  compareBoards,
  dayText,
  glossaryChanges,
  pickBaseline,
  type Departure,
  type Edit,
  type Since,
} from "@/lib/board-moves";
import { FILM, loadBoardGradeRows } from "@/lib/scouting-board-grades";

async function body(res: Response) {
  const j = await res.json();
  if (!res.ok) throw new Error(j?.detail || j?.error || "HTTP " + res.status);
  return j;
}

/** Why a league's saved roster can't be used, or null. The live board would quietly drop its handcuff bonuses. */
function rosterProblem(roster: any): string | null {
  if (!roster) return "its Sleeper roster is missing";
  if (roster.source !== "Sleeper") return "its roster is the old Google Sheet copy; refresh Sleeper on Dynasty Rosters";
  if (!roster.players?.length || !roster.startingCoverage?.length)
    return "its Sleeper roster is empty; refresh Sleeper on Dynasty Rosters";
  return null;
}

async function liveBoard(view: string, draftClass: number): Promise<Record<string, any>[]> {
  const url = `http://internal/api/final-board/live?view=${encodeURIComponent(view)}&draftClass=${draftClass}`;
  return (await body(await getBoard(new Request(url)))).rows;
}

export async function activeDraftClass(c: any): Promise<number> {
  const r = rows(await c.execute("select value from settings where key='active_draft_class'"))[0],
    draftClass = Number(r?.value);
  if (!Number.isInteger(draftClass) || draftClass < 2027) throw new Error("The active draft class is not set");
  return draftClass;
}

export async function saveAllBoards(confirm?: Record<string, number>) {
  const c = await ensureTursoSchema(),
    draftClass = await activeDraftClass(c);
  const [integrations, glossary, rosterData] = await Promise.all([
    getIntegrations(),
    loadScoutingGlossary(c),
    getRosters()
      .then(body)
      .catch(() => null),
  ]);
  const load = (view: string) => () => liveBoard(view, draftClass);
  const boards: BoardSource[] = [
    { key: "base", label: "Base", tePremium: false, load: load("base") },
    { key: "tep", label: "TE Premium", tePremium: true, load: load("tep") },
    ...integrations.sleeper.leagues
      .filter(l => l.enabled !== false)
      .map(l => {
        const roster = rosterData?.rosters?.find((r: any) => r.key === l.key);
        return {
          key: "league:" + l.key,
          label: LEAGUE_SHORT_LABELS[l.key] || l.name,
          tePremium: Boolean(l.tePremium),
          load: load("league:" + l.key),
          rosterProblem: rosterProblem(roster),
          rosterPlayers: roster?.players?.length ?? 0,
        };
      }),
  ];
  const run = await saveBoardHistory(c, { draftClass, boards, glossary, confirm });
  return { ...run, rostersFrom: (rosterData?.refreshedAt as string) || null };
}

// Entries that feed a grade. Notes, archetypes and projections don't, so they are never given as a reason.
const GRADE_CATEGORIES = new Set([
  ...Object.values(FILM).flat(),
  "Injury Concerns",
  "Off-Field?",
  "All Star Game?",
  "Combine Invite?",
  "Special Teams?",
  "Special Teams",
  "Early Declare",
  "Early Declare?",
  "Draft Result",
  "Team Score (10)",
  "Draft Capital Score (10)",
  "40 Yard Dash",
  "Career Starts",
  "Career Attempts",
  "Career Max YPG",
]);
const shown = (json: unknown) => {
  try {
    const v = JSON.parse(String(json ?? "null")),
      x = v?.value ?? v?.commentary;
    return x == null || x === "" ? null : String(x);
  } catch {
    return null;
  }
};
async function gradeEdits(c: any, since: string): Promise<Edit[]> {
  return rows(
    await c.execute({
      sql: "select entity_id,summary,before_json,after_json,created_at from audit_log where entity_type='evaluation' and created_at>? order by id",
      args: [since],
    }),
  )
    .map((r: any) => {
      const [playerId, ...rest] = String(r.entity_id || "").split(":");
      return {
        playerId,
        category: rest.join(":"),
        before: shown(r.before_json),
        after: shown(r.after_json),
        at: String(r.created_at),
        auto: /\(from all-star invites\)/.test(String(r.summary)),
      };
    })
    .filter((e: Edit) => GRADE_CATEGORIES.has(e.category));
}

const on = (v: unknown) => {
  const s = String(v ?? ""),
    d = new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z");
  return isNaN(d.getTime())
    ? ""
    : " on " + d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
};
/** What the site recorded about players who are no longer on the board. */
async function departures(c: any, draftClass: number, ids: number[]) {
  const out = new Map<string, Departure & { hasCard: boolean }>();
  if (!ids.length) return out;
  const marks = ids.map(() => "?").join(","),
    get = async (sql: string) => rows(await c.execute({ sql, args: ids })) as any[];
  const [players, moved, archived] = await Promise.all([
    get(`select id,draft_class,scouting_status from players where id in (${marks})`),
    get(
      `select player_id,to_draft_class,moved_at from returning_player_reports where player_id in (${marks}) order by id`,
    ),
    get(
      `select original_player_id as id,reason,archived_at from archived_players where original_player_id in (${marks})`,
    ),
  ]);
  const move = new Map(moved.map(r => [Number(r.player_id), r]));
  for (const a of archived)
    out.set(String(a.id), { text: `Archived${on(a.archived_at)}${a.reason ? ` (${a.reason})` : ""}.`, hasCard: false });
  for (const p of players) {
    const r = move.get(Number(p.id)),
      to = Number(p.draft_class);
    out.set(String(p.id), {
      text:
        to !== draftClass
          ? `Returned to school. Moved to the ${to} class${r && Number(r.to_draft_class) === to ? on(r.moved_at) : ""}.`
          : "Taken off the Scouting tabs, but still in this class.",
      hasCard: true,
    });
  }
  return out;
}

/** What moved on a board, for the page's arrows and "What changed" list. */
export async function boardMoves(view: string, since: Since) {
  const c = await ensureTursoSchema(),
    draftClass = await activeDraftClass(c),
    now = new Date();
  const [days, visit] = await Promise.all([historyDays(c, draftClass, view), since === "visit" ? readVisit(c) : null]);
  const { day, message } = pickBaseline(days, since, easternDay(now), visit?.previous ?? null);
  if (!day) return { draftClass, view, since, from: null, message, moves: {}, changes: null };
  const [before, live] = await Promise.all([savedBoard(c, draftClass, view, day.day), liveBoard(view, draftClass)]);
  if (!before) throw new Error("The save for " + day.day + " could not be read");

  const oldIds = new Set(before.players.map(p => String(p.id))),
    liveIds = new Set(live.map(p => String(p.id)));
  const added = live.filter(p => !oldIds.has(String(p.id))).map(p => Number(p.id)),
    gone = before.players.filter(p => !liveIds.has(String(p.id))).map(p => Number(p.id));
  const glossary = await loadScoutingGlossary(c),
    glossaryNames = before.glossary ? glossaryChanges(before.glossary, glossary) : [];
  const [edits, left, came, underOld] = await Promise.all([
    gradeEdits(c, before.savedAt),
    departures(c, draftClass, gone),
    arrivals(c, draftClass, view, day.day, added),
    // Today's players graded with the earlier glossary: the difference is exactly what the glossary change did.
    glossaryNames.length ? loadBoardGradeRows(c, draftClass, before.glossary) : null,
  ]);
  let glossaryEffect: Map<string, number> | undefined;
  if (underOld) {
    glossaryEffect = new Map();
    const then = new Map(underOld.map((p: any) => [String(p.id), p.finalGrade ?? p.preDraftGrade]));
    for (const p of live) {
      const old = then.get(String(p.id));
      if (old != null && p.sourceGrade != null) glossaryEffect.set(String(p.id), p.sourceGrade - old);
    }
  }
  const result = compareBoards({
    now: live,
    before: before.players,
    edits,
    glossaryEffect,
    glossaryNames,
    departures: left,
    arrivals: came,
  });
  return { draftClass, view, since, from: day.day, message: null, ...result };
}

const easternDay = (now: Date) => historyDay(new Date(now.getTime() + 6 * 3600 * 1000));

/** An earlier board exactly as it was saved, with today's photos. */
export async function boardAsOf(draftClass: number, view: string, day: string) {
  const c = await ensureTursoSchema(),
    saved = await savedBoard(c, draftClass, view, day);
  if (!saved) return null;
  const known = new Map(
    rows(await c.execute("select id,headshot_url from players")).map((p: any) => [String(p.id), p.headshot_url]),
  );
  let last: number | null = null,
    tier: number | null = null;
  const list = saved.players.map(p => {
    const gap = p.tier != null && tier != null && p.tier !== tier && last != null ? last - p.boardGrade : null;
    if (p.boardGrade != null) [last, tier] = [p.boardGrade, p.tier];
    return {
      ...p,
      draft_class: draftClass,
      tierGapBefore: gap,
      headshot_url: known.get(String(p.id)) ?? null,
      hasCard: known.has(String(p.id)),
    };
  });
  return {
    view: { key: view, label: saved.label, tePremium: saved.tePremium, draftClass },
    day,
    label: dayText(day),
    rows: list,
  };
}
