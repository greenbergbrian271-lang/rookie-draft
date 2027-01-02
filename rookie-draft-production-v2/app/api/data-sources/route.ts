// Data sources panel (Data Health): when each source last updated, whether its last run worked,
// and whether it is overdue. Read-only.
import { ensureTursoSchema, rows } from "@/lib/turso";
import { readSourceRuns, type SourceRun } from "@/lib/source-runs";
import { loadNflseBoard } from "@/lib/nflse-board";

export const dynamic = "force-dynamic";

type Status = "ok" | "stale" | "error" | "warning" | "never" | "live" | "offseason";
type Source = {
  key: string;
  label: string;
  kind: "scheduled" | "upload" | "live";
  schedule: string;
  status: Status;
  lastSuccessAt: string | null;
  lastRunAt: string | null;
  detail: string | null;
  error: string | null;
};

const HOUR = 3600 * 1000,
  DAY = 24 * HOUR;
const ageMs = (iso: string | null) =>
  iso ? Date.now() - Date.parse(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z") : Infinity;
const toIso = (v: unknown) => {
  if (v == null || v === "") return null;
  const s = String(v);
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z"));
  return isNaN(d.getTime()) ? null : d.toISOString();
};
// Nightly declaration / all-star checks run only in their seasons (Eastern time).
const etMonthDay = (d = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric" })
      .formatToParts(d)
      .map(x => [x.type, x.value]),
  );
  return [Number(p.month), Number(p.day)];
};
const inDeclarationSeason = () => {
  const [m] = etMonthDay();
  return m === 12 || m === 1;
};
const inAllStarSeason = () => {
  const [m, day] = etMonthDay();
  return m === 12 || m === 1 || (m === 2 && day <= 5);
};
// College football runs late August through mid January
const inCollegeSeason = (d = new Date()) => {
  const m = d.getMonth(),
    day = d.getDate();
  return (m === 7 && day >= 20) || m >= 8 || (m === 0 && day <= 20);
};

function scheduled(
  key: string,
  label: string,
  schedule: string,
  run: SourceRun | undefined,
  maxAge: number,
  extra?: { lastSuccessAt?: string | null; detail?: string | null; offseason?: boolean },
): Source {
  const lastSuccessAt = [run?.lastSuccessAt ?? null, extra?.lastSuccessAt ?? null].filter(Boolean).sort().pop() || null;
  let status: Status;
  if (extra?.offseason) status = "offseason";
  else if (run && !run.ok) status = "error";
  else if (!lastSuccessAt) status = "never";
  else status = ageMs(lastSuccessAt) > maxAge ? "stale" : "ok";
  return {
    key,
    label,
    kind: "scheduled",
    schedule,
    status,
    lastSuccessAt,
    lastRunAt: run?.at ?? null,
    detail: (run?.ok ? run?.detail : null) ?? extra?.detail ?? null,
    error: run && !run.ok ? run.error || "Failed" : null,
  };
}
function upload(
  key: string,
  label: string,
  schedule: string,
  lastSuccessAt: string | null,
  detail: string | null,
  maxAge: number,
  notYet = false,
): Source {
  const status: Status = !lastSuccessAt
    ? notYet
      ? "offseason"
      : "never"
    : ageMs(lastSuccessAt) > maxAge
      ? "stale"
      : "ok";
  return { key, label, kind: "upload", schedule, status, lastSuccessAt, lastRunAt: lastSuccessAt, detail, error: null };
}

async function one(q: any, sql: string, args: any[] = []) {
  try {
    return rows(await q.execute({ sql, args }))[0] || null;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  try {
    const q = await ensureTursoSchema(),
      runs = await readSourceRuns();
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass")) || new Date().getFullYear() + 1;
    const [backupRow, ktcRow, pff, grades, combine, draftPicks] = await Promise.all([
      one(q, "select value from settings where key='critical-data-backup'"),
      one(q, "select max(snapshot_date) as d,count(distinct snapshot_date) as n from ktc_value_history"),
      one(q, "select max(imported_at) as d,count(*) as n from pff_imports"),
      one(q, "select imported_at as d,season,row_count from nfl_grade_imports order by imported_at desc limit 1"),
      one(q, "select imported_at as d,total_invites from combine_invite_sources where draft_class=?", [draftClass]),
      one(q, "select max(imported_at) as d,max(year) as y,count(*) as n from nfl_draft_picks"),
    ]);
    let backup: any = null;
    try {
      backup = backupRow ? JSON.parse(String(backupRow.value)) : null;
    } catch {}

    const backupSource = scheduled("backup", "Daily backup", "Every day ~4 AM ET", runs.backup, 36 * HOUR, {
      lastSuccessAt: toIso(backup?.createdAt),
      detail: backup
        ? `${backup.counts?.players ?? "?"} players · ${backup.counts?.game_notes ?? backup.counts?.gameNotes ?? "?"} game notes · ${backup.counts?.scouting_sessions ?? backup.counts?.scoutingSessions ?? "?"} scouting notes`
        : null,
    });
    if (backup && !backup.remotePath && backupSource.status === "ok") {
      backupSource.status = "warning";
      backupSource.error =
        "Saved in the database only. Remote backup storage (Upstash Blob) is not configured, so there is no off-site copy.";
    }

    const nflse = await loadNflseBoard().catch(e => ({
      board: null,
      error: e instanceof Error ? e.message : "NFLSE is unavailable",
    }));

    const sources: Source[] = [
      scheduled(
        "college-football",
        "College schedule & rankings",
        "Wednesdays ~8 AM ET + homepage refresh button",
        runs["college-football"],
        8 * DAY,
        { offseason: !inCollegeSeason() && !runs["college-football"] },
      ),
      scheduled(
        "all-star-invites",
        "All-star game invites",
        "Nightly ~2:30 AM ET, Dec 1 – Feb 5",
        runs["all-star-invites"],
        36 * HOUR,
        { offseason: !inAllStarSeason() },
      ),
      scheduled(
        "declaration-sources",
        "Draft declarations: quick search",
        "Every ~3 hours, Dec 1 – Jan 31",
        runs["declaration-sources"],
        8 * HOUR,
        { offseason: !inDeclarationSeason() },
      ),
      scheduled(
        "draft-declarations",
        "Draft declarations: full search",
        "Nightly ~3 AM ET, Dec 1 – Jan 31",
        runs["draft-declarations"],
        36 * HOUR,
        { offseason: !inDeclarationSeason() },
      ),
      scheduled(
        "returning-moves",
        "Returning, still watching: move to next class",
        "Nightly ~5:30 AM ET (moves start Feb 1)",
        runs["returning-moves"],
        36 * HOUR,
      ),
      scheduled(
        "board-history",
        "Final Draft Board history",
        "Nightly ~1 AM ET, before the backup",
        runs["board-history"],
        36 * HOUR,
      ),
      scheduled("ktc", "KTC dynasty values", "Every day ~6:30 AM ET", runs.ktc, 36 * HOUR, {
        lastSuccessAt: toIso(ktcRow?.d),
        detail: ktcRow?.n ? `${ktcRow.n} daily snapshots stored` : null,
      }),
      backupSource,
      upload(
        "pff",
        "PFF college data",
        "Manual upload each January (Data Center)",
        toIso(pff?.d),
        pff?.n ? `${pff.n} upload${Number(pff.n) === 1 ? "" : "s"} on record` : null,
        400 * DAY,
      ),
      upload(
        "nfl-grades",
        "NFL player grades",
        "Manual upload",
        toIso(grades?.d),
        grades ? `${grades.season} season · ${grades.row_count} rows` : null,
        400 * DAY,
      ),
      upload(
        "combine",
        "Combine invites",
        "Imported once the invite list is out (~late Feb)",
        toIso(combine?.d),
        combine ? `${draftClass} class · ${combine.total_invites} invites` : null,
        120 * DAY,
        true,
      ),
      upload(
        "nfl-draft",
        "NFL draft results",
        "Imported after the draft (late April)",
        toIso(draftPicks?.d),
        draftPicks?.y ? `Latest: ${draftPicks.y} draft · ${draftPicks.n} picks on record` : null,
        400 * DAY,
      ),
      {
        key: "nflse",
        label: "NFLSE big board",
        kind: "scheduled",
        schedule: "Twice a day, when the site is used",
        status: nflse.error ? "error" : "ok",
        lastSuccessAt: nflse.board?.fetchedAt ?? null,
        lastRunAt: null,
        detail: nflse.board
          ? `${nflse.board.draftClass} class · ${nflse.board.players.length} QBs, RBs, WRs and TEs`
          : null,
        error: nflse.error,
      },
      {
        key: "sleeper",
        label: "Sleeper leagues & NFL players",
        kind: "live",
        schedule: "Fetched live when you open a page (cached up to 6 hours)",
        status: "live",
        lastSuccessAt: null,
        lastRunAt: null,
        detail: null,
        error: null,
      },
      {
        key: "espn",
        label: "ESPN stats, photos & rosters",
        kind: "live",
        schedule: "Fetched live when you open a page",
        status: "live",
        lastSuccessAt: null,
        lastRunAt: null,
        detail: null,
        error: null,
      },
    ];
    return Response.json({ draftClass, checkedAt: new Date().toISOString(), sources });
  } catch (e: any) {
    return Response.json({ error: "Could not read data sources", detail: e?.message }, { status: 500 });
  }
}
