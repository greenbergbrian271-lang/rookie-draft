import { ensureTursoSchema } from "@/lib/turso";
import { saveDecisionSources } from "@/lib/draft-declarations";

export const dynamic = "force-dynamic";

// POST {playerId,draftClass,decision,sources:[{outlet,url,headline}]} -> remembers the sources behind an applied decision.
export async function POST(req: Request) {
  try {
    const x = await req.json(),
      playerId = Number(x?.playerId),
      draftClass = Number(x?.draftClass),
      decision = String(x?.decision || "").toUpperCase();
    if (!playerId || !draftClass || (decision !== "DECLARED" && decision !== "RETURNING"))
      return Response.json({ error: "playerId, draftClass and decision are required" }, { status: 400 });
    const sources = (Array.isArray(x?.sources) ? x.sources : []).slice(0, 8).map((s: any) => ({
      outlet: String(s?.outlet || ""),
      url: String(s?.url || ""),
      headline: String(s?.headline || ""),
    }));
    const c = await ensureTursoSchema();
    await saveDecisionSources(c, playerId, draftClass, decision as "DECLARED" | "RETURNING", sources);
    return Response.json({ ok: true });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not save sources." }, { status: 500 });
  }
}
