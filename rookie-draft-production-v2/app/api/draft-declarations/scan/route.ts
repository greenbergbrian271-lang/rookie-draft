import { trackerMatches, searchDecisions } from "@/lib/draft-declarations-scan";
import { priorityMatches } from "@/lib/draft-declarations-priority";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const ids: number[] = (Array.isArray(body?.playerIds) ? body.playerIds : []).map(Number).filter(Boolean);
    if (body?.phase === "tracker") {
      // Step 1: master tracker. Step 1b: "check these sources first" (gear settings), for players the tracker didn't cover.
      const draftClass = Number(body?.draftClass) || 2027,
        tm = await trackerMatches(draftClass, ids);
      const covered = new Set(tm.results.map((r: any) => Number(r.playerId)));
      const pr = await priorityMatches(
        draftClass,
        ids.filter(id => !covered.has(id)),
      ).catch(() => ({ sources: [], results: [] }));
      return Response.json({
        ...tm,
        results: [...tm.results, ...pr.results],
        priority: { sources: pr.sources, matched: pr.results.length },
      });
    }
    if (!ids.length) return Response.json({ error: "playerIds required" }, { status: 400 });
    return Response.json(await searchDecisions(ids));
  } catch (e: any) {
    const msg = String(e?.message || "Scan failed");
    return Response.json({ error: msg }, { status: /\b(429|503)\b/.test(msg) ? 429 : 500 });
  }
}
