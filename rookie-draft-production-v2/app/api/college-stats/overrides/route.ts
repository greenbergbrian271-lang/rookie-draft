import { ensureTursoSchema, rows as resultRows } from "@/lib/turso";
const validSubdivision = (value: unknown) => (value === "FCS" ? "FCS" : "FBS");
export async function GET() {
  try {
    const q = await ensureTursoSchema();
    return Response.json(
      resultRows(
        await q.execute(
          "select team,subdivision,column_index as columnIndex,value,updated_at as updatedAt from college_stat_overrides order by subdivision,team,column_index",
        ),
      ),
    );
  } catch (e: unknown) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Could not load workbook overrides" },
      { status: 500 },
    );
  }
}
export async function POST(req: Request) {
  try {
    const body = await req.json(),
      team = String(body?.team || "").trim(),
      subdivision = validSubdivision(body?.subdivision),
      columnIndex = Number(body?.columnIndex);
    if (!team) return Response.json({ error: "team is required" }, { status: 400 });
    if (!Number.isInteger(columnIndex) || columnIndex < 2 || columnIndex > 28)
      return Response.json({ error: "columnIndex must be between 2 and 28" }, { status: 400 });
    const value = body?.value == null ? "" : String(body.value),
      q = await ensureTursoSchema(),
      now = new Date().toISOString();
    await q.execute({
      sql: "insert into college_stat_overrides(team,subdivision,column_index,value,updated_at) values(?,?,?,?,?) on conflict(team,subdivision,column_index) do update set value=excluded.value,updated_at=excluded.updated_at",
      args: [team, subdivision, columnIndex, value, now],
    });
    return Response.json({ ok: true, team, subdivision, columnIndex, value, updatedAt: now });
  } catch (e: unknown) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Could not save workbook override" },
      { status: 400 },
    );
  }
}
