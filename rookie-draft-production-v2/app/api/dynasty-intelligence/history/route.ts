import { loadLeagueHistory, loadTradeTree } from "@/lib/league-history";

export const maxDuration = 60;

// GET ?league=<integration key>            -> trades, traded-pick paths and all-time manager history
// GET ?league=<integration key>&trade=<id>  -> one trade's full tree (what each side turned it into)
export async function GET(req: Request) {
  const u = new URL(req.url),
    key = u.searchParams.get("league") || "",
    trade = u.searchParams.get("trade");
  if (!key) return Response.json({ error: "league is required" }, { status: 400 });
  try {
    if (trade) {
      const tree = await loadTradeTree(key, trade);
      return tree ? Response.json(tree) : Response.json({ error: "Trade not found" }, { status: 404 });
    }
    return Response.json(await loadLeagueHistory(key), {
      headers: { "Cache-Control": "s-maxage=600, stale-while-revalidate=600" },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "League history unavailable" },
      { status: 500 },
    );
  }
}
