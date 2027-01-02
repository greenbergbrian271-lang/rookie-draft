import { boardMoves } from "@/lib/board-history-server";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams,
      since = q.get("since");
    return Response.json(
      await boardMoves(q.get("view") || "base", since === "month" || since === "visit" ? since : "week"),
    );
  } catch (e: any) {
    return Response.json({ error: "Could not work out what moved", detail: e?.message }, { status: 500 });
  }
}
