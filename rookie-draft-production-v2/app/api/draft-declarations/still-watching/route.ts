import { ensureTursoSchema } from "@/lib/turso";
import { loadStillWatching } from "@/lib/returning-watch";

export const dynamic = "force-dynamic";

// GET ?draftClass=2027 -> players marked Returning, still watching. Game titles only, never the notes.
export async function GET(req: Request) {
  try {
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass")) || undefined;
    return Response.json({ players: await loadStillWatching(await ensureTursoSchema(), draftClass) });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not load returning players." }, { status: 500 });
  }
}
