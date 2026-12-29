import { recheckNews, recheckSources, returningPlayers } from "@/lib/draft-declarations-recheck";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Read-only re-check of players marked Returning (nothing is saved; approvals go through /overturn).
// GET ?draftClass=2027                  -> the players to check
// GET ?draftClass=2027&step=sources     -> tracker + "check these sources first"
// GET ?draftClass=2027&step=news&ids=.. -> news search for up to 8 players
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams,
      draftClass = Number(q.get("draftClass") || 0),
      step = q.get("step");
    if (!draftClass) return Response.json({ error: "draftClass required" }, { status: 400 });
    const players = await returningPlayers(draftClass);
    if (step === "sources") return Response.json(await recheckSources(draftClass, players));
    if (step === "news") {
      const ids = new Set((q.get("ids") || "").split(",").map(Number).filter(Boolean));
      return Response.json({ results: await recheckNews(players.filter(p => ids.has(p.id))) });
    }
    return Response.json({ draftClass, players });
  } catch (e: any) {
    const msg = String(e?.message || "Re-check failed");
    return Response.json({ error: msg }, { status: /\b(429|503)\b/.test(msg) ? 429 : 500 });
  }
}
