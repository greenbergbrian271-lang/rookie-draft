import { ensureTursoSchema, rows } from "@/lib/turso";
import { recordAudit } from "@/lib/audit";
import { findCollegeTeam } from "@/lib/college-team";
import { moveReturningPlayer } from "@/lib/returning-move";
import { WATCH_TAG, blockingGames, moveDate, moveIsDue, type BlockingGame } from "@/lib/returning-watch-rules";

const ERRORS_KEY = "returning_watch_errors";
export type StillWatching = {
  playerId: number;
  name: string;
  position: string;
  college: string;
  headshotUrl: string;
  draftClass: number;
  detail: string;
  moveOn: string;
  due: boolean;
  blockedBy: BlockingGame[];
  error: string;
};

/** Everyone marked Returning, still watching, with what (if anything) is holding him in this class. */
export async function loadStillWatching(c: any, draftClass?: number): Promise<StillWatching[]> {
  // A declared player is declared, whatever tag is left over.
  const players = rows(
    await c.execute({
      sql:
        "select p.id,p.name,p.position,p.college,p.headshot_url,p.draft_class,w.detail from workflow_tags w join players p on p.id=w.player_id where w.tag=? and not exists(select 1 from workflow_tags d where d.player_id=p.id and d.tag in ('DECLARES','ALL_STAR'))" +
        (draftClass ? " and p.draft_class=?" : "") +
        " order by p.position,p.watch_order,p.name",
      args: draftClass ? [WATCH_TAG, draftClass] : [WATCH_TAG],
    }),
  ) as any[];
  if (!players.length) return [];
  const games = rows(
    await c.execute(
      "select id,title,kickoff,home_team,away_team,notes,matchup_snapshot,need_to_grade,game_status,draft_class from game_notes where need_to_grade=1 or game_status in ('NEED_TO_GRADE','IN_PROGRESS') order by kickoff",
    ),
  ) as any[];
  let errors: Record<string, string> = {};
  try {
    const r = rows(await c.execute({ sql: "select value from settings where key=?", args: [ERRORS_KEY] }))[0] as any;
    errors = r ? JSON.parse(String(r.value)) : {};
  } catch {}
  const aliases = new Map<string, string[] | null>();
  for (const college of new Set(players.map(p => String(p.college || "")))) {
    const team = college ? await findCollegeTeam(college).catch(() => null) : null;
    aliases.set(college, team ? [team.location, team.displayName, team.shortDisplayName].filter(Boolean) : null);
  }
  return players.map(p => {
    const cls = Number(p.draft_class),
      college = String(p.college || "");
    return {
      playerId: Number(p.id),
      name: String(p.name),
      position: String(p.position),
      college,
      headshotUrl: String(p.headshot_url || ""),
      draftClass: cls,
      detail: String(p.detail || ""),
      moveOn: moveDate(cls),
      due: moveIsDue(cls),
      blockedBy: blockingGames(
        { name: String(p.name), college },
        games.filter(g => Number(g.draft_class) === cls),
        aliases.get(college) ?? null,
      ),
      error: errors[String(p.id)] || "",
    };
  });
}

/** The nightly move. Each player goes on his own: one who is blocked never holds up the rest. */
export async function moveDueReturningPlayers() {
  const c = await ensureTursoSchema(),
    list = await loadStillWatching(c),
    moved: string[] = [],
    blocked: string[] = [],
    errors: Record<string, string> = {};
  for (const p of list) {
    if (!p.due) continue;
    if (p.blockedBy.length) {
      blocked.push(p.name);
      continue;
    }
    try {
      const r = await moveReturningPlayer(c, p.playerId, p.draftClass);
      if (r.status !== 200) throw new Error(r.body?.error || "Could not move him");
      moved.push(p.name);
      await recordAudit(c, {
        action: "RETURNING_AUTO_MOVE",
        entityType: "player",
        entityId: p.playerId,
        summary: `${p.name} · Returning, still watching → ${p.draftClass + 1} class (automatic)`,
        before: { draftClass: p.draftClass },
        after: { draftClass: p.draftClass + 1 },
      }).catch(() => {});
    } catch (e: any) {
      errors[String(p.playerId)] = String(e?.message || "Could not move him").slice(0, 300);
    }
  }
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [ERRORS_KEY, JSON.stringify(errors), new Date().toISOString()],
  });
  return { watching: list.length - moved.length, moved, blocked, failed: Object.keys(errors).length };
}
