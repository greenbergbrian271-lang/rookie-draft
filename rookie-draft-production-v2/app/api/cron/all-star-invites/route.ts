import { ensureTursoSchema } from "@/lib/turso";
import { runAllStarCheck } from "@/lib/all-star-check";
import { withSourceRun } from "@/lib/source-runs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALL_STAR_AUTO_KEY = "all_star_auto_last_run";
// Invite season: Dec 1 through Feb 5 (Eastern), which covers every game through the East-West Bowl.
function inInviteWindow(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric" })
      .formatToParts(d)
      .map(x => [x.type, x.value]),
  );
  const m = Number(p.month),
    day = Number(p.day);
  return m === 12 || m === 1 || (m === 2 && day <= 5);
}

// Nightly all-star invite check (~2:30 AM ET, scheduled in vercel.json). Runs the same check as the "Check invites" button,
// and runs before the overnight declarations check so new all-star invitees already count as declared.
async function run(req: Request) {
  try {
    if (process.env.CRON_SECRET && req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
      return new Response("Unauthorized", { status: 401 });
    if (!inInviteWindow() && new URL(req.url).searchParams.get("force") !== "1")
      return Response.json({ ok: true, skipped: "Outside the Dec 1 – Feb 5 all-star invite window." });
    const r = await runAllStarCheck("");
    const summary = {
      checkedAt: r.checkedAt,
      totalAdded: r.totalAdded,
      totalMatched: r.totalMatched,
      added: r.results.flatMap((g: any) => (g.addedPlayers || []).map((p: any) => ({ ...p, game: g.name }))),
      failures: r.results.flatMap((g: any) =>
        (g.sourceSummary || []).filter((s: any) => !s.ok && !s.loginRequired).map((s: any) => g.name + " " + s.kind),
      ),
    };
    const c = await ensureTursoSchema();
    await c.execute({
      sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
      args: [ALL_STAR_AUTO_KEY, JSON.stringify(summary), r.checkedAt],
    });
    return Response.json({ ok: true, ...summary });
  } catch (e: any) {
    return Response.json({ error: "Overnight all-star check failed", detail: e?.message }, { status: 500 });
  }
}
export const GET = withSourceRun("all-star-invites", run, b =>
  b?.skipped
    ? "Off-season (runs Dec 1 – Feb 5)"
    : b?.ok
      ? `${b.totalAdded || 0} new invite${b.totalAdded === 1 ? "" : "s"}${b.failures?.length ? " · couldn't read " + b.failures.length + " page" + (b.failures.length === 1 ? "" : "s") : ""}`
      : null,
);
