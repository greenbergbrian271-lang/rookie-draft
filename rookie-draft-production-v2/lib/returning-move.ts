// The returning-player move: next draft class, with the scouting report snapshotted and film grades archived.
// Used by the Returning decision and by the automatic February 1 move.
import { rows } from "@/lib/turso";

export type Pos = "QB" | "RB" | "WR" | "TE";
export const FILM: Record<Pos, string[]> = {
  QB: [
    "Arm Strength",
    "Arm Velocity",
    "Accuracy",
    "Decision Making",
    "Poise + OOS",
    "Mechanics",
    "Mobility",
    "Leadership",
    "Size",
  ],
  RB: [
    "Ball Carrier Vision",
    "Carrying",
    "Elusiveness",
    "Big Play Speed",
    "Patience",
    "Contact Balance",
    "Effort",
    "Receiving Skills",
    "Pass Blocking",
  ],
  WR: ["Catching", "Route Running", "Elusiveness", "Game Speed", "Competitiveness", "Size", "Blocking"],
  TE: ["Catching", "Route Running", "Blocking", "Athleticism", "Competitiveness", "Size", "Versatility"],
};

export async function moveReturningPlayer(
  c: any,
  playerId: number,
  expectedClass?: number,
): Promise<{ status: number; body: any }> {
  const now = new Date().toISOString();
  const player: any = rows(await c.execute({ sql: "select * from players where id=?", args: [playerId] }))[0];
  if (!player) return { status: 404, body: { error: "Player not found" } };

  const fromDraftClass = Number(player.draft_class),
    toDraftClass = fromDraftClass + 1;
  if (expectedClass && expectedClass !== fromDraftClass) {
    return {
      status: 409,
      body: { error: `${player.name} is no longer in the ${expectedClass} class. Refresh and try again.` },
    };
  }

  const declared = rows(
    await c.execute({ sql: "select tag from workflow_tags where player_id=? and tag='DECLARES'", args: [playerId] }),
  );
  if (declared.length) {
    return {
      status: 409,
      body: {
        error: `${player.name} is already marked Declared. Overturn that call in Draft Declarations → View Decided Players first.`,
      },
    };
  }

  const duplicate = rows(
    await c.execute({
      sql: "select id from players where lower(name)=lower(?) and draft_class=? and id<>?",
      args: [player.name, toDraftClass, playerId],
    }),
  );
  if (duplicate.length) {
    return {
      status: 409,
      body: {
        error: `${player.name} already has a ${toDraftClass} player record. Resolve that duplicate before moving the player.`,
      },
    };
  }

  const [evaluations, sessions, tags, maxOrderResult] = await Promise.all([
    c.execute({
      sql: "select category,value,commentary,updated_at from evaluations where player_id=? order by category",
      args: [playerId],
    }),
    c.execute({
      sql: "select id,game_date,opponent,raw_notes,overall_writeup,grade_snapshot,created_at from scouting_sessions where player_id=? order by created_at,id",
      args: [playerId],
    }),
    c.execute({
      sql: "select tag,detail,created_at,updated_at from workflow_tags where player_id=? order by tag",
      args: [playerId],
    }),
    c.execute({
      sql: "select coalesce(max(watch_order),0) as max_order from players where draft_class=? and position=?",
      args: [toDraftClass, player.position],
    }),
  ]);
  const evalRows = rows(evaluations),
    sessionRows = rows(sessions),
    tagRows = rows(tags);
  const filmCategories = FILM[String(player.position) as Pos] || [];
  const filmSet = new Set(filmCategories);
  const hiddenFilmGrades = evalRows.filter(
    (e: any) => filmSet.has(String(e.category)) && (e.value !== null || e.commentary),
  ).length;
  const legacyCommentary = evalRows.find((e: any) => String(e.category) === "__COMMENTARY__");
  const preservedScoutingNotes = sessionRows.length + (legacyCommentary?.commentary || legacyCommentary?.value ? 1 : 0);
  const snapshot = JSON.stringify({
    player: {
      id: player.id,
      name: player.name,
      position: player.position,
      college: player.college,
      draftClass: fromDraftClass,
      scoutingStatus: player.scouting_status,
      watchOrder: player.watch_order,
    },
    evaluations: evalRows,
    scoutingSessions: sessionRows,
    workflowTags: tagRows,
  });

  const nextStatus =
    player.scouting_status === "MAYBE"
      ? "MAYBE"
      : ["WATCHED", "FINISHED"].includes(String(player.scouting_status)) || evalRows.length || sessionRows.length
        ? "WATCHED"
        : "TO_SCOUT";
  const nextOrder = Number(maxOrderResult.rows[0]?.max_order || 0) + 1;
  const archivedCategories = [...filmCategories, "__COMMENTARY__", "__GAME_LABEL__"];
  const placeholders = archivedCategories.map(() => "?").join(",");
  const statements: any[] = [
    {
      sql: "insert into returning_player_reports(player_id,from_draft_class,to_draft_class,position,college,snapshot,moved_at) values(?,?,?,?,?,?,?) on conflict(player_id,from_draft_class,to_draft_class) do update set position=excluded.position,college=excluded.college,snapshot=excluded.snapshot,moved_at=excluded.moved_at",
      args: [playerId, fromDraftClass, toDraftClass, player.position, player.college || null, snapshot, now],
    },
    {
      sql: `delete from evaluations where player_id=? and category in (${placeholders})`,
      args: [playerId, ...archivedCategories],
    },
    { sql: "delete from scouting_sessions where player_id=?", args: [playerId] },
    {
      sql: "delete from workflow_tags where player_id=? and tag in ('COMBINE','ALL_STAR','RETURNING_WATCH')",
      args: [playerId],
    },
    {
      sql: "update players set draft_class=?,scouting_status=?,watch_order=?,updated_at=? where id=?",
      args: [toDraftClass, nextStatus, nextOrder, now, playerId],
    },
  ];
  await c.batch(statements, "write");
  const updated: any = rows(await c.execute({ sql: "select * from players where id=?", args: [playerId] }))[0];
  return {
    status: 200,
    body: {
      ok: true,
      player: updated,
      fromDraftClass,
      toDraftClass,
      hiddenFilmGrades,
      preservedScoutingNotes,
      priorReportSaved: true,
    },
  };
}
