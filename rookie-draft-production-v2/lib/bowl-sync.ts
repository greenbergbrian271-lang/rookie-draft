import { ALL_STAR_GAMES } from "@/lib/all-star-games";
import { recordAudit } from "@/lib/audit";
import { rows } from "@/lib/turso";

// The Scouting tab keeps one "All Star Game?" value per player (None / Senior Bowl / Shrine Bowl / Hula Bowl / American Bowl),
// stored in the evaluation's commentary. This keeps it in step with the All-Star Games invites.
export const BOWL_CATEGORY = "All Star Game?";
const PRIORITY: string[] = ["Senior Bowl", "Shrine Bowl", "Hula Bowl", "American Bowl"];
const legacyName = (key: string): string => ALL_STAR_GAMES.find(g => g.key === key)?.legacyName || "";
const isNone = (v: any) => !String(v ?? "").trim() || /^none$/i.test(String(v).trim());

// Sets the player's scouting value from their invites. The evaluation row is written whether or not the player is on the Scouting tab yet,
// so a decision made early is already there when they are added (adding a player to scouting no longer overwrites it).
// fillOnly: backfills an empty/None value but never replaces something already entered by hand.
export async function syncBowlToScouting(c: any, playerId: number, opts: { fillOnly?: boolean } = {}) {
  const invites = rows(
    await c.execute({
      sql: "select game_key,participation_status from all_star_invites where player_id=?",
      args: [playerId],
    }),
  ) as any[];
  if (!invites.length) return { changed: false, value: null as string | null };
  const active = invites
    .filter(i => String(i.participation_status || "ACTIVE") !== "OPTED_OUT")
    .map(i => legacyName(String(i.game_key)))
    .filter(Boolean);
  const out = invites
    .filter(i => String(i.participation_status || "") === "OPTED_OUT")
    .map(i => legacyName(String(i.game_key)))
    .filter(Boolean);
  const prev =
    (rows(
      await c.execute({
        sql: "select value,commentary from evaluations where player_id=? and category=?",
        args: [playerId, BOWL_CATEGORY],
      }),
    )[0] as any) || null;
  const current = String(prev?.commentary ?? "").trim();
  let next: string | null = null;
  const best = PRIORITY.find(n => active.includes(n));
  if (best) next = best;
  else if (out.includes(current)) next = "None"; // he opted out of the game the Scouting tab shows
  if (next == null || next === current) return { changed: false, value: next };
  if (opts.fillOnly && !isNone(current)) return { changed: false, value: next };
  const now = new Date().toISOString();
  await c.execute({
    sql: "insert into evaluations(player_id,category,value,commentary,updated_at) values(?,?,?,?,?) on conflict(player_id,category) do update set value=excluded.value,commentary=excluded.commentary,updated_at=excluded.updated_at",
    args: [playerId, BOWL_CATEGORY, null, next, now],
  });
  try {
    const saved = rows(
      await c.execute({
        sql: "select * from evaluations where player_id=? and category=?",
        args: [playerId, BOWL_CATEGORY],
      }),
    )[0];
    const player = rows(await c.execute({ sql: "select name from players where id=?", args: [playerId] }))[0] as any;
    await recordAudit(c, {
      action: "EVALUATION_UPDATE",
      entityType: "evaluation",
      entityId: String(playerId) + ":" + BOWL_CATEGORY,
      summary: (player?.name || "Player") + " · " + BOWL_CATEGORY + " → " + next + " (from all-star invites)",
      before: prev,
      after: saved,
      undoKind: "evaluation",
      undoPayload: { playerId: Number(playerId), category: BOWL_CATEGORY, previous: prev },
    });
  } catch {}
  return { changed: true, value: next };
}

export async function syncBowlSafe(c: any, playerId: number, opts: { fillOnly?: boolean } = {}) {
  try {
    return await syncBowlToScouting(c, playerId, opts);
  } catch {
    return { changed: false, value: null as string | null };
  }
}

// Backfill for everyone in a class who already has an invite (fills empty values only).
export async function syncAllBowls(c: any, draftClass: number) {
  try {
    const ids = rows(
      await c.execute({
        sql: "select distinct i.player_id as id from all_star_invites i join players p on p.id=i.player_id where p.draft_class=?",
        args: [draftClass],
      }),
    ) as any[];
    for (const r of ids) await syncBowlSafe(c, Number(r.id), { fillOnly: true });
  } catch {}
}
