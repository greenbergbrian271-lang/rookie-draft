// Board history: one saved copy of each Final Draft Board per day, for the active draft class.
// Display only: nothing here feeds grades or ranks. No "@/" imports, so the unit test can load this file directly;
// lib/board-history-server.ts passes in the real boards.
import { createHash } from "node:crypto";

type Db = { execute: (s: any) => Promise<any>; batch: (s: any[], mode?: any) => Promise<any> };
const rowsOf = (r: any) => (r.rows || []).map((x: any) => ({ ...x })) as Record<string, any>[];

/** What is kept for each player. The order is stored with every save, so fields can be added later. */
export const HISTORY_FIELDS = [
  "id",
  "name",
  "position",
  "college",
  "overallRank",
  "positionRank",
  "tier",
  "boardGrade",
  // Everything below explains a move: his own grades, the glossary multiplier, or a handcuff bonus.
  "sourceGrade",
  "gradeSource",
  "scoutingGrade",
  "productionGrade",
  "analyticalGrade",
  "preDraftGrade",
  "multiplier",
  "handcuffAdjustment",
  "handcuffPlayers",
  "gamesWatched",
  "scoutingGradeOrigin",
  "draftTeam",
] as const;

export type BoardSource = {
  key: string;
  label: string;
  tePremium: boolean;
  /** The finished board, in order. Throws if it can't be built. */
  load: () => Promise<Record<string, any>[]>;
  /** League boards only: a reason the league's saved roster can't be trusted, or null. */
  rosterProblem?: string | null;
  rosterPlayers?: number;
};
export type BoardResult = {
  key: string;
  label: string;
  saved: boolean;
  players: number;
  graded: number;
  reason?: string;
  /** True when the only problem is that the board shrank, which Brian can confirm is right. */
  canConfirm?: boolean;
};
export type HistoryRun = { at: string; day: string; draftClass: number; ok: boolean; boards: BoardResult[] };

const LAST_RUN_KEY = "board_history_last_run";
/** More than this share gone since the last save looks like a fault, not a real change. */
export const MAX_DROP = 0.15;
const MIN_DROP = 3;
const DAY_STARTS = 6; // Eastern hour. A save before this belongs to the day that just ended.

const TABLES = [
  `create table if not exists board_history(draft_class integer not null,board_key text not null,day text not null,saved_at text not null,label text not null,te_premium integer not null default 0,player_count integer not null,graded_count integer not null,roster_players integer,glossary_hash text,players text not null,primary key(draft_class,board_key,day))`,
  `create table if not exists board_history_glossary(hash text primary key,first_day text not null,cells text not null)`,
];

/** The Eastern calendar day a save counts for: 1 AM on Jan 3 is the end of Jan 2. */
export function historyDay(now = new Date()): string {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map(p => [p.type, p.value]),
  );
  const day = new Date(Date.UTC(Number(part.year), Number(part.month) - 1, Number(part.day)));
  if (Number(part.hour) < DAY_STARTS) day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

const round = (v: unknown) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : (v ?? null));
export const packPlayers = (board: Record<string, any>[]) =>
  JSON.stringify({ f: HISTORY_FIELDS, r: board.map(p => HISTORY_FIELDS.map(f => round(p[f]))) });
export function unpackPlayers(text: string): Record<string, any>[] {
  const { f, r } = JSON.parse(text) as { f: string[]; r: any[][] };
  return r.map(row => Object.fromEntries(f.map((k, i) => [k, row[i]])));
}

const shrank = (before: number, after: number) => before - after >= MIN_DROP && (before - after) / before > MAX_DROP;

const isMissingTable = (e: unknown) => /no such table/i.test(String(e instanceof Error ? e.message : e));

/**
 * Saves every board for the day. A board that fails its checks is left out and reported; the others are still saved,
 * and an earlier good save for the same day is kept. Running again on the same day replaces that day's save.
 * `confirm` maps a board key to the graded-player count Brian confirmed is right.
 */
export async function saveBoardHistory(
  c: Db,
  input: {
    draftClass: number;
    boards: BoardSource[];
    /** The Scouting Glossary in use, so a later change to a weight can be named. */
    glossary: unknown;
    now?: Date;
    confirm?: Record<string, number>;
  },
): Promise<HistoryRun> {
  const { draftClass, boards, confirm = {} } = input,
    now = input.now ?? new Date(),
    day = historyDay(now),
    at = now.toISOString();
  if (!boards.length) throw new Error("No boards to save");
  for (const sql of TABLES) await c.execute(sql);

  const cells = JSON.stringify(input.glossary ?? null),
    hash = createHash("sha256").update(cells).digest("hex").slice(0, 16);

  const results: BoardResult[] = [],
    writes: any[] = [];
  for (const b of boards) {
    const result: BoardResult = { key: b.key, label: b.label, saved: false, players: 0, graded: 0 };
    results.push(result);
    try {
      const board = await b.load();
      if (!Array.isArray(board)) throw new Error("the board came back unreadable");
      result.players = board.length;
      result.graded = board.filter(p => p.boardGrade != null && p.overallRank != null).length;
      if (!result.players) throw new Error("the board came back empty");
      if (!result.graded) throw new Error("no player has a grade");
      if (board.some(p => p.id == null || !p.name)) throw new Error("a player is missing his name or ID");
      if (new Set(board.map(p => String(p.id))).size !== board.length) throw new Error("a player is listed twice");
      if (board.some(p => Number(p.draft_class ?? draftClass) !== draftClass))
        throw new Error("players from another class are on it");
      if (b.rosterProblem) throw new Error(b.rosterProblem);
      const last = rowsOf(
        await c.execute({
          sql: "select player_count,graded_count,roster_players from board_history where draft_class=? and board_key=? order by day desc limit 1",
          args: [draftClass, b.key],
        }),
      )[0];
      if (last) {
        if (b.rosterPlayers != null && last.roster_players != null && b.rosterPlayers < Number(last.roster_players) / 2)
          throw new Error(`its Sleeper roster fell from ${last.roster_players} players to ${b.rosterPlayers}`);
        const graded = shrank(Number(last.graded_count), result.graded),
          total = shrank(Number(last.player_count), result.players);
        if ((graded || total) && !(confirm[b.key] != null && result.graded >= confirm[b.key])) {
          result.canConfirm = true;
          throw new Error(
            graded
              ? `graded players fell from ${last.graded_count} to ${result.graded}`
              : `players fell from ${last.player_count} to ${result.players}`,
          );
        }
      }
      writes.push({
        sql: "insert into board_history(draft_class,board_key,day,saved_at,label,te_premium,player_count,graded_count,roster_players,glossary_hash,players) values(?,?,?,?,?,?,?,?,?,?,?) on conflict(draft_class,board_key,day) do update set saved_at=excluded.saved_at,label=excluded.label,te_premium=excluded.te_premium,player_count=excluded.player_count,graded_count=excluded.graded_count,roster_players=excluded.roster_players,glossary_hash=excluded.glossary_hash,players=excluded.players",
        args: [
          draftClass,
          b.key,
          day,
          at,
          b.label,
          b.tePremium ? 1 : 0,
          result.players,
          result.graded,
          b.rosterPlayers ?? null,
          hash,
          packPlayers(board),
        ],
      });
      result.saved = true;
    } catch (e) {
      result.reason = e instanceof Error ? e.message : "the board could not be built";
    }
  }
  if (writes.length)
    await c.batch(
      [
        {
          sql: "insert into board_history_glossary(hash,first_day,cells) values(?,?,?) on conflict(hash) do nothing",
          args: [hash, day, cells],
        },
        ...writes,
      ],
      "write",
    );
  const run: HistoryRun = { at, day, draftClass, ok: results.every(r => r.saved), boards: results };
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [LAST_RUN_KEY, JSON.stringify(run), at],
  });
  return run;
}

/** One line for Data Health: which boards were not saved and why, grouped by reason. */
export function historyProblem(run: HistoryRun): string | null {
  const byReason = new Map<string, string[]>();
  for (const b of run.boards)
    if (!b.saved) byReason.set(b.reason || "unknown", [...(byReason.get(b.reason || "unknown") || []), b.label]);
  if (!byReason.size) return null;
  return "Not saved: " + [...byReason].map(([why, labels]) => `${labels.join(", ")} (${why})`).join("; ");
}

/** Read-only, and works before the first save has created the tables. */
export async function historyStatus(c: Db, draftClass: number) {
  let lastRun: HistoryRun | null = null;
  try {
    const r = rowsOf(await c.execute({ sql: "select value from settings where key=?", args: [LAST_RUN_KEY] }))[0];
    lastRun = r ? JSON.parse(String(r.value)) : null;
  } catch {}
  try {
    const boards = rowsOf(
      await c.execute({
        sql: "select h.board_key as key,h.label,h.day as lastDay,h.saved_at as savedAt,h.player_count as players,h.graded_count as graded,g.days,g.firstDay from board_history h join (select board_key,count(*) as days,min(day) as firstDay,max(day) as lastDay from board_history where draft_class=? group by board_key) g on g.board_key=h.board_key and g.lastDay=h.day where h.draft_class=? order by case h.board_key when 'base' then 0 when 'tep' then 1 else 2 end,h.board_key",
        args: [draftClass, draftClass],
      }),
    );
    return { draftClass, boards, lastRun };
  } catch (e) {
    if (!isMissingTable(e)) throw e;
    return { draftClass, boards: [], lastRun };
  }
}

/** Runs a read that should come back empty until the first save has created the tables. */
async function read(c: Db, statement: any): Promise<Record<string, any>[]> {
  try {
    return rowsOf(await c.execute(statement));
  } catch (e) {
    if (isMissingTable(e)) return [];
    throw e;
  }
}

/** Saved days for one board, oldest first. */
export async function historyDays(c: Db, draftClass: number, boardKey: string) {
  return (await read(c, {
    sql: "select day,saved_at as savedAt from board_history where draft_class=? and board_key=? order by day",
    args: [draftClass, boardKey],
  })) as { day: string; savedAt: string }[];
}

export async function savedBoard(c: Db, draftClass: number, boardKey: string, day: string) {
  const r = (
    await read(c, {
      sql: "select h.day,h.saved_at as savedAt,h.label,h.te_premium as tePremium,h.players,h.glossary_hash as glossaryHash,g.cells from board_history h left join board_history_glossary g on g.hash=h.glossary_hash where h.draft_class=? and h.board_key=? and h.day=?",
      args: [draftClass, boardKey, day],
    })
  )[0];
  if (!r) return null;
  return {
    day: String(r.day),
    savedAt: String(r.savedAt),
    label: String(r.label),
    tePremium: Boolean(Number(r.tePremium)),
    glossary: r.cells ? JSON.parse(String(r.cells)) : null,
    players: unpackPlayers(String(r.players)),
  };
}

// Each player is stored as an array that starts with his ID, so SQLite can pull one player out of a day's board.
const ONE_PLAYER = "(select j.value from json_each(h.players,'$.r') j where json_extract(j.value,'$[0]')=? limit 1)";

/** One player's place on one board, a point per saved day. He is null on days the board was saved without him. */
export async function playerHistory(c: Db, draftClass: number, boardKey: string, playerId: number) {
  const list = await read(c, {
    sql: `select h.day,json_extract(h.players,'$.f') as fields,${ONE_PLAYER} as player from board_history h where h.draft_class=? and h.board_key=? order by h.day`,
    args: [playerId, draftClass, boardKey],
  });
  return list.map(r => {
    const values = r.player ? (JSON.parse(String(r.player)) as any[]) : null,
      at = (f: string) => values?.[(JSON.parse(String(r.fields)) as string[]).indexOf(f)] ?? null;
    return {
      day: String(r.day),
      rank: at("overallRank") as number | null,
      positionRank: at("positionRank") as number | null,
      tier: at("tier") as number | null,
      grade: at("boardGrade") as number | null,
    };
  });
}

/** For players missing from `since`: the first later day each was saved, and whether he was ever saved before it. */
export async function arrivals(c: Db, draftClass: number, boardKey: string, since: string, ids: number[]) {
  const out = new Map<string, { firstDay: string | null; earlier: boolean }>();
  await Promise.all(
    ids.map(async id => {
      const r = (
        await read(c, {
          sql: `select min(case when h.day>? then h.day end) as firstDay,min(h.day) as ever from board_history h where h.draft_class=? and h.board_key=? and ${ONE_PLAYER} is not null`,
          args: [since, draftClass, boardKey, id],
        })
      )[0];
      out.set(String(id), { firstDay: r?.firstDay ?? null, earlier: Boolean(r?.ever && r.ever < since) });
    }),
  );
  return out;
}

const VISIT_KEY = "board_history_visit";
const VISIT_GAP = 4 * 3600 * 1000; // opening the board again within this long is the same visit
export type Visit = { previous: string | null; last: string };
export async function readVisit(c: Db): Promise<Visit | null> {
  const r = rowsOf(await c.execute({ sql: "select value from settings where key=?", args: [VISIT_KEY] }))[0];
  try {
    return r ? JSON.parse(String(r.value)) : null;
  } catch {
    return null;
  }
}
/** Notes that the board was opened. `previous` stays put for the whole visit, so the arrows don't vanish on a reload. */
export async function recordVisit(c: Db, now = new Date()): Promise<Visit> {
  const v = await readVisit(c),
    at = now.toISOString();
  const next: Visit = {
    previous: !v ? null : now.getTime() - Date.parse(v.last) > VISIT_GAP ? v.last : v.previous,
    last: at,
  };
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [VISIT_KEY, JSON.stringify(next), at],
  });
  return next;
}
