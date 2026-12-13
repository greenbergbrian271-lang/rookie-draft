import { loadLeagueEntries } from "@/lib/in-season-leagues";
import { loadSeasonOdds } from "@/lib/season-odds";

export const maxDuration = 60;

// Playoff, bye, title and rookie-draft-slot odds for every head-to-head league (guillotine leagues are skipped).
export async function GET() {
  const entries = await loadLeagueEntries();
  const leagues = await Promise.all(entries.filter((e: any) => e.type !== "Guillotine").map((entry: any) => loadSeasonOdds(String(entry.id), { entry })));
  return Response.json({ leagues, fetchedAt: new Date().toISOString() }, { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate=300" } });
}
