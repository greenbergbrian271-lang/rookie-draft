import { withSourceRun } from "@/lib/source-runs";
import { syncFullSeason } from "@/lib/college-football-sync";
async function run(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("Unauthorized", { status: 401 });
  try {
    return Response.json({ ok: true, ...(await syncFullSeason()) });
  } catch (e: any) {
    return Response.json({ ok: false, error: e?.message }, { status: 500 });
  }
}
export const GET = withSourceRun("college-football", run, b =>
  b?.events != null ? `Full season · ${b.events} games` : null,
);
