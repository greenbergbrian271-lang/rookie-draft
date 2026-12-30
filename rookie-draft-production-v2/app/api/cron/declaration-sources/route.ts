import { runLightPass, inDeclarationWindow } from "@/lib/draft-declarations-auto";
import { withSourceRun } from "@/lib/source-runs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Automatic Search, quick version: every ~3 hours in Dec–Jan (several daily entries in vercel.json). Tracker, "check these
// sources first", and recent declare / return headlines.
async function run(req: Request) {
  try {
    if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
      return new Response("Unauthorized", { status: 401 });
    if (!inDeclarationWindow())
      return Response.json({ ok: true, skipped: "Outside the Dec 1 – Jan 31 declaration window." });
    const state = await runLightPass();
    return Response.json({ ok: true, state });
  } catch (e: any) {
    return Response.json({ error: "Declaration sources check failed", detail: e?.message }, { status: 500 });
  }
}
export const GET = withSourceRun("declaration-sources", run, b =>
  b?.skipped
    ? "Off-season (runs Dec 1 – Jan 31)"
    : b?.state
      ? `tracker ${b.state.tracker?.matched ?? 0} · your sources ${b.state.priority?.found ?? 0} found${b.state.priority?.failed?.length ? " · couldn't read " + b.state.priority.failed.join(", ") : ""} · ${b.state.autoDeclared || 0} auto-declared · ${b.state.newFindings || 0} for review`
      : null,
);
