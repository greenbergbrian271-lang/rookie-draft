import { ensureTursoSchema, rows } from "@/lib/turso";
export async function GET() {
  try {
    const q = await ensureTursoSchema(),
      rs = rows(
        await q.execute(
          "select key,value,updated_at as updatedAt from settings where key in ('draft_day_status','sleeper_adp') order by key",
        ),
      );
    return Response.json(
      Object.fromEntries(
        rs.map((r: any) => [r.key, { ...JSON.parse(String(r.value || "{}")), updatedAt: r.updatedAt }]),
      ),
    );
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Status unavailable" }, { status: 500 });
  }
}
