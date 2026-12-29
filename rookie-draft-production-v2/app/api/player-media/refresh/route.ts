import { ensureTursoSchema, rows } from "@/lib/turso";
import { resolvePlayerMedia } from "@/lib/college-team";
export async function POST(req: Request) {
  try {
    const secret = process.env.REBUILD_SECRET || process.env.CRON_SECRET;
    if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`)
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    const u = new URL(req.url),
      position = u.searchParams.get("position"),
      valid = position && ["QB", "RB", "WR", "TE"].includes(position),
      q = await ensureTursoSchema(),
      ps = rows(
        await q.execute({
          sql: valid
            ? "select * from players where draft_class=2027 and position=? and (jersey_number is null or headshot_url is null) order by college,watch_order"
            : "select * from players where draft_class=2027 and (jersey_number is null or headshot_url is null) order by college,position,watch_order",
          args: valid ? [position] : [],
        }),
      );
    let updated = 0,
      unmatched = 0;
    const unresolved: any[] = [];
    for (const p of ps) {
      const m = await resolvePlayerMedia(String(p.name), String(p.college || "")),
        manualEspn = p.espn_source === "manual",
        manualHeadshot = p.headshot_source === "manual";
      if (!m.espnId && !m.url && !m.jersey) {
        unmatched++;
        unresolved.push({ id: p.id, name: p.name, college: p.college, reason: m.reason });
        continue;
      }
      const jersey = m.jersey || p.jersey_number || null,
        now = new Date().toISOString(),
        espnId = manualEspn ? p.espn_athlete_id : m.espnId || p.espn_athlete_id,
        espnSource = manualEspn ? p.espn_source : m.espnId ? m.source : p.espn_source,
        headshot = manualHeadshot ? p.headshot_url : m.url || p.headshot_url,
        headshotSource = manualHeadshot ? p.headshot_source : m.url ? m.source : p.headshot_source;
      await q.execute({
        sql: "update players set espn_athlete_id=?,espn_source=?,headshot_url=?,headshot_source=?,jersey_number=?,jersey_source=case when ? is not null then ? else jersey_source end,jersey_updated_at=case when ? is not null then ? else jersey_updated_at end,updated_at=? where id=?",
        args: [espnId, espnSource, headshot, headshotSource, jersey, jersey, m.source, jersey, now, now, p.id],
      });
      updated++;
    }
    return Response.json({ checked: ps.length, updated, unmatched, unresolved, position: valid ? position : "ALL" });
  } catch (e: any) {
    return Response.json({ error: "Player media refresh failed", detail: e?.message }, { status: 500 });
  }
}
