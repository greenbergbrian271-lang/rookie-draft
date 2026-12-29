import { ensureTursoSchema, rows } from "@/lib/turso";
import { gameDefinition } from "@/lib/all-star-games";
import { POSITIONS } from "@/lib/player-add";
import { playerNameKey } from "@/lib/player-name";
import { addOffListPlayer, saveInvite, saveOffList } from "@/lib/all-star-offlist-store";

// Brian's call on an invitee who isn't on Players to Scout: add him, say he's someone already on the list, or leave him off for good.
export async function POST(req: Request) {
  try {
    const x = await req.json(),
      gameKey = String(x?.gameKey || ""),
      nameKey = String(x?.nameKey || ""),
      action = String(x?.action || ""),
      draftClass = 2027;
    if (!gameDefinition(gameKey)) return Response.json({ error: "Unknown all-star game." }, { status: 400 });
    if (!["add", "link", "dismiss"].includes(action))
      return Response.json({ error: "Unknown action." }, { status: 400 });
    const q = await ensureTursoSchema();
    const row = rows(
      await q.execute({
        sql: "select * from all_star_offlist where draft_class=? and game_key=? and name_key=?",
        args: [draftClass, gameKey, nameKey],
      }),
    )[0] as any;
    if (!row) return Response.json({ error: "That invitee is no longer listed." }, { status: 404 });
    const info = {
      name: String(row.name),
      position: String(row.position || ""),
      college: String(row.college || ""),
      via: row.via,
      url: row.source_url,
    };
    if (action === "dismiss") {
      await saveOffList(q, draftClass, gameKey, nameKey, { ...info, status: "DISMISSED" });
      return Response.json({ ok: true, message: info.name + " left off your list." });
    }
    const invite = {
      kind: info.via === "twitter" || info.via === "tracker" ? info.via : "website",
      url: info.url,
      excerpt:
        info.via === "tracker" ? "Accepted invite listed by an invite tracker." : "Accepted invite listed by the game.",
    };
    if (action === "link") {
      const p = rows(
        await q.execute({
          sql: "select id,name from players where id=? and draft_class=?",
          args: [Number(row.match_id || 0), draftClass],
        }),
      )[0] as any;
      if (!p) return Response.json({ error: "The matching player is no longer on your list." }, { status: 404 });
      await saveInvite(q, gameKey, Number(p.id), invite);
      await saveOffList(q, draftClass, gameKey, nameKey, { ...info, status: "LINKED", matchId: Number(p.id) });
      return Response.json({ ok: true, message: "Invite saved to " + p.name + "." });
    }
    const position = String(x?.position || info.position).toUpperCase();
    if (!POSITIONS.includes(position as any))
      return Response.json({ error: "Choose QB, RB, WR or TE." }, { status: 400 });
    const already = rows(
      await q.execute({ sql: "select id,name from players where draft_class=?", args: [draftClass] }),
    ).find((p: any) => playerNameKey(p.name) === nameKey) as any;
    const player =
      already || (await addOffListPlayer(q, gameKey, { name: info.name, position, college: info.college }, draftClass));
    await saveInvite(q, gameKey, Number(player.id), invite);
    await saveOffList(q, draftClass, gameKey, nameKey, {
      ...info,
      position,
      status: "ADDED",
      matchId: Number(player.id),
    });
    return Response.json({ ok: true, message: info.name + " added to Players to Scout." });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not update that invitee." }, { status: 500 });
  }
}
