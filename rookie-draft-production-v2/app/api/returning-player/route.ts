import { ensureTursoSchema, rows } from "@/lib/turso";
import { FILM, moveReturningPlayer, type Pos } from "@/lib/returning-move";
import { sheetPriorReportsForClass } from "@/lib/historical-prior-reports";

const parse = (raw: any) => {
  try {
    return JSON.parse(String(raw || "{}"));
  } catch {
    return {};
  }
};

async function reconcilePriorCycle(c: any, playerId: number, snapshot: any) {
  const sessions = Array.isArray(snapshot?.scoutingSessions) ? snapshot.scoutingSessions : [];
  const sessionIds = sessions.map((s: any) => Number(s?.id)).filter((id: number) => Number.isInteger(id) && id > 0);
  if (sessionIds.length) {
    const marks = sessionIds.map(() => "?").join(",");
    await c.execute({
      sql: `delete from scouting_sessions where player_id=? and id in (${marks})`,
      args: [playerId, ...sessionIds],
    });
  }

  const evaluations = Array.isArray(snapshot?.evaluations) ? snapshot.evaluations : [];
  for (const category of ["__COMMENTARY__", "__GAME_LABEL__"]) {
    const old = evaluations.find((e: any) => String(e?.category) === category);
    if (!old) continue;
    if (old?.value !== null && old?.value !== undefined) {
      await c.execute({
        sql: "delete from evaluations where player_id=? and category=? and value=?",
        args: [playerId, category, old.value],
      });
    } else {
      await c.execute({
        sql: "delete from evaluations where player_id=? and category=? and coalesce(commentary,'')=coalesce(?,'')",
        args: [playerId, category, old?.commentary ?? null],
      });
    }
  }
}

function reportFrom(row: any, snapshot: any) {
  const evaluations = Array.isArray(snapshot?.evaluations) ? snapshot.evaluations : [];
  const sessions = Array.isArray(snapshot?.scoutingSessions) ? snapshot.scoutingSessions : [];
  const filmSet = new Set(FILM[String(row.position) as Pos] || []);
  const commentary = evaluations.find((e: any) => String(e?.category) === "__COMMENTARY__");
  const gameLabel = evaluations.find((e: any) => String(e?.category) === "__GAME_LABEL__");
  return {
    playerId: row.playerId,
    fromDraftClass: Number(row.fromDraftClass),
    toDraftClass: Number(row.toDraftClass),
    position: row.position,
    college: row.college,
    movedAt: row.movedAt,
    filmGrades: evaluations
      .filter((e: any) => filmSet.has(String(e.category)))
      .map((e: any) => ({ category: e.category, value: e.value ?? e.commentary ?? null })),
    priorCommentary: commentary?.commentary ?? commentary?.value ?? null,
    priorGameLabel: gameLabel?.commentary ?? gameLabel?.value ?? null,
    priorNotes: sessions
      .filter((s: any) => s?.raw_notes || s?.overall_writeup)
      .map((s: any) => ({
        id: s.id,
        opponent: s.opponent || null,
        gameDate: s.game_date || null,
        rawNotes: s.raw_notes || null,
        overallWriteup: s.overall_writeup || null,
      })),
  };
}

export async function GET(req: Request) {
  try {
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 0);
    if (!draftClass) return Response.json({ error: "draftClass required" }, { status: 400 });
    const c = await ensureTursoSchema();
    const reportRows = rows(
      await c.execute({
        sql: "select r.player_id as playerId,r.from_draft_class as fromDraftClass,r.to_draft_class as toDraftClass,r.position,r.college,r.snapshot,r.moved_at as movedAt from returning_player_reports r join players p on p.id=r.player_id where r.to_draft_class=? and p.draft_class=? order by p.position,p.watch_order,p.name",
        args: [draftClass, draftClass],
      }),
    );
    const reports = [];
    for (const row of reportRows as any[]) {
      const snapshot = parse(row.snapshot);
      // Backward-compatible repair for players moved in the first preview:
      // only rows whose IDs/content are in the prior-year snapshot are removed.
      await reconcilePriorCycle(c, Number(row.playerId), snapshot);
      reports.push(reportFrom(row, snapshot));
    }
    // Google Sheet era lookbacks (players who went back to school before the site existed).
    // Read-only, bundled with the code; never written to the database and never feeds grades.
    let sheetReports: any[] = [];
    try {
      const all: any[] = rows(await c.execute("select id,name,draft_class from players")) as any[];
      sheetReports = sheetPriorReportsForClass(
        all.filter(p => Number(p.draft_class) === draftClass),
        draftClass,
        all,
      );
    } catch {
      sheetReports = [];
    }
    return Response.json({ reports, sheetReports });
  } catch (e: any) {
    return Response.json({ error: "Could not load returning-player history", detail: e?.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json(),
      playerId = Number(body?.playerId);
    if (!playerId) return Response.json({ error: "playerId required" }, { status: 400 });
    const moved = await moveReturningPlayer(
      await ensureTursoSchema(),
      playerId,
      Number(body?.fromDraftClass) || undefined,
    );
    return Response.json(moved.body, { status: moved.status });
  } catch (e: any) {
    return Response.json({ error: "Could not move returning player", detail: e?.message }, { status: 500 });
  }
}
