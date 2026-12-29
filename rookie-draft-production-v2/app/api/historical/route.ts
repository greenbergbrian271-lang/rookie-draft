import { ensureTursoSchema, rows as toRows } from "@/lib/turso";
export async function GET() {
  try {
    const c = await ensureTursoSchema(),
      r = toRows(
        await c.execute(
          "select draft_class as draftClass,overall_rank as overallRank,position_rank as positionRank,grade,player,college from historical_rankings order by draft_class desc,overall_rank",
        ),
      );
    return Response.json(r);
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not load historical rankings" }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const body = await req.json(),
      input = Array.isArray(body) ? body : body.rows;
    if (!Array.isArray(input)) return Response.json({ error: "rows array required" }, { status: 400 });
    const c = await ensureTursoSchema();
    let count = 0;
    for (const r of input) {
      const draftClass = Number(r.draftClass ?? r.year),
        overallRank = Number(r.overallRank ?? r.rank),
        player = String(r.player ?? r.name ?? "").trim();
      if (!draftClass || !overallRank || !player) continue;
      await c.execute({
        sql: "insert into historical_rankings(draft_class,overall_rank,position_rank,grade,player,college) values(?,?,?,?,?,?) on conflict(draft_class,overall_rank) do update set position_rank=excluded.position_rank,grade=excluded.grade,player=excluded.player,college=excluded.college",
        args: [
          draftClass,
          overallRank,
          r.positionRank ?? r.posRank ?? null,
          r.grade == null ? null : Number(r.grade),
          player,
          r.college ?? null,
        ],
      });
      count++;
    }
    return Response.json({ count });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not import historical rankings" }, { status: 500 });
  }
}
