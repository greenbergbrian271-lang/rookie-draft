import { historyProblem } from "@/lib/board-history";
import { saveAllBoards } from "@/lib/board-history-server";
import { withSourceRun } from "@/lib/source-runs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every night before the daily backup: saves each Final Draft Board for the day that just ended.
async function run(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`)
    return new Response("Unauthorized", { status: 401 });
  // Previews share the live database, so only the live site may save history.
  if (process.env.VERCEL_ENV === "preview") return new Response("Unauthorized", { status: 401 });
  try {
    const result = await saveAllBoards(),
      problem = historyProblem(result);
    return Response.json(problem ? { ...result, error: problem } : result, { status: problem ? 500 : 200 });
  } catch (e: any) {
    return Response.json({ error: "Boards were not saved: " + (e?.message || "unknown error") }, { status: 500 });
  }
}
export const GET = withSourceRun("board-history", run, b =>
  b?.boards ? `${b.boards.length} boards · ${b.boards[0].players} players · saved as ${b.day}` : null,
);
