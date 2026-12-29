import { fuzzyBeastSuggestions } from "@/lib/beast-match";
export async function POST(req: Request) {
  try {
    const { csvNames = [], sheetNames = [] } = await req.json();
    const map = new Set((sheetNames as string[]).map(n => n.trim().toLowerCase()));
    const unmatched = (csvNames as string[])
      .map((csvName, csvRowIndex) => ({ csvName: String(csvName || "").trim(), csvRowIndex }))
      .filter(x => x.csvName && !map.has(x.csvName.toLowerCase()))
      .map(x => ({ ...x, suggestions: fuzzyBeastSuggestions(x.csvName, sheetNames, 5) }));
    return Response.json({ unmatched, sheetPlayers: [...sheetNames].sort() });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "BEAST match failed" }, { status: 400 });
  }
}
