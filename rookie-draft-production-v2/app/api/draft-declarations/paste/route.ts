import { ensureTursoSchema, rows } from "@/lib/turso";
import { MAX_PASTE, readPastedPosts, type PastePlayer } from "@/lib/draft-declarations-paste";

export const dynamic = "force-dynamic";

// POST {draftClass,text} -> undecided players named in pasted posts, for the review table. Saves nothing.
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({})),
      draftClass = Number(body?.draftClass),
      text = String(body?.text || "");
    if (!Number.isInteger(draftClass)) return Response.json({ error: "draftClass required" }, { status: 400 });
    if (!text.trim()) return Response.json({ error: "Paste at least one post." }, { status: 400 });
    if (text.length > MAX_PASTE)
      return Response.json(
        { error: "That's too much text at once. Paste it in a few smaller pieces." },
        { status: 400 },
      );
    const c = await ensureTursoSchema();
    const [players, tagged] = await Promise.all([
      c.execute({
        sql: "select id,name,position,college,draft_class from players where draft_class in (?,?)",
        args: [draftClass, draftClass + 1],
      }),
      c.execute("select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR')"),
    ]);
    const declared = new Set((rows(tagged) as any[]).map(r => Number(r.player_id)));
    const all = (rows(players) as any[]).map(p => ({
      id: Number(p.id),
      name: String(p.name),
      position: String(p.position),
      college: String(p.college || ""),
      status:
        Number(p.draft_class) !== draftClass
          ? `in your ${draftClass + 1} class`
          : declared.has(Number(p.id))
            ? "already Declared"
            : "",
    }));
    const status = new Map(all.map(p => [p.id, p.status]));
    const { posts, findings } = readPastedPosts(text, all as PastePlayer[]);
    return Response.json({
      posts,
      results: findings.filter(f => !status.get(f.playerId)),
      decided: findings.filter(f => status.get(f.playerId)).map(f => `${f.name} (${status.get(f.playerId)})`),
    });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not read that" }, { status: 500 });
  }
}
