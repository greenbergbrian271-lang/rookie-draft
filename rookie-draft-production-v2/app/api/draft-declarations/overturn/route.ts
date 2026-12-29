import { ensureTursoSchema, rows } from "@/lib/turso";
import { recordAudit } from "@/lib/audit";
import { ensureDecisionSources, saveDecisionSources, hostOf } from "@/lib/draft-declarations";
import { POST as moveToNextClass } from "@/app/api/returning-player/route";

export const dynamic = "force-dynamic";
const parse = (raw: any) => {
  try {
    return JSON.parse(String(raw || "{}"));
  } catch {
    return {};
  }
};

// POST {playerId,draftClass,to:"RETURNING"|"DECLARED",sourceUrl?,sources?:[{outlet,url,headline}]}
// draftClass is the class the decision was made in (the class the player is declaring out of / returning from).
export async function POST(req: Request) {
  try {
    const body = await req.json(),
      playerId = Number(body?.playerId),
      draftClass = Number(body?.draftClass),
      to = String(body?.to || "").toUpperCase();
    if (!playerId || !draftClass || (to !== "RETURNING" && to !== "DECLARED"))
      return Response.json(
        { error: "playerId, draftClass and to (RETURNING or DECLARED) are required" },
        { status: 400 },
      );
    const c = await ensureTursoSchema(),
      now = new Date().toISOString();
    await ensureDecisionSources(c);
    const sourceUrl = String(body?.sourceUrl || "").trim();
    const sources = (Array.isArray(body?.sources) ? body.sources : [])
      .slice(0, 8)
      .map((s: any) => ({
        outlet: String(s?.outlet || ""),
        url: String(s?.url || ""),
        headline: String(s?.headline || ""),
      }))
      .filter((s: any) => s.url);
    const newSource = async (decision: "DECLARED" | "RETURNING") => {
      await saveDecisionSources(
        c,
        playerId,
        draftClass,
        decision,
        sources.length ? sources : sourceUrl ? [{ outlet: hostOf(sourceUrl) || "Source", url: sourceUrl }] : [],
      ).catch(() => {});
    };
    const player: any = rows(await c.execute({ sql: "select * from players where id=?", args: [playerId] }))[0];
    if (!player) return Response.json({ error: "Player not found" }, { status: 404 });

    if (to === "RETURNING") {
      // Declared -> Returning: drop the declared status, then run the normal returning-player move.
      if (Number(player.draft_class) !== draftClass)
        return Response.json(
          { error: `${player.name} is no longer in the ${draftClass} class. Refresh and try again.` },
          { status: 409 },
        );
      const tags = rows(
        await c.execute({
          sql: "select tag,detail from workflow_tags where player_id=? and tag in ('DECLARES','ALL_STAR')",
          args: [playerId],
        }),
      ) as any[];
      if (!tags.length) return Response.json({ error: `${player.name} is not marked as declared.` }, { status: 409 });
      const declares = tags.find(t => t.tag === "DECLARES");
      if (declares)
        await c.execute({ sql: "delete from workflow_tags where player_id=? and tag='DECLARES'", args: [playerId] });
      const res = await moveToNextClass(
        new Request("http://internal/api/returning-player", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId, fromDraftClass: draftClass }),
        }),
      );
      const out: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (declares)
          await c.execute({
            sql: "insert into workflow_tags(player_id,tag,detail,updated_at) values(?,?,?,?) on conflict(player_id,tag) do update set detail=excluded.detail,updated_at=excluded.updated_at",
            args: [playerId, "DECLARES", declares.detail ?? null, now],
          });
        return Response.json(
          { error: out.error || "Could not move the player to returning.", detail: out.detail },
          { status: res.status || 500 },
        );
      }
      await recordAudit(c, {
        action: "DECISION_OVERTURNED",
        entityType: "player",
        entityId: playerId,
        summary: `${player.name} · Declared → Returning (moved to ${out.toDraftClass})`,
        before: { decision: "DECLARED", draftClass },
        after: { decision: "RETURNING", draftClass: out.toDraftClass },
      });
      await newSource("RETURNING");
      return Response.json({
        ok: true,
        to: "RETURNING",
        toDraftClass: out.toDraftClass,
        preservedScoutingNotes: out.preservedScoutingNotes || 0,
      });
    }

    // Returning -> Declared: bring him back into the original class with his archived report, then mark him declared.
    const report: any = rows(
      await c.execute({
        sql: "select * from returning_player_reports where player_id=? and from_draft_class=? order by moved_at desc limit 1",
        args: [playerId, draftClass],
      }),
    )[0];
    if (!report)
      return Response.json(
        { error: `${player.name} has no returning-player record for the ${draftClass} class.` },
        { status: 409 },
      );
    const toClass = Number(report.to_draft_class);
    if (Number(player.draft_class) !== toClass)
      return Response.json(
        { error: `${player.name} is in the ${player.draft_class} class, not ${toClass}. Refresh and try again.` },
        { status: 409 },
      );
    const clash = rows(
      await c.execute({
        sql: "select id from players where lower(name)=lower(?) and draft_class=? and id<>?",
        args: [player.name, draftClass, playerId],
      }),
    );
    if (clash.length)
      return Response.json(
        {
          error: `${player.name} already has a ${draftClass} player record. Resolve that duplicate before overturning.`,
        },
        { status: 409 },
      );

    const snap = parse(report.snapshot),
      evals = Array.isArray(snap.evaluations) ? snap.evaluations : [],
      sessions = Array.isArray(snap.scoutingSessions) ? snap.scoutingSessions : [],
      tags = Array.isArray(snap.workflowTags) ? snap.workflowTags : [];
    const origOrder = Number(snap?.player?.watchOrder) || 0;
    const taken = origOrder
      ? rows(
          await c.execute({
            sql: "select id from players where draft_class=? and position=? and watch_order=? and id<>?",
            args: [draftClass, player.position, origOrder, playerId],
          }),
        ).length
      : 1;
    const maxOrder = Number(
      (
        rows(
          await c.execute({
            sql: "select coalesce(max(watch_order),0) as m from players where draft_class=? and position=?",
            args: [draftClass, player.position],
          }),
        )[0] as any
      )?.m || 0,
    );
    const order = origOrder && !taken ? origOrder : maxOrder + 1;
    const status = String(snap?.player?.scoutingStatus || player.scouting_status || "TO_SCOUT");

    const existingSessions = rows(
      await c.execute({
        sql: "select created_at,raw_notes from scouting_sessions where player_id=?",
        args: [playerId],
      }),
    ) as any[];
    const have = new Set(existingSessions.map(s => String(s.created_at) + "|" + String(s.raw_notes || "")));
    const st: any[] = [];
    // Never overwrite anything entered since the move: restored rows only fill gaps.
    for (const e of evals)
      st.push({
        sql: "insert into evaluations(player_id,category,value,commentary,updated_at) values(?,?,?,?,?) on conflict(player_id,category) do nothing",
        args: [playerId, String(e.category), e.value ?? null, e.commentary ?? null, e.updated_at ?? now],
      });
    for (const s of sessions) {
      if (have.has(String(s.created_at) + "|" + String(s.raw_notes || ""))) continue;
      st.push({
        sql: "insert into scouting_sessions(player_id,game_date,opponent,raw_notes,overall_writeup,grade_snapshot,created_at) values(?,?,?,?,?,?,?)",
        args: [
          playerId,
          s.game_date ?? null,
          s.opponent ?? null,
          s.raw_notes ?? null,
          s.overall_writeup ?? null,
          s.grade_snapshot ?? null,
          s.created_at ?? now,
        ],
      });
    }
    for (const t of tags) {
      if (!["COMBINE", "ALL_STAR"].includes(String(t.tag))) continue; // the only tags the returning move removes
      st.push({
        sql: "insert into workflow_tags(player_id,tag,detail,updated_at) values(?,?,?,?) on conflict(player_id,tag) do nothing",
        args: [playerId, String(t.tag), t.detail ?? null, now],
      });
    }
    st.push({
      sql: "insert into workflow_tags(player_id,tag,detail,updated_at) values(?,?,?,?) on conflict(player_id,tag) do update set detail=excluded.detail,updated_at=excluded.updated_at",
      args: [playerId, "DECLARES", ("Yes · Overturned from Returning · " + now.slice(0, 10)).slice(0, 300), now],
    });
    st.push({
      sql: "update players set draft_class=?,scouting_status=?,watch_order=?,updated_at=? where id=?",
      args: [draftClass, status, order, now, playerId],
    });
    st.push({ sql: "delete from returning_player_reports where id=?", args: [report.id] });
    await c.batch(st, "write");
    await recordAudit(c, {
      action: "DECISION_OVERTURNED",
      entityType: "player",
      entityId: playerId,
      summary: `${player.name} · Returning → Declared (moved back to ${draftClass})`,
      before: { decision: "RETURNING", draftClass: toClass },
      after: { decision: "DECLARED", draftClass },
    });
    await newSource("DECLARED");
    return Response.json({
      ok: true,
      to: "DECLARED",
      draftClass,
      restoredEvaluations: evals.length,
      restoredSessions: sessions.length,
    });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not overturn the decision." }, { status: 500 });
  }
}
