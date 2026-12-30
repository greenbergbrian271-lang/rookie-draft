import { moveDueReturningPlayers } from "@/lib/returning-watch";
import { withSourceRun } from "@/lib/source-runs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every night, after the daily backup: from February 1, moves "Returning, still watching" players to the next class once
// none of their team's games is in Need to Grade or In Progress. Runs all year, because a blocked player can wait for months.
async function run(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return new Response("Unauthorized", { status: 401 });
  try {
    return Response.json({ ok: true, ...(await moveDueReturningPlayers()) });
  } catch (e: any) {
    return Response.json({ error: "Returning-player move failed", detail: e?.message }, { status: 500 });
  }
}
export const GET = withSourceRun("returning-moves", run, b =>
  b
    ? `${b.moved?.length || 0} moved · ${b.blocked?.length || 0} waiting on Game Notes · ${b.watching || 0} still watching`
    : null,
);
