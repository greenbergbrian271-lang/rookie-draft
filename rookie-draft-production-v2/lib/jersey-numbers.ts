// Fills in missing jersey numbers from ESPN team rosters. Runs with the weekly schedule job and the homepage
// Refresh button, never from just opening a page. A number that is already saved is never changed.
import { ensureTursoSchema, rows } from "@/lib/turso";
import { recordAudit } from "@/lib/audit";
import { findCollegeTeam, teamRoster } from "@/lib/college-team";
import { JERSEY_OVERRIDES } from "@/lib/jersey-overrides";
import { playerNameKey, samePlayerName } from "@/lib/player-name";
import { footballSeasonYear } from "@/lib/season-dates";

const overrides = new Map(Object.entries(JERSEY_OVERRIDES).map(([name, jersey]) => [playerNameKey(name), jersey]));

export type JerseyFill = { id: number; jersey: string };

export async function fillMissingJerseys(): Promise<JerseyFill[]> {
  const c = await ensureTursoSchema();
  const missing = rows(
    await c.execute({
      sql: "select * from players where draft_class>? and (jersey_number is null or trim(jersey_number)='')",
      args: [footballSeasonYear()],
    }),
  ) as any[];
  const saved: JerseyFill[] = [];
  for (const player of missing) {
    let jersey = overrides.get(playerNameKey(player.name)) || "",
      source = "verified-override";
    if (!jersey && player.college) {
      const team = await findCollegeTeam(player.college).catch(() => null);
      const roster = team ? await teamRoster(team.id).catch(() => []) : [];
      const matches = roster.filter((a: any) =>
        samePlayerName(a.fullName || a.displayName || a.name || "", player.name),
      );
      // Two players with the same name on one roster: leave it blank rather than guess.
      if (matches.length === 1) jersey = String(matches[0].jersey || "").trim();
      source = "ESPN";
    }
    if (!jersey) continue;
    const now = new Date().toISOString();
    const result = await c.execute({
      sql: "update players set jersey_number=?,jersey_source=?,jersey_updated_at=?,updated_at=? where id=? and (jersey_number is null or trim(jersey_number)='')",
      args: [jersey, source, now, now, player.id],
    });
    if (!Number(result.rowsAffected)) continue;
    saved.push({ id: Number(player.id), jersey });
    await recordAudit(c, {
      action: "PLAYER_UPDATE",
      entityType: "player",
      entityId: player.id,
      summary: `${player.name} jersey #${jersey} added`,
      before: player,
      after: { ...player, jersey_number: jersey, jersey_source: source, jersey_updated_at: now, updated_at: now },
      undoKind: "player_patch",
      undoPayload: { playerId: Number(player.id), before: player },
    });
  }
  return saved;
}
