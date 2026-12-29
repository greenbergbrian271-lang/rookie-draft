import { withSourceRun } from "@/lib/source-runs";
import { syncUpcomingWeek } from "@/lib/college-football-sync";
import { fillMissingJerseys } from "@/lib/jersey-numbers";
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("Unauthorized", { status: 401 });
  try {
    const week = await syncUpcomingWeek();
    // A roster problem must not mark the schedule update as failed.
    const jerseys = (await fillMissingJerseys().catch(() => [])).length;
    return Response.json({ ok: true, ...week, jerseys });
  } catch (e: any) {
    return Response.json({ ok: false, error: e?.message }, { status: 500 });
  }
}
export const GET = withSourceRun("college-football", run, b =>
  b?.events != null ? `${b.events} games synced${b.jerseys ? ` · ${b.jerseys} jersey numbers added` : ""}` : null,
);
