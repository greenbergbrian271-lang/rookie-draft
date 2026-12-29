import { ensureTursoSchema, rows } from "@/lib/turso";
export async function GET(req: Request) {
  try {
    const c = await ensureTursoSchema(),
      draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 0);
    const result = draftClass
      ? await c.execute({ sql: "select * from planned_games where draft_class=? order by kickoff", args: [draftClass] })
      : await c.execute("select * from planned_games order by kickoff");
    return Response.json(rows(result));
  } catch (e: any) {
    return Response.json({ error: "Could not load watch list", detail: e?.message }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const x = await req.json(),
      c = await ensureTursoSchema(),
      draftClass = Number(x.draftClass || 2027);
    await c.execute({
      sql: "insert into planned_games(espn_event_id,kickoff,home_team,away_team,status,draft_class) values(?,?,?,?,?,?) on conflict(espn_event_id) do update set kickoff=excluded.kickoff,home_team=excluded.home_team,away_team=excluded.away_team,status=excluded.status,draft_class=excluded.draft_class",
      args: [x.id, x.kickoff, x.homeTeam, x.awayTeam, "PLANNED", draftClass],
    });
    return Response.json(
      rows(await c.execute({ sql: "select * from planned_games where espn_event_id=?", args: [x.id] }))[0],
    );
  } catch (e: any) {
    return Response.json(
      {
        error: e?.message?.includes("Draft class is locked")
          ? "This draft class is read-only."
          : "Could not save watch list",
        detail: e?.message,
      },
      { status: e?.message?.includes("Draft class is locked") ? 423 : 500 },
    );
  }
}
export async function DELETE(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get("id"),
      c = await ensureTursoSchema();
    await c.execute({ sql: "delete from planned_games where id=?", args: [id] });
    return Response.json({ ok: true });
  } catch (e: any) {
    return Response.json(
      {
        error: e?.message?.includes("Draft class is locked")
          ? "This draft class is read-only."
          : "Could not remove game",
        detail: e?.message,
      },
      { status: e?.message?.includes("Draft class is locked") ? 423 : 500 },
    );
  }
}
