// Sweep every draft class for prospects with no headshot and fill them from ESPN.
// Owner-only (proxy.ts blocks writes without the admin cookie). Works in batches so a call stays well
// under the function time limit; the client passes back `cursor` until `done` is true.
// Only empty headshots are filled: manual overrides and existing photos are never touched.
import { ensureTursoSchema, rows } from "@/lib/turso";
import { resolvePlayerMedia } from "@/lib/college-team";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH = 20;

export async function POST(req: Request) {
  try {
    const u = new URL(req.url);
    const cursor = Math.max(0, Number(u.searchParams.get("cursor")) || 0);
    const q = await ensureTursoSchema();
    const missing =
      "coalesce((select is_locked from draft_class_state s where s.draft_class=players.draft_class),0)=0 and (headshot_url is null or trim(headshot_url)='') and coalesce(headshot_source,'')<>'manual'";
    const batch = rows(
      await q.execute({
        sql: `select id,name,college,draft_class,espn_athlete_id,espn_source from players where ${missing} and id>? order by id limit ?`,
        args: [cursor, BATCH],
      }),
    );
    let filled = 0;
    const unresolved: any[] = [];
    for (let i = 0; i < batch.length; i += 5) {
      await Promise.all(
        batch.slice(i, i + 5).map(async (p: any) => {
          const m = await resolvePlayerMedia(String(p.name), String(p.college || "")).catch(() => null);
          if (!m?.url) {
            unresolved.push({
              id: p.id,
              name: p.name,
              college: p.college,
              draftClass: p.draft_class,
              reason: m?.reason || "lookup-failed",
            });
            return;
          }
          const keepEspn = p.espn_source === "manual";
          await q.execute({
            sql: `update players set headshot_url=?,headshot_source=?,espn_athlete_id=?,espn_source=?,updated_at=? where id=? and ${missing}`,
            args: [
              m.url,
              m.source || "ESPN",
              keepEspn ? p.espn_athlete_id : m.espnId || p.espn_athlete_id,
              keepEspn ? p.espn_source : m.espnId ? m.source : p.espn_source,
              new Date().toISOString(),
              p.id,
            ],
          });
          filled++;
        }),
      );
    }
    const next = batch.length ? Number(batch[batch.length - 1].id) : cursor;
    const remaining = Number(
      rows(await q.execute({ sql: `select count(*) as n from players where ${missing} and id>?`, args: [next] }))[0]
        ?.n || 0,
    );
    return Response.json({
      checked: batch.length,
      filled,
      unresolved,
      cursor: next,
      remaining,
      done: batch.length < BATCH || remaining === 0,
    });
  } catch (e: any) {
    return Response.json({ error: "Headshot backfill failed", detail: e?.message }, { status: 500 });
  }
}
