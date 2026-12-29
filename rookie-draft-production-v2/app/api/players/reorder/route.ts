import { ensureTursoSchema } from "@/lib/turso";
export async function POST(req: Request) {
  try {
    const body = await req.json(),
      q = await ensureTursoSchema();
    let updated = 0;
    for (const [group, list] of Object.entries(body || {})) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const item: any = list[i],
          id = Number(item.id);
        if (!id) continue;
        const status = group === "Maybe" ? "MAYBE" : item.status;
        await q.execute({
          sql: "update players set watch_order=?,scouting_status=coalesce(?,scouting_status),updated_at=? where id=?",
          args: [i + 1, status || null, new Date().toISOString(), id],
        });
        updated++;
      }
    }
    return Response.json({ updated });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Reorder failed" }, { status: 500 });
  }
}
