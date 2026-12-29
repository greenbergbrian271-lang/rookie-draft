import { ensureTursoSchema, rows } from "@/lib/turso";
import { rebuild2027 } from "@/lib/rebuild-2027";
export async function GET() {
  try {
    const c = await ensureTursoSchema(),
      r = rows(
        await c.execute(
          "select position,count(*) as count from players where draft_class=2027 group by position order by position",
        ),
      );
    return Response.json({ ok: true, counts: r, total: r.reduce((n: any, x: any) => n + Number(x.count), 0) });
  } catch (e: any) {
    return Response.json({ ok: false, error: e?.message }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const secret = process.env.REBUILD_SECRET || process.env.CRON_SECRET;
    if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    const body = await req.json().catch(() => ({})),
      input = Array.isArray(body)
        ? body
        : Array.isArray(body.players)
          ? body.players
          : body.useBuiltIn === true
            ? rebuild2027
            : null;
    if (!Array.isArray(input))
      return Response.json({ error: "players array required or useBuiltIn:true" }, { status: 400 });
    const c = await ensureTursoSchema();
    let imported = 0;
    for (const p of input) {
      if (!p?.name || !["QB", "RB", "WR", "TE"].includes(p.position) || !p?.college) continue;
      await c.execute({
        sql: "insert into players(name,position,college,draft_class,scouting_status,watch_order,updated_at) values(?,?,?,?,?,?,?) on conflict(name,draft_class) do update set position=excluded.position,college=excluded.college,watch_order=excluded.watch_order,updated_at=excluded.updated_at",
        args: [
          String(p.name).trim(),
          p.position,
          String(p.college).trim(),
          Number(p.draftClass || 2027),
          "TO_SCOUT",
          Number(p.watchOrder || 0),
          new Date().toISOString(),
        ],
      });
      imported++;
    }
    const counts = rows(
      await c.execute(
        "select position,count(*) as count from players where draft_class=2027 group by position order by position",
      ),
    );
    return Response.json({
      ok: true,
      imported,
      counts,
      total: counts.reduce((n: any, x: any) => n + Number(x.count), 0),
    });
  } catch (e: any) {
    return Response.json({ error: "Rebuild import failed", detail: e?.message }, { status: 500 });
  }
}
