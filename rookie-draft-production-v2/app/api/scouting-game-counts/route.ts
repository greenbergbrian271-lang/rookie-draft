import { ensureTursoSchema, rows } from "@/lib/turso";

// GET ?draftClass=2027 -> {playerId: games watched}. Counts only, so a locked preview can show the right number without the notes.
export async function GET(req: Request) {
  const draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 2027);
  try {
    const c = await ensureTursoSchema();
    const r = rows(
      await c.execute({
        sql: "select s.player_id as id,count(*) as n from scouting_sessions s join players p on p.id=s.player_id where p.draft_class=? group by s.player_id",
        args: [draftClass],
      }),
    );
    return Response.json(Object.fromEntries(r.map((x: any) => [String(x.id), Number(x.n)])));
  } catch {
    return Response.json({ error: "Game counts are unavailable" }, { status: 500 });
  }
}
