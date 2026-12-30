import { ensureTursoSchema, rows } from "@/lib/turso";
import {
  loadPrioritySources,
  savePrioritySources,
  parseSourceInput,
  priorityMatches,
} from "@/lib/draft-declarations-priority";
import { searchBackSource, searchHeadlines } from "@/lib/draft-declarations-scan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET -> the "check these sources first" list.
// GET ?try=@handle&draftClass=2027 -> read-only dry run of one X account (nothing saved), to check the reader works.
export async function GET(req: Request) {
  try {
    const u = new URL(req.url),
      t = u.searchParams.get("try");
    // Previews only: a dry run of the daytime headline search, decided players included, to see what it catches.
    if (t === "headlines" && process.env.VERCEL_ENV === "preview") {
      const day = (back: number) => new Date(Date.now() - back * 86400_000).toISOString().slice(0, 10);
      const back = Math.min(14, Math.max(1, Number(u.searchParams.get("days")) || 2));
      return Response.json(
        await searchHeadlines(Number(u.searchParams.get("draftClass")) || 2027, day(back), day(0), {
          includeDecided: true,
        }),
      );
    }
    if (t) {
      const src = parseSourceInput(t);
      if (!src || (src.kind !== "x" && process.env.VERCEL_ENV !== "preview"))
        return Response.json({ error: "try= takes an X handle" }, { status: 400 }); // web pages only on protected previews
      const draftClass = Number(u.searchParams.get("draftClass")) || 2027,
        c = await ensureTursoSchema();
      const ids = (
        rows(
          await c.execute({
            sql: "select id from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",
            args: [draftClass],
          }),
        ) as any[]
      ).map(r => Number(r.id));
      const r = await priorityMatches(draftClass, ids, [src]);
      return Response.json({
        report: r.sources[0],
        found: r.results.map(f => ({
          playerId: f.playerId,
          decision: f.decision,
          confidence: f.confidence,
          summary: f.summary,
        })),
      });
    }
    return Response.json({ sources: await loadPrioritySources() });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not load sources." }, { status: 500 });
  }
}

// POST {action:"add",input} | {action:"remove",id} | {action:"test",id,draftClass}
export async function POST(req: Request) {
  try {
    const x = await req.json().catch(() => ({})),
      c = await ensureTursoSchema();
    const list = await loadPrioritySources(c);
    if (x?.action === "add") {
      const src = parseSourceInput(String(x?.input || ""));
      if (!src)
        return Response.json(
          { error: "Enter an X handle (like @PeteThamel) or a public https link." },
          { status: 400 },
        );
      if (list.some(s => s.id === src.id))
        return Response.json({ error: src.label + " is already on the list." }, { status: 400 });
      const next = [...list, src];
      await savePrioritySources(c, next);
      return Response.json({ ok: true, sources: next });
    }
    if (x?.action === "remove") {
      const next = list.filter(s => s.id !== String(x?.id || ""));
      await savePrioritySources(c, next);
      return Response.json({ ok: true, sources: next });
    }
    if (x?.action === "test") {
      const src = list.find(s => s.id === String(x?.id || ""));
      if (!src) return Response.json({ error: "Source not found." }, { status: 404 });
      const draftClass = Number(x?.draftClass) || 2027;
      const ids = (
        rows(
          await c.execute({
            sql: "select id from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",
            args: [draftClass],
          }),
        ) as any[]
      ).map(r => Number(r.id));
      const r = await priorityMatches(draftClass, ids, [src]);
      const names = new Map(
        (
          rows(await c.execute({ sql: "select id,name from players where draft_class=?", args: [draftClass] })) as any[]
        ).map(p => [Number(p.id), String(p.name)]),
      );
      return Response.json({
        ok: true,
        report: r.sources[0],
        found: r.results.map(f => ({
          name: names.get(f.playerId) || "",
          decision: f.decision,
          confidence: f.confidence,
          summary: f.summary,
        })),
      });
    }
    if (x?.action === "searchback") {
      // One date window per call; the popup walks back through the windows and collects the results for review.
      const src = list.find(s => s.id === String(x?.id || ""));
      if (!src) return Response.json({ error: "Source not found." }, { status: 404 });
      const from = String(x?.from || "").slice(0, 10),
        to = String(x?.to || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
        return Response.json({ error: "from and to dates required" }, { status: 400 });
      try {
        return Response.json({ ok: true, ...(await searchBackSource(src, Number(x?.draftClass) || 2027, from, to)) });
      } catch (e: any) {
        const msg = String(e?.message || "Search failed");
        return Response.json({ error: msg }, { status: /\b(429|503)\b/.test(msg) ? 429 : 500 });
      }
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Request failed" }, { status: 500 });
  }
}
