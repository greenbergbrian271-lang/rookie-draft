import { rows } from "@/lib/turso";
import { syncCombineStatusForPlayer } from "@/lib/combine-invites";

/** Puts a new player at the end of Players to Scout. Shared by Add Players and the all-star invite check. */
export async function insertPlayerToScout(
  q: any,
  player: { name: string; position: string; college: string },
  draftClass: number,
) {
  const now = new Date().toISOString();
  await q.execute({
    sql: "insert into players(name,position,college,draft_class,scouting_status,watch_order,updated_at) values(?,?,?,?,?,(select coalesce(max(watch_order),0)+1 from players),?)",
    args: [player.name, player.position, player.college, draftClass, "TO_SCOUT", now],
  });
  const inserted = rows(
    await q.execute({
      sql: "select * from players where name=? and draft_class=? order by id desc limit 1",
      args: [player.name, draftClass],
    }),
  )[0] as any;
  if (!inserted) throw new Error("Player was inserted but could not be reloaded.");
  await syncCombineStatusForPlayer(q, inserted);
  return inserted;
}
