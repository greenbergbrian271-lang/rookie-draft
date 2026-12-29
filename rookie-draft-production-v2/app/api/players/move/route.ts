import { ensureTursoSchema, rows } from "@/lib/turso";
export async function POST(req: Request) {
  try {
    const { playerId, direction } = await req.json(),
      q = await ensureTursoSchema(),
      ps = rows(await q.execute({ sql: "select * from players where id=?", args: [Number(playerId)] })),
      p: any = ps[0];
    if (!p) return Response.json({ error: "Player not found" }, { status: 404 });
    const maybe = p.scouting_status === "MAYBE",
      rs = rows(
        await q.execute({
          sql: maybe
            ? "select id,name,watch_order from players where draft_class=? and scouting_status='MAYBE' order by watch_order,id"
            : "select id,name,watch_order from players where draft_class=? and position=? and scouting_status not in ('MAYBE','FINISHED') order by watch_order,id",
          args: maybe ? [p.draft_class] : [p.draft_class, p.position],
        }),
      );
    const i = rs.findIndex((x: any) => Number(x.id) === Number(p.id)),
      j = direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= rs.length) return Response.json({ player: p.name, moved: false });
    const a: any = rs[i],
      b: any = rs[j],
      tmp = Number(a.watch_order) || i + 1,
      now = new Date().toISOString();
    await q.batch(
      [
        {
          sql: "update players set watch_order=?,updated_at=? where id=?",
          args: [Number(b.watch_order) || j + 1, now, a.id],
        },
        { sql: "update players set watch_order=?,updated_at=? where id=?", args: [tmp, now, b.id] },
      ],
      "write",
    );
    return Response.json({ player: p.name, moved: true });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Move failed" }, { status: 500 });
  }
}
