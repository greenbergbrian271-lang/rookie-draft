import { ensureTursoSchema } from "@/lib/turso";
export async function POST(req: Request) {
  try {
    const x = await req.json(),
      c = await ensureTursoSchema();
    await c.execute({
      sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
      args: [x.key, JSON.stringify(x.value), new Date().toISOString()],
    });
    return Response.json({ ok: true });
  } catch (e: any) {
    return Response.json({ error: "Could not save setting", detail: e?.message }, { status: 500 });
  }
}
