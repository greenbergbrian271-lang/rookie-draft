import { workbookReference as w } from "@/lib/workbook-reference";
import { ensureTursoSchema } from "@/lib/turso";
const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
function convert(rs: any[], subdivision: "FBS" | "FCS") {
  return rs
    .slice(2)
    .filter(r => r?.[1])
    .map(r => [
      String(r[1]),
      subdivision,
      num(r[0]),
      num(r[2]),
      r[3] ?? null,
      num(r[4]),
      num(r[5]),
      num(r[6]),
      num(r[7]),
      num(r[10]),
      num(r[15]),
      num(r[17]),
      num(r[21]),
      num(r[25]),
      num(r[26]),
    ]);
}
export async function POST() {
  try {
    const q = await ensureTursoSchema(),
      rs = [...convert(w.colleges as any[], "FBS"), ...convert(w.nonFbs as any[], "FCS")],
      now = new Date().toISOString();
    for (const r of rs)
      await q.execute({
        sql: "insert into college_stats(team,subdivision,rank,players_to_scout,players,games,completions,pass_attempts,pass_yards,pass_tds,rush_yards,rush_tds,total_plays,yac,air_yards,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict(team) do update set subdivision=excluded.subdivision,rank=excluded.rank,players_to_scout=excluded.players_to_scout,players=excluded.players,games=excluded.games,completions=excluded.completions,pass_attempts=excluded.pass_attempts,pass_yards=excluded.pass_yards,pass_tds=excluded.pass_tds,rush_yards=excluded.rush_yards,rush_tds=excluded.rush_tds,total_plays=excluded.total_plays,yac=excluded.yac,air_yards=excluded.air_yards,updated_at=excluded.updated_at",
        args: [...r, now],
      });
    return Response.json({ ok: true, count: rs.length });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not seed college stats" }, { status: 500 });
  }
}
