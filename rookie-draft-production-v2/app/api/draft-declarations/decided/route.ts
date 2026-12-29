import { ensureTursoSchema, rows } from "@/lib/turso";
import {
  ensureDecisionSources,
  saveDecisionSources,
  loadTrackerUrl,
  hostOf,
  decisionDates,
  type DecisionSource,
} from "@/lib/draft-declarations";
import { syncAllBowls } from "@/lib/bowl-sync";
import { readTracker, schoolsAgree, normalizePlayerName } from "@/lib/draft-tracker";

export const dynamic = "force-dynamic";

// GET ?draftClass=2027 -> players whose status is already decided for that class.
// Declared = DECLARES or ALL_STAR tag. Returning = moved out of that class by the returning-player flow.
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams,
      draftClass = Number(sp.get("draftClass") || 0),
      summary = sp.get("summary") === "1";
    if (!draftClass) return Response.json({ error: "draftClass required" }, { status: 400 });
    const c = await ensureTursoSchema();
    // summary=1 (Command Center panel): read-only, no bowl sync and no source lookups, so the home page stays fast.
    if (!summary) await syncAllBowls(c, draftClass);
    const tagRows = rows(
      await c.execute({
        sql: "select w.player_id as playerId,w.tag,w.detail,w.updated_at as updatedAt,p.name,p.position,p.college,p.headshot_url as headshotUrl,p.jersey_number as jersey,p.watch_order as watchOrder from workflow_tags w join players p on p.id=w.player_id where w.tag in ('DECLARES','ALL_STAR') and p.draft_class=? order by p.position,p.watch_order,p.name",
        args: [draftClass],
      }),
    ) as any[];
    const byId = new Map<number, any>();
    for (const r of tagRows) {
      const id = Number(r.playerId),
        note =
          r.tag === "ALL_STAR"
            ? "All-Star invite" + (r.detail ? ": " + String(r.detail) : "")
            : String(r.detail || "")
                .replace(/^Yes\s*·?\s*/i, "")
                .trim();
      const cur = byId.get(id);
      if (cur) {
        if (note && !cur.notes.includes(note)) cur.notes.push(note);
        continue;
      }
      byId.set(id, {
        playerId: id,
        name: r.name,
        position: r.position,
        college: r.college || "",
        headshotUrl: r.headshotUrl || "",
        jersey: r.jersey || "",
        watchOrder: r.watchOrder,
        updatedAt: r.updatedAt,
        notes: note ? [note] : [],
      });
    }
    const dates = await decisionDates(c, draftClass);
    const declared: any[] = [...byId.values()].map(x => ({
      ...x,
      decidedAt: dates.get(x.playerId) || x.updatedAt,
      note: x.notes.join(" · "),
    }));
    const returning: any[] = (
      rows(
        await c.execute({
          sql: "select r.player_id as playerId,r.to_draft_class as toDraftClass,r.moved_at as movedAt,p.name,p.position,p.college,p.headshot_url as headshotUrl,p.jersey_number as jersey from returning_player_reports r join players p on p.id=r.player_id where r.from_draft_class=? and p.draft_class=r.to_draft_class order by p.position,p.name",
          args: [draftClass],
        }),
      ) as any[]
    ).map(x => ({
      playerId: Number(x.playerId),
      name: x.name,
      position: x.position,
      college: x.college || "",
      headshotUrl: x.headshotUrl || "",
      jersey: x.jersey || "",
      toDraftClass: Number(x.toDraftClass),
      movedAt: x.movedAt,
      note: "Moved to the " + x.toDraftClass + " class",
    }));

    if (summary) return Response.json({ draftClass, declared: declared.map(({ notes, ...x }) => x), returning });
    // Attach the sources behind each decision (clickable on the screen).
    await ensureDecisionSources(c);
    const stored = rows(
      await c.execute({
        sql: "select player_id as playerId,outlet,url,headline from draft_decision_sources where draft_class=? order by id",
        args: [draftClass],
      }),
    ) as any[];
    const src = new Map<number, DecisionSource[]>();
    for (const r of stored)
      (src.get(Number(r.playerId)) || src.set(Number(r.playerId), []).get(Number(r.playerId))!).push({
        outlet: r.outlet || hostOf(r.url),
        url: r.url,
        headline: r.headline || "",
      });
    // All-star invites carry their own source link.
    const inv = rows(
      await c.execute({
        sql: "select i.player_id as playerId,i.game_key as gameKey,i.source_url as url from all_star_invites i join players p on p.id=i.player_id where p.draft_class=? and i.source_url is not null and i.source_url<>''",
        args: [draftClass],
      }),
    ) as any[];
    const invBy = new Map<number, DecisionSource[]>();
    for (const r of inv)
      (invBy.get(Number(r.playerId)) || invBy.set(Number(r.playerId), []).get(Number(r.playerId))!).push({
        outlet: "All-Star invite" + (r.gameKey ? " (" + String(r.gameKey).replace(/[-_]/g, " ") + ")" : ""),
        url: r.url,
      });
    // Players decided before sources were saved: look for them on the tracker and keep the player's own announcement post.
    const need = declared.filter(p => !(src.get(p.playerId) || []).length && !(invBy.get(p.playerId) || []).length);
    if (need.length) {
      try {
        const url = await loadTrackerUrl(draftClass),
          read = url ? await readTracker(url) : null;
        if (read?.ok)
          for (const p of need) {
            const hits = read.entries.filter(x => normalizePlayerName(x.name) === normalizePlayerName(p.name));
            const e =
              hits.find(x => schoolsAgree(p.college || "", x.school)) ||
              hits.find(x => x.position === String(p.position).toUpperCase()) ||
              hits[0];
            if (!e) continue;
            const list: DecisionSource[] = e.url
              ? [{ outlet: "Announcement", url: e.url }]
              : [{ outlet: hostOf(url) === "nfl.com" ? "NFL.com tracker" : hostOf(url), url }];
            src.set(p.playerId, list);
            await saveDecisionSources(c, p.playerId, draftClass, "DECLARED", list).catch(() => {});
          }
      } catch {}
    }
    // Tracker-sourced decisions show the player's own announcement post, not the tracker page. Every player gets at least one link.
    const label = (s: DecisionSource): DecisionSource => {
      const h = hostOf(s.url);
      return /announcement/i.test(s.outlet) ? { ...s, outlet: "Announcement post" + (h ? " (" + h + ")" : "") } : s;
    };
    const finalize = (list: DecisionSource[], p: any, verb: string) => {
      let out = list.filter((s, i, a) => a.findIndex(y => y.url === s.url) === i);
      const posts = out.filter(s => /announcement/i.test(s.outlet));
      if (posts.length)
        out = out.filter(
          s =>
            /announcement/i.test(s.outlet) ||
            !(s.url === trackerHost || /tracker/i.test(s.outlet) || /underclassmen-tracker/i.test(s.url)),
        );
      out = out.map(label);
      if (!out.length)
        out = [
          {
            outlet: "Search for source",
            url:
              "https://www.google.com/search?q=" +
              encodeURIComponent([p.name, p.college, verb].filter(Boolean).join(" ")),
            headline: "No saved source. This opens a web search.",
          },
        ];
      return out;
    };
    const trackerHost = await loadTrackerUrl(draftClass).catch(() => "");
    for (const p of declared)
      p.sources = finalize(
        [...(src.get(p.playerId) || []), ...(invBy.get(p.playerId) || [])],
        p,
        "declares for NFL draft",
      );
    for (const p of returning) p.sources = finalize(src.get(p.playerId) || [], p, "returning to school 2027");
    return Response.json({ draftClass, declared, returning });
  } catch (e: any) {
    return Response.json({ error: e?.message || "Could not load decided players." }, { status: 500 });
  }
}
