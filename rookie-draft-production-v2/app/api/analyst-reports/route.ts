import { ensureTursoSchema, rows } from "@/lib/turso";
import { analystTableReady, checkAnalystUpload, findAnalystRow } from "@/lib/analyst-reports";
import { playerNameKey } from "@/lib/player-name";

export const maxDuration = 60;
const fail = (e: unknown, status = 400) =>
  Response.json({ error: e instanceof Error ? e.message : "Something went wrong" }, { status });

// GET -> what has been uploaded, per analyst and class.
export async function GET() {
  try {
    const c = await ensureTursoSchema();
    if (!(await analystTableReady(c))) return Response.json({ uploads: [] });
    return Response.json({
      uploads: rows(
        await c.execute(
          "select analyst,max(analyst_name) name,max(outlet) outlet,max(x_handle) x,draft_class draftClass,group_concat(distinct position) positions,count(*) players,sum(report is not null) reports,max(uploaded_at) uploadedAt from analyst_reports group by analyst,draft_class order by draft_class desc,name",
        ),
      ),
    });
  } catch (e) {
    return fail(e, 500);
  }
}

// POST {analyst,outlet,x,source,draftClass,rows} -> checks the rows against the site's players. With ?save=1 it also saves,
// replacing that analyst's earlier rows for the same class and positions, so a WR video doesn't wipe out his RBs.
export async function POST(req: Request) {
  let upload;
  try {
    upload = checkAnalystUpload(await req.json().catch(() => null));
  } catch (e) {
    return fail(e);
  }
  const { analyst, source, draftClass, rows: list } = upload;
  try {
    const c = await ensureTursoSchema(),
      positions = [...new Set(list.map(r => r.position))];
    const players = (
      rows(
        await c.execute({ sql: "select name,position,college from players where draft_class=?", args: [draftClass] }),
      ) as unknown as { name: string; position: string; college: string | null }[]
    ).filter(p => positions.includes(p.position));
    const missing = players.filter(p => !findAnalystRow(p, list));
    const result = {
      analyst: analyst.name,
      draftClass,
      positions,
      total: list.length,
      reports: list.filter(r => r.report).length,
      players: players.length,
      matched: players.length - missing.length,
      missing: missing.map(p => `${p.name} (${p.position}, ${p.college || "no school"})`),
      saved: false,
    };
    if (new URL(req.url).searchParams.get("save") === "1") {
      const now = new Date().toISOString();
      await analystTableReady(c, true);
      await c.batch(
        [
          {
            sql: `delete from analyst_reports where analyst=? and draft_class=? and position in (${positions.map(() => "?").join(",")})`,
            args: [analyst.key, draftClass, ...positions],
          },
          {
            sql: "update analyst_reports set analyst_name=?,outlet=?,x_handle=? where analyst=?",
            args: [analyst.name, analyst.outlet || null, analyst.x || null, analyst.key],
          },
          ...list.map(r => ({
            sql: "insert into analyst_reports(analyst,analyst_name,outlet,draft_class,name_key,name,position,college,position_rank,overall_rank,grade,report,uploaded_at,x_handle,source_title,source_url,clip_seconds) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            args: [
              analyst.key,
              analyst.name,
              analyst.outlet || null,
              draftClass,
              playerNameKey(r.name),
              r.name,
              r.position,
              r.college,
              r.positionRank,
              r.overallRank,
              r.grade,
              r.report,
              now,
              analyst.x || null,
              source.title,
              source.url,
              r.clipSeconds,
            ],
          })),
        ],
        "write",
      );
      result.saved = true;
    }
    return Response.json(result);
  } catch (e) {
    return fail(e, 500);
  }
}

export async function DELETE(req: Request) {
  const q = new URL(req.url).searchParams,
    analyst = q.get("analyst"),
    draftClass = Number(q.get("draftClass"));
  if (!analyst || !draftClass) return fail(new Error("analyst and draftClass are required"));
  try {
    const c = await ensureTursoSchema();
    await c.execute({
      sql: "delete from analyst_reports where analyst=? and draft_class=?",
      args: [analyst, draftClass],
    });
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e, 500);
  }
}
