import { qbCalculated, rbCalculated, wrCalculated, teCalculated } from "@/lib/workbook-formulas";
export async function POST(req: Request) {
  try {
    const { position, player, team } = await req.json();
    const fn =
      position === "QB"
        ? qbCalculated
        : position === "RB"
          ? rbCalculated
          : position === "WR"
            ? wrCalculated
            : position === "TE"
              ? teCalculated
              : null;
    if (!fn) return Response.json({ error: "Position must be QB, RB, WR, or TE" }, { status: 400 });
    return Response.json({ position, calculated: fn(player || {}, team || {}) });
  } catch (e: any) {
    return Response.json({ error: "Could not calculate workbook metrics", detail: e?.message }, { status: 400 });
  }
}
