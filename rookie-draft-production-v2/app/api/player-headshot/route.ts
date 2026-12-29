import { ensureTursoSchema, rows } from "@/lib/turso";
import { resolvePlayerMedia } from "@/lib/college-team";
export async function GET(req: Request) {
  try {
    const u = new URL(req.url),
      id = u.searchParams.get("id"),
      force = u.searchParams.get("refresh") === "1";
    if (!id) return Response.json({ error: "Missing player id" }, { status: 400 });
    const q = await ensureTursoSchema(),
      p: any = rows(await q.execute({ sql: "select * from players where id=?", args: [id] }))[0];
    if (!p) return Response.json({ error: "Player not found" }, { status: 404 });
    const m = await resolvePlayerMedia(String(p.name), String(p.college || "")),
      manualEspn = p.espn_source === "manual",
      manualHeadshot = p.headshot_source === "manual";
    if (!force && Number(p.draft_class) >= 2027 && p.headshot_url && p.jersey_number)
      return Response.json({
        url: p.headshot_url,
        logo: m.logo,
        jersey: p.jersey_number,
        espnId: p.espn_athlete_id,
        source: p.headshot_source || "ESPN",
        cached: true,
      });
    if (m.espnId || m.url || m.jersey) {
      const now = new Date().toISOString(),
        jersey = m.jersey || p.jersey_number || null,
        espnId = manualEspn ? p.espn_athlete_id : m.espnId || p.espn_athlete_id,
        espnSource = manualEspn ? p.espn_source : m.espnId ? m.source : p.espn_source,
        headshot = manualHeadshot ? p.headshot_url : m.url || p.headshot_url,
        headshotSource = manualHeadshot ? p.headshot_source : m.url ? m.source : p.headshot_source;
      const lock = rows(
        await q.execute({ sql: "select is_locked from draft_class_state where draft_class=?", args: [p.draft_class] }),
      )[0] as any;
      if (Number(lock?.is_locked || 0) !== 1)
        await q.execute({
          sql: "update players set espn_athlete_id=?,espn_source=?,headshot_url=?,headshot_source=?,jersey_number=?,jersey_source=case when ? is not null then ? else jersey_source end,jersey_updated_at=case when ? is not null then ? else jersey_updated_at end,updated_at=? where id=?",
          args: [espnId, espnSource, headshot, headshotSource, jersey, jersey, m.source, jersey, now, now, p.id],
        });
      return Response.json({
        url: headshot || null,
        logo: m.logo,
        jersey,
        espnId,
        source: headshotSource || m.source,
        cached: false,
      });
    }
    return Response.json({
      url: p.headshot_url || null,
      logo: m.logo,
      jersey: p.jersey_number || null,
      espnId: p.espn_athlete_id || null,
      reason: m.reason || "player-not-found",
    });
  } catch (e: any) {
    return Response.json({ error: "Could not resolve player card data", detail: e?.message }, { status: 500 });
  }
}
