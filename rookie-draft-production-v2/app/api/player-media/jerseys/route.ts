import { fillMissingJerseys } from "@/lib/jersey-numbers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST only: this saves to players, so it needs the owner sign-in (see proxy.ts).
export async function POST() {
  try {
    return Response.json({ saved: await fillMissingJerseys() });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Could not update jersey numbers" },
      { status: 503 },
    );
  }
}
