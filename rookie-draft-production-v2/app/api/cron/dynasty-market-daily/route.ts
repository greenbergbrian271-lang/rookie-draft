import { withSourceRun } from "@/lib/source-runs";
import { loadKtcDataset, lastKtcFetchError } from "@/lib/ktc";

export const dynamic = "force-dynamic";

async function run(req: Request) {
  try {
    const auth = req.headers.get("authorization");
    if (process.env.CRON_SECRET && auth !== `Bearer ${process.env.CRON_SECRET}`)
      return new Response("Unauthorized", { status: 401 });
    const dataset = await loadKtcDataset(true);
    // The loader quietly falls back to the last saved values if KTC can't be fetched; report that as a failure.
    if (lastKtcFetchError || Date.now() - Date.parse(dataset.fetchedAt) > 3 * 3600 * 1000) {
      const asOf = new Date(dataset.fetchedAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "America/New_York",
      });
      return Response.json(
        {
          ok: false,
          error: `Could not refresh KTC (${lastKtcFetchError || "unknown error"}). Still using values from ${asOf}.`,
          fetchedAt: dataset.fetchedAt,
        },
        { status: 502 },
      );
    }
    return Response.json({ ok: true, players: dataset.players.length, fetchedAt: dataset.fetchedAt });
  } catch (e: unknown) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Could not snapshot dynasty market" },
      { status: 500 },
    );
  }
}
export const GET = withSourceRun("ktc", run, b => (b?.players ? `${b.players} players` : null));
