import { gameDefinition } from "@/lib/all-star-games";
import { runAllStarCheck } from "@/lib/all-star-check";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Dry run: shows what a check would find right now, without saving anything.
export async function GET(req: Request) {
  try {
    const requested = new URL(req.url).searchParams.get("gameKey") || "";
    if (requested && !gameDefinition(requested))
      return Response.json({ error: "Unknown all-star game." }, { status: 400 });
    return Response.json(await runAllStarCheck(requested, { dryRun: true }));
  } catch (e: unknown) {
    return Response.json(
      { error: e instanceof Error ? e.message : "All-star invite dry run failed." },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({})),
      requested = String(body?.gameKey || "");
    if (requested && !gameDefinition(requested))
      return Response.json({ error: "Unknown all-star game." }, { status: 400 });
    return Response.json(await runAllStarCheck(requested));
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "All-star invite scan failed." }, { status: 500 });
  }
}
