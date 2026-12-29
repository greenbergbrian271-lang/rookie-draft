import { ensureTursoSchema, rows } from "@/lib/turso";
import { SCHOOL_COLORS } from "@/lib/school-colors";
export async function GET() {
  try {
    const q = await ensureTursoSchema(),
      rs = rows(
        await q.execute(
          "select distinct college from players where college is not null and trim(college)<>'' order by college",
        ),
      ),
      keys = Object.keys(SCHOOL_COLORS).map(x => x.toLowerCase()),
      unknown = rs
        .map((r: any) => String(r.college))
        .filter((c: string) => {
          const x = c.toLowerCase();
          return !keys.some(k => x === k || x.includes(k) || k.includes(x));
        });
    return Response.json({ checked: rs.length, unknown });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Audit failed" }, { status: 500 });
  }
}
