import { ensureTursoSchema, rows } from "@/lib/turso";
import { preDraftGrade, workbookScoutingGrade } from "@/lib/scouting-formulas";
type Pos = "QB" | "RB" | "WR" | "TE";
export async function POST() {
  try {
    const q = await ensureTursoSchema(),
      players = rows(
        await q.execute(
          "select id,name,position,watch_order from players where draft_class=2027 and scouting_status='WATCHED'",
        ),
      ),
      evals = rows(await q.execute("select player_id,category,value,commentary from evaluations"));
    const by = new Map<number, Record<string, any>>();
    for (const e of evals) {
      const o = by.get(Number(e.player_id)) || {};
      o[e.category] = e.value ?? e.commentary;
      by.set(Number(e.player_id), o);
    }
    const film: Record<Pos, string[]> = {
      QB: [
        "Arm Strength",
        "Arm Velocity",
        "Accuracy",
        "Decision Making",
        "Poise + OOS",
        "Mechanics",
        "Mobility",
        "Leadership",
        "Size",
      ],
      RB: [
        "Vision",
        "Carrying",
        "Elusiveness",
        "Big Play Speed",
        "Spatial Awareness/Patience",
        "Body Control/Contact Balance",
        "Mentality/Effort",
        "Receiving",
        "Pass Blocking",
      ],
      WR: ["Catching", "Route Running", "Elusiveness", "Game Speed", "Competitiveness", "Size", "Blocking"],
      TE: ["Catching", "Route Running", "Blocking", "Athleticism", "Competitiveness", "Size", "Versatility"],
    };
    let updated = 0;
    for (const pos of ["QB", "RB", "WR", "TE"] as Pos[]) {
      const list = players
        .filter((p: any) => p.position === pos)
        .map((p: any) => {
          const v = by.get(Number(p.id)) || {},
            sg = workbookScoutingGrade(
              pos,
              film[pos].map(k => Number(v[k])),
              v,
            ),
            pg = sg == null ? null : preDraftGrade(pos, sg, null, null, v["Early Declare"] ?? false);
          return { ...p, grade: pg ?? sg ?? -Infinity };
        })
        .sort((a: any, b: any) => b.grade - a.grade || Number(a.watch_order) - Number(b.watch_order));
      for (let i = 0; i < list.length; i++) {
        await q.execute({
          sql: "update players set watch_order=?,updated_at=? where id=?",
          args: [i + 1, new Date().toISOString(), Number(list[i].id)],
        });
        updated++;
      }
    }
    return Response.json({ updated });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Scouting sort failed" }, { status: 500 });
  }
}
