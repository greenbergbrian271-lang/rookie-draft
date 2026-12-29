import { rows } from "@/lib/turso";
import { recordAudit } from "@/lib/audit";
import { syncBowlSafe } from "@/lib/bowl-sync";
import { ALL_STAR_GAMES, defaultTrackers, gameDefinition } from "@/lib/all-star-games";
import { insertPlayerToScout } from "@/lib/player-insert";
import { OFFLIST_POLICY_KEY, readPolicies } from "@/lib/all-star-offlist";

export async function offListPolicies(q: any) {
  return readPolicies(
    (rows(await q.execute({ sql: "select value from settings where key=?", args: [OFFLIST_POLICY_KEY] }))[0] as any)
      ?.value,
  );
}
export async function saveOffListPolicy(q: any, gameKey: string, policy: string) {
  if (policy !== "ADD" && policy !== "SKIP") return;
  const now = new Date().toISOString(),
    next = { ...(await offListPolicies(q)), [gameKey]: policy };
  await q.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [OFFLIST_POLICY_KEY, JSON.stringify(next), now],
  });
}
const TRACKERS_KEY = "all_star_tracker_urls";
/** Invite tracker pages per game: his own from settings, otherwise the built-in ones. An empty saved list means "none". */
export async function trackerUrls(q: any): Promise<Record<string, string[]>> {
  let saved: any = {};
  try {
    saved =
      JSON.parse(
        String(
          (rows(await q.execute({ sql: "select value from settings where key=?", args: [TRACKERS_KEY] }))[0] as any)
            ?.value || "{}",
        ),
      ) || {};
  } catch {}
  return Object.fromEntries(
    ALL_STAR_GAMES.map(g => [g.key, Array.isArray(saved[g.key]) ? saved[g.key].map(String) : defaultTrackers(g.key)]),
  );
}
export async function saveTrackerUrls(q: any, gameKey: string, urls: string[]) {
  const now = new Date().toISOString(),
    next = { ...(await trackerUrls(q)), [gameKey]: urls };
  await q.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [TRACKERS_KEY, JSON.stringify(next), now],
  });
}
/** Records an accepted invite for a player on the list: invite, all-star tag, and the Scouting tab value. */
export async function saveInvite(
  q: any,
  gameKey: string,
  playerId: number,
  x: { rosterKey?: string | null; kind: string; url?: string | null; excerpt?: string | null },
) {
  const now = new Date().toISOString();
  await q.execute({
    sql: "insert into all_star_invites(game_key,player_id,roster_key,source_kind,source_url,source_excerpt,discovered_at,updated_at) values(?,?,?,?,?,?,?,?) on conflict(game_key,player_id) do update set roster_key=coalesce(excluded.roster_key,all_star_invites.roster_key),source_kind=excluded.source_kind,source_url=excluded.source_url,source_excerpt=excluded.source_excerpt,updated_at=excluded.updated_at",
    args: [gameKey, playerId, x.rosterKey || null, x.kind, x.url || null, x.excerpt || null, now, now],
  });
  await q.execute({
    sql: "insert into workflow_tags(player_id,tag,detail,updated_at) values(?,?,?,?) on conflict(player_id,tag) do update set detail=excluded.detail",
    args: [playerId, "ALL_STAR", gameDefinition(gameKey)?.legacyName || null, now],
  });
  await syncBowlSafe(q, playerId);
}
export async function addOffListPlayer(
  q: any,
  gameKey: string,
  player: { name: string; position: string; college: string },
  draftClass: number,
) {
  const inserted = await insertPlayerToScout(q, player, draftClass);
  try {
    await recordAudit(q, {
      action: "PLAYER_ADD",
      entityType: "player",
      entityId: String(inserted.id),
      summary: `${player.name} added to Players to Scout from the ${gameDefinition(gameKey)?.legacyName || "all-star game"} invite list`,
      after: inserted,
    });
  } catch {}
  return inserted;
}
export async function saveOffList(
  q: any,
  draftClass: number,
  gameKey: string,
  nameKey: string,
  x: {
    name: string;
    position: string;
    college: string;
    status: string;
    reason?: string | null;
    matchId?: number | null;
    via?: string | null;
    url?: string | null;
  },
) {
  const now = new Date().toISOString();
  await q.execute({
    sql: "insert into all_star_offlist(draft_class,game_key,name_key,name,position,college,status,reason,match_id,via,source_url,discovered_at,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict(draft_class,game_key,name_key) do update set name=excluded.name,position=excluded.position,college=excluded.college,status=excluded.status,reason=excluded.reason,match_id=excluded.match_id,via=excluded.via,source_url=excluded.source_url,updated_at=excluded.updated_at",
    args: [
      draftClass,
      gameKey,
      nameKey,
      x.name,
      x.position,
      x.college,
      x.status,
      x.reason || null,
      x.matchId || null,
      x.via || null,
      x.url || null,
      now,
      now,
    ],
  });
}
