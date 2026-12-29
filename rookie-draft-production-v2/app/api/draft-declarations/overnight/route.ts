import { after } from "next/server";
import { ensureTursoSchema, rows } from "@/lib/turso";
import {
  ensureAutoTables,
  loadPending,
  loadLastRun,
  runAutoCheck,
  chainNext,
  inDeclarationWindow,
  feedStatus,
  markFeedSeen,
  loadLightRun,
} from "@/lib/draft-declarations-auto";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET ?draftClass=2027 -> decisions the overnight check found that are waiting for review, plus the last run's summary.
export async function GET(req: Request) {
  try {
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 0);
    if (!draftClass) return Response.json({ error: "draftClass required" }, { status: 400 });
    const c = await ensureTursoSchema();
    const [pending, lastRun, feed, light] = await Promise.all([
      loadPending(c, draftClass),
      loadLastRun(c),
      feedStatus(c, draftClass),
      loadLightRun(c),
    ]);
    return Response.json({
      draftClass,
      pending,
      lastRun: lastRun && lastRun.draftClass === draftClass ? lastRun : null,
      inWindow: inDeclarationWindow(),
      feed,
      light: light && light.draftClass === draftClass ? light : null,
    });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not load overnight results." }, { status: 500 });
  }
}

// POST {action:"reviewed",draftClass,playerIds} -> clears findings you've looked at (the same call won't come back).
// POST {action:"run"} -> run the check now instead of waiting for tonight (owner only; writes require sign-in).
export async function POST(req: Request) {
  try {
    const x = await req.json().catch(() => ({}));
    if (x?.action === "run") {
      const { state, chain } = await runAutoCheck({ hop: 0, trigger: "manual" });
      if (chain) after(() => chainNext(new URL(req.url).origin, 1, "manual"));
      return Response.json({ ok: true, chained: chain, state });
    }
    if (x?.action === "seen") {
      const draftClass = Number(x?.draftClass);
      if (!draftClass) return Response.json({ error: "draftClass required" }, { status: 400 });
      const c = await ensureTursoSchema();
      return Response.json({ ok: true, seenAt: await markFeedSeen(c, draftClass) });
    }
    if (x?.action === "reviewed") {
      const draftClass = Number(x?.draftClass),
        ids = (Array.isArray(x?.playerIds) ? x.playerIds : []).map(Number).filter(Boolean);
      if (!draftClass || !ids.length)
        return Response.json({ error: "draftClass and playerIds required" }, { status: 400 });
      const c = await ensureTursoSchema();
      await ensureAutoTables(c);
      const now = new Date().toISOString();
      await c.batch(
        ids.map((id: number) => ({
          sql: "update draft_declaration_pending set status='reviewed',reviewed_at=? where player_id=? and draft_class=? and status='pending'",
          args: [now, id, draftClass],
        })),
        "write",
      );
      const left = rows(
        await c.execute({
          sql: "select count(*) as n from draft_declaration_pending where draft_class=? and status='pending'",
          args: [draftClass],
        }),
      )[0] as any;
      return Response.json({ ok: true, reviewed: ids.length, remaining: Number(left?.n || 0) });
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Request failed" }, { status: 500 });
  }
}
