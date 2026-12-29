import { ensureTursoSchema, rows } from "@/lib/turso";
import { safeHttpsUrl } from "@/lib/all-star-games";
import { trackerKey, defaultTrackerUrl } from "@/lib/draft-declarations";

export const dynamic = "force-dynamic";

// GET ?draftClass=2027 -> {draftClass,url,updatedAt}. The link is saved per draft class so each year can point at a new tracker.
export async function GET(req: Request) {
  try {
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass") || 2027),
      c = await ensureTursoSchema();
    const r = rows(
      await c.execute({ sql: "select value,updated_at from settings where key=?", args: [trackerKey(draftClass)] }),
    )[0] as any;
    const saved = r ? String(r.value || "") : null;
    return Response.json({
      draftClass,
      url: saved !== null ? saved : defaultTrackerUrl(draftClass),
      updatedAt: r?.updated_at || null,
    });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not load tracker link." }, { status: 500 });
  }
}

// PATCH {draftClass,url} -> saves the link; a blank url clears it.
export async function PATCH(req: Request) {
  try {
    const x = await req.json(),
      draftClass = Number(x?.draftClass);
    if (!draftClass) return Response.json({ error: "draftClass required" }, { status: 400 });
    const url = safeHttpsUrl(x?.url, true);
    if (url == null) return Response.json({ error: "The tracker link must be a public HTTPS URL." }, { status: 400 });
    const c = await ensureTursoSchema(),
      now = new Date().toISOString();
    await c.execute({
      sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
      args: [trackerKey(draftClass), url, now],
    });
    return Response.json({ ok: true, draftClass, url, updatedAt: now });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not save tracker link." }, { status: 500 });
  }
}
