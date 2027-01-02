// No "@/" imports here: the restore test and script load this file directly.
const rows = (result: any) => (result.rows || []).map((r: any) => ({ ...r })) as Record<string, unknown>[];

type Executor = { execute: (sql: string) => Promise<any> };

// Irreplaceable data: written daily. Order is not significant.
export const CORE_TABLES = [
  "players",
  "evaluations",
  "scouting_sessions",
  "game_notes",
  "planned_games",
  "workflow_tags",
  "nfl_draft_picks",
  "historical_rankings",
  "archived_players",
  "college_stat_overrides",
  "draft_class_context",
  "draft_class_state",
  "draft_class_transitions",
  "returning_player_reports",
  "player_identity_aliases",
  "player_school_history",
  "all_star_game_settings",
  "all_star_invites",
  "mock_draft_history",
  "yearly_power_rankings",
  "all_star_offlist",
  "draft_decision_sources",
  "draft_declaration_checks",
  "draft_declaration_pending",
  "player_x_search",
  "combine_invite_sources",
  "combine_invites",
  "analyst_reports",
  "board_history",
  "board_history_glossary",
] as const;

// Large, import-driven tables (PFF and NFL grade imports). Written only when they change.
export const HEAVY_TABLES = [
  "pff_imports",
  "pff_dataset_registry",
  "pff_active_datasets",
  "pff_player_records",
  "pff_thresholds",
  "nfl_grade_imports",
  "nfl_player_grades",
] as const;

// Deliberately not backed up: can be fetched again (stats, schedules, combine, KTC), holds access links, or is a large log.
// Every table the app creates must be in one of these lists; scripts/backup-restore.test.mjs fails otherwise.
export const NOT_BACKED_UP = [
  "college_stats",
  "combine_results",
  "ktc_history_backfill",
  "ktc_history_series",
  "ktc_value_history",
  "share_links",
  "audit_log",
] as const;

// These sit at the top level of the backup file, as they did in older versions.
const LEGACY_KEYS: Record<string, string> = {
  players: "players",
  evaluations: "evaluations",
  scouting_sessions: "scoutingSessions",
  game_notes: "gameNotes",
  planned_games: "plannedGames",
  workflow_tags: "workflowTags",
  nfl_draft_picks: "nflDraftPicks",
};
export const LEGACY_TABLES = Object.keys(LEGACY_KEYS);

// settings is backed up selectively, see SETTINGS_EXCLUDED_KEYS.
const SETTINGS_EXCLUDED_KEYS = [
  "integrations",
  "sleeper_adp",
  "critical-data-backup",
  "nflse_board_v2",
  "nflse_board_v3",
  "nflse_reports_path",
];

export type TableResult = {
  data: Record<string, Record<string, unknown>[]>;
  missing: string[];
  failed: { table: string; error: string }[];
};

const isMissingTable = (e: unknown) =>
  String(e instanceof Error ? e.message : e)
    .toLowerCase()
    .includes("no such table");

// Some tables are created lazily by their own routes, so a table that does not exist yet is not an error.
export async function readTables(q: Executor, names: readonly string[], includeSettings = false): Promise<TableResult> {
  const out: TableResult = { data: {}, missing: [], failed: [] };
  await Promise.all(
    names.map(async table => {
      try {
        out.data[table] = rows(await q.execute("select * from " + table));
      } catch (e) {
        if (isMissingTable(e)) out.missing.push(table);
        else out.failed.push({ table, error: e instanceof Error ? e.message : String(e) });
      }
    }),
  );
  if (includeSettings) {
    try {
      const all: Record<string, unknown>[] = rows(await q.execute("select * from settings"));
      out.data.settings = all.filter(r => !SETTINGS_EXCLUDED_KEYS.includes(String(r.key)));
    } catch (e) {
      out.failed.push({ table: "settings", error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

export const countTables = (data: TableResult["data"]) =>
  Object.fromEntries(Object.entries(data).map(([t, r]) => [t, r.length]));

// Cheap change detector for the heavy tables: row counts plus the latest import timestamp.
export async function heavyFingerprint(q: Executor): Promise<string> {
  const parts: Record<string, unknown> = {};
  for (const table of HEAVY_TABLES) {
    try {
      const hasStamp = table === "pff_imports" || table === "nfl_grade_imports";
      const r = rows(
        await q.execute(
          hasStamp
            ? `select count(*) as n, max(imported_at) as latest from ${table}`
            : `select count(*) as n from ${table}`,
        ),
      );
      parts[table] = r[0];
    } catch (e) {
      parts[table] = isMissingTable(e) ? "missing" : "error";
    }
  }
  return JSON.stringify(parts);
}

/** The statements that create each table, so a restore works even for tables a page only creates when first used. */
export async function readSchemas(q: Executor, names: readonly string[]): Promise<Record<string, string>> {
  const wanted = new Set<string>([...names, "settings"]);
  return Object.fromEntries(
    rows(await q.execute("select name,sql from sqlite_master where type='table'"))
      .filter(r => wanted.has(String(r.name)) && r.sql)
      .map(r => [String(r.name), String(r.sql)]),
  );
}

// Keys that existing consumers of the v3 payload already expect.
export const legacyPayload = (data: TableResult["data"]) =>
  Object.fromEntries(Object.entries(LEGACY_KEYS).map(([table, key]) => [key, data[table] ?? []]));

/** Table name -> rows for a backup file of any version. */
export function backupTables(payload: any): TableResult["data"] {
  const out: TableResult["data"] = { ...(payload?.tables || {}) };
  for (const [table, key] of Object.entries(LEGACY_KEYS)) if (Array.isArray(payload?.[key])) out[table] = payload[key];
  return out;
}

type Batcher = { execute: (s: any) => Promise<any>; batch: (s: any[], mode?: any) => Promise<any> };
const NAME = /^[a-z_][a-z0-9_]*$/i;

/** Loads a backup file into an empty database. Refuses to touch a table that already has rows. */
export async function restoreBackup(q: Batcher, payload: any): Promise<Record<string, number>> {
  const tables = backupTables(payload),
    names = Object.keys(tables);
  if (!names.length) throw new Error("This file has no backup tables in it.");
  for (const n of names) if (!NAME.test(n)) throw new Error("Unexpected table name in backup: " + n);
  for (const [name, sql] of Object.entries((payload.schemas || {}) as Record<string, string>)) {
    if (!names.includes(name)) continue;
    const exists = rows(
      await q.execute({ sql: "select 1 from sqlite_master where type='table' and name=?", args: [name] }),
    ).length;
    if (!exists) await q.execute(sql);
  }
  for (const n of names)
    if (rows(await q.execute(`select 1 from ${n} limit 1`)).length)
      throw new Error(`${n} already has data. Restore into an empty database.`);
  await q.execute("pragma foreign_keys=off"); // tables arrive in any order
  const counts: Record<string, number> = {};
  for (const n of names) {
    for (let i = 0; i < tables[n].length; i += 200)
      await q.batch(
        tables[n].slice(i, i + 200).map(row => {
          const cols = Object.keys(row);
          for (const c of cols) if (!NAME.test(c)) throw new Error("Unexpected column name in backup: " + c);
          return {
            sql: `insert into ${n}(${cols.map(c => `"${c}"`).join(",")}) values(${cols.map(() => "?").join(",")})`,
            args: cols.map(c => row[c] as any),
          };
        }),
        "write",
      );
    counts[n] = tables[n].length;
  }
  const broken = rows(await q.execute("pragma foreign_key_check"));
  if (broken.length) throw new Error(`${broken.length} restored rows point at records that are missing.`);
  return counts;
}
