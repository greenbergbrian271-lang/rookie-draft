import { ensureTursoSchema, rows } from "@/lib/turso";
const decode = (x: any) => {
  if (x.matchup_snapshot && typeof x.matchup_snapshot === "string")
    try {
      x.matchup_snapshot = JSON.parse(x.matchup_snapshot);
    } catch {}
  x.need_to_grade = Boolean(x.need_to_grade);
  x.game_status = x.game_status || (x.need_to_grade ? "NEED_TO_GRADE" : "COMPLETED");
  return x;
};
const locked = (e: any) => String(e?.message || "").includes("Draft class is locked");
export async function GET(req: Request) {
  try {
    const c = await ensureTursoSchema(),
      draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 0);
    const result = draftClass
      ? await c.execute({
          sql: "select * from game_notes where draft_class=? order by kickoff desc",
          args: [draftClass],
        })
      : await c.execute("select * from game_notes order by kickoff desc");
    return Response.json(rows(result).map(decode));
  } catch (e: any) {
    return Response.json({ error: "Could not load game notes", detail: e?.message }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const x = await req.json(),
      c = await ensureTursoSchema(),
      now = new Date().toISOString(),
      draftClass = Number(x.draftClass || 2027),
      gameStatus =
        x.gameStatus === "IN_PROGRESS"
          ? "IN_PROGRESS"
          : String(x.id || "").startsWith("import-")
            ? "COMPLETED"
            : "IN_PROGRESS";
    await c.execute({
      sql: "insert into game_notes(espn_event_id,kickoff,home_team,away_team,title,notes,matchup_snapshot,draft_class,game_status,updated_at) values(?,?,?,?,?,?,?,?,?,?) on conflict(espn_event_id) do update set title=excluded.title,notes=excluded.notes,kickoff=excluded.kickoff,home_team=excluded.home_team,away_team=excluded.away_team,matchup_snapshot=coalesce(excluded.matchup_snapshot,game_notes.matchup_snapshot),draft_class=excluded.draft_class,game_status=excluded.game_status,need_to_grade=case when excluded.game_status='NEED_TO_GRADE' then 1 else 0 end,updated_at=excluded.updated_at",
      args: [
        x.id,
        x.kickoff,
        x.homeTeam,
        x.awayTeam,
        x.title,
        x.notes,
        x.matchupSnapshot ? JSON.stringify(x.matchupSnapshot) : null,
        draftClass,
        gameStatus,
        now,
      ],
    });
    return Response.json(
      decode(rows(await c.execute({ sql: "select * from game_notes where espn_event_id=?", args: [x.id] }))[0]),
    );
  } catch (e: any) {
    return Response.json(
      { error: locked(e) ? "This draft class is read-only." : "Could not save game notes", detail: e?.message },
      { status: locked(e) ? 423 : 500 },
    );
  }
}
export async function PATCH(req: Request) {
  try {
    const x = await req.json(),
      c = await ensureTursoSchema(),
      cur = rows(await c.execute({ sql: "select * from game_notes where id=?", args: [x.id] }))[0];
    if (!cur) return Response.json({ error: "Game note not found" }, { status: 404 });
    const nextStatus =
      x.gameStatus || (x.needToGrade == null ? decode(cur).game_status : x.needToGrade ? "NEED_TO_GRADE" : "COMPLETED");
    if (!["IN_PROGRESS", "NEED_TO_GRADE", "COMPLETED"].includes(nextStatus))
      return Response.json({ error: "Invalid game status" }, { status: 400 });
    const nextGrade =
      x.needToGrade == null
        ? nextStatus === "NEED_TO_GRADE"
          ? 1
          : nextStatus === "COMPLETED"
            ? 0
            : Number(cur.need_to_grade)
        : Number(Boolean(x.needToGrade));
    await c.execute({
      sql: "update game_notes set notes=?,need_to_grade=?,game_status=?,updated_at=? where id=?",
      args: [x.notes ?? cur.notes, nextGrade, nextStatus, new Date().toISOString(), x.id],
    });
    return Response.json(
      decode(rows(await c.execute({ sql: "select * from game_notes where id=?", args: [x.id] }))[0]),
    );
  } catch (e: any) {
    return Response.json(
      { error: locked(e) ? "This draft class is read-only." : "Could not update notes", detail: e?.message },
      { status: locked(e) ? 423 : 500 },
    );
  }
}
export async function DELETE(req: Request) {
  try {
    const x = await req.json();
    if (!x?.id) return Response.json({ error: "Missing note id" }, { status: 400 });
    const c = await ensureTursoSchema();
    await c.execute({ sql: "delete from game_notes where id=?", args: [x.id] });
    return Response.json({ ok: true });
  } catch (e: any) {
    return Response.json(
      { error: locked(e) ? "This draft class is read-only." : "Could not delete game note", detail: e?.message },
      { status: locked(e) ? 423 : 500 },
    );
  }
}
