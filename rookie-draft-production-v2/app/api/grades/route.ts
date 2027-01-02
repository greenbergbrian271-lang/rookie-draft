import { ensureTursoSchema, rows } from "@/lib/turso";
import { loadScoutingGlossary } from "@/lib/scouting-glossary-store";
import { loadBoardGradeRows } from "@/lib/scouting-board-grades";
import { findHistoricalScoutingSnapshot, historicalGradeData } from "@/lib/historical-scouting";
import { getNflDraftPicks, normalizeDraftName } from "@/lib/nfl-draft-results";

export async function GET(req: Request) {
  try {
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 2027);
    const db = await ensureTursoSchema();
    if (draftClass < 2027) {
      const players = rows(
        await db.execute({
          sql: "select id,name,position,college,draft_class,scouting_status,watch_order,headshot_url from players where draft_class=? and position in ('QB','RB','WR','TE') order by coalesce(watch_order,9999),id",
          args: [draftClass],
        }),
      ) as any[];
      const picks = await getNflDraftPicks(draftClass),
        pickMap = new Map(picks.map(p => [normalizeDraftName(p.name), p]));
      const historical = players
        .map((p: any) => {
          const snapshot = findHistoricalScoutingSnapshot(draftClass, String(p.position), String(p.name));
          const gd = historicalGradeData(snapshot);
          const draftField = snapshot?.fields?.find((f: any) => String(f.label).trim() === "Draft Result")?.value;
          const pick = pickMap.get(normalizeDraftName(p.name));
          const finalGrade = gd.final,
            preDraftGrade = gd.pre;
          return {
            ...p,
            scoutingGrade: gd.scouting,
            productionGrade: gd.production,
            analyticalGrade: gd.analytical,
            preDraftGrade,
            finalGrade,
            authoritativeGrade: finalGrade ?? preDraftGrade ?? gd.scouting ?? null,
            gradeSource: finalGrade != null ? "Final" : "Pre-Draft",
            draftResult:
              String(
                draftField ??
                  (pick
                    ? Math.floor((pick.overall - 1) / 32) +
                      1 +
                      "." +
                      String(((pick.overall - 1) % 32) + 1).padStart(2, "0") +
                      ", " +
                      pick.team
                    : ""),
              ) || null,
            draftTeam: pick?.team || null,
            historicalOrder: Number(p.watch_order) || null,
            hasHistoricalSnapshot: Boolean(snapshot),
          };
        })
        .filter((p: any) => draftClass <= 2021 || p.hasHistoricalSnapshot);
      return Response.json(historical);
    }
    return Response.json(await loadBoardGradeRows(db, draftClass, await loadScoutingGlossary(db)));
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not calculate grades" }, { status: 500 });
  }
}
