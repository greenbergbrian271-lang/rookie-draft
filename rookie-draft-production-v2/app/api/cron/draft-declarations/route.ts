import { after } from "next/server";
import { withSourceRun } from "@/lib/source-runs";
import { runAutoCheck, chainNext, inDeclarationWindow, MAX_HOPS } from "@/lib/draft-declarations-auto";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Nightly Draft Declarations check. Scheduled in vercel.json for every night in December and January (3–4 AM Eastern).
// Finds decisions and queues them for review; it never changes a player on its own.
async function run(req: Request) {
  try {
    if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
      return new Response("Unauthorized", { status: 401 });
    const u = new URL(req.url),
      hop = Math.max(0, Math.min(MAX_HOPS, Number(u.searchParams.get("hop") || 0) || 0)),
      trigger = u.searchParams.get("trigger") === "manual" ? "manual" : "schedule";
    if (hop === 0 && trigger === "schedule" && !inDeclarationWindow())
      return Response.json({ ok: true, skipped: "Outside the Dec 1 – Jan 31 declaration window." });
    const backupPass = u.searchParams.get("pass") === "backup";
    const { state, chain } = await runAutoCheck({ hop, trigger, backupPass });
    if (chain) after(() => chainNext(u.origin, hop + 1, trigger));
    return Response.json({ ok: true, chained: chain, state });
  } catch (e: any) {
    return Response.json({ error: "Overnight declarations check failed", detail: e?.message }, { status: 500 });
  }
}
export const GET = withSourceRun("draft-declarations", run, b =>
  b?.skipped
    ? "Off-season (runs Dec 1 – Jan 31)"
    : b?.state
      ? `${b.state.autoDeclared || 0} auto-declared · ${b.state.newFindings || 0} for review · ${b.state.webSearched || 0} web-checked` +
        (b.state.stopped ? ` · ${b.state.stopped}` : "")
      : null,
);
