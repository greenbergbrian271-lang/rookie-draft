import { historyDays } from "@/lib/board-history";
import { boardAsOf } from "@/lib/board-history-server";
import { ensureTursoSchema } from "@/lib/turso";

export const dynamic = "force-dynamic";

// Without a day: the days this board was saved. With one: that board as it was.
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams,
      view = q.get("view") || "base",
      draftClass = Number(q.get("draftClass")),
      day = q.get("day");
    if (!Number.isInteger(draftClass)) return Response.json({ error: "draftClass required" }, { status: 400 });
    if (!day) {
      const days = await historyDays(await ensureTursoSchema(), draftClass, view);
      return Response.json({ draftClass, view, days: days.map(d => d.day).reverse() });
    }
    const board = await boardAsOf(draftClass, view, day);
    return board
      ? Response.json(board)
      : Response.json({ error: "This board was not saved on that date." }, { status: 404 });
  } catch (e: any) {
    return Response.json({ error: "Could not load the saved board", detail: e?.message }, { status: 500 });
  }
}
