import { historyProblem, historyStatus } from "@/lib/board-history";
import { activeDraftClass, saveAllBoards } from "@/lib/board-history-server";
import { withSourceRun } from "@/lib/source-runs";
import { ensureTursoSchema } from "@/lib/turso";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    const c = await ensureTursoSchema();
    return Response.json({
      ...(await historyStatus(c, await activeDraftClass(c))),
      canSave: process.env.VERCEL_ENV !== "preview",
    });
  } catch (e: any) {
    return Response.json({ error: "Could not load board history", detail: e?.message }, { status: 500 });
  }
}

// "Save now" and "This is right, save it" on Data Health. Owner only (proxy.ts).
const save = withSourceRun(
  "board-history",
  async (req: Request) => {
    try {
      const { confirm } = await req.json().catch(() => ({}));
      const result = await saveAllBoards(confirm && typeof confirm === "object" ? confirm : undefined),
        problem = historyProblem(result);
      return Response.json(problem ? { ...result, error: problem } : result, { status: problem ? 500 : 200 });
    } catch (e: any) {
      return Response.json({ error: "Boards were not saved: " + (e?.message || "unknown error") }, { status: 500 });
    }
  },
  b => (b?.boards ? `${b.boards.length} boards · ${b.boards[0].players} players · saved as ${b.day}` : null),
);
export async function POST(req: Request) {
  // Previews share the live database, so only the live site may save history.
  if (process.env.VERCEL_ENV === "preview")
    return Response.json({ error: "History is only saved on the live site, not on previews." }, { status: 403 });
  return save(req);
}
