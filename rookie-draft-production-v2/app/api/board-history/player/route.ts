import { playerHistory } from "@/lib/board-history";
import { LEAGUE_SHORT_LABELS } from "@/lib/final-board";
import { getIntegrations } from "@/lib/integrations";
import { ensureTursoSchema, rows } from "@/lib/turso";

export const dynamic = "force-dynamic";

/** A player's rank on one board, a point per saved day, for the chart on his card. */
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams,
      id = Number(q.get("id")),
      view = q.get("view") || "base";
    if (!Number.isInteger(id) || id < 1) return Response.json({ error: "Player required" }, { status: 400 });
    const c = await ensureTursoSchema(),
      player = rows(await c.execute({ sql: "select draft_class from players where id=?", args: [id] }))[0] as any;
    if (!player) return Response.json({ error: "Player not found" }, { status: 404 });
    const [points, integrations] = await Promise.all([
      playerHistory(c, Number(player.draft_class), view, id),
      getIntegrations(),
    ]);
    return Response.json({
      view,
      points,
      views: [
        { key: "base", label: "Base" },
        { key: "tep", label: "TE Premium" },
        ...integrations.sleeper.leagues
          .filter(l => l.enabled !== false)
          .map(l => ({ key: "league:" + l.key, label: LEAGUE_SHORT_LABELS[l.key] || l.name })),
      ],
    });
  } catch (e: any) {
    return Response.json({ error: "Could not load his rank history", detail: e?.message }, { status: 500 });
  }
}
