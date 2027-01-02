import { recordVisit } from "@/lib/board-history";
import { ensureTursoSchema } from "@/lib/turso";

export const dynamic = "force-dynamic";

// The Final Draft Board calls this when it opens, for "since my last visit". Owner only (proxy.ts).
export async function POST() {
  // Previews share the live database, so looking at a preview doesn't count as a visit.
  if (process.env.VERCEL_ENV === "preview") return Response.json({ ok: true, recorded: false });
  try {
    await recordVisit(await ensureTursoSchema());
    return Response.json({ ok: true, recorded: true });
  } catch (e: any) {
    return Response.json({ error: "Could not record the visit", detail: e?.message }, { status: 500 });
  }
}
