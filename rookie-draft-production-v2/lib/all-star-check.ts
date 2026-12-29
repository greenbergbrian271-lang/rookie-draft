import { ensureTursoSchema, rows } from "@/lib/turso";
import {
  ALL_STAR_GAMES,
  X_LOGIN_REQUIRED,
  fetchAllStarSource,
  sourceHasPlayer,
  excerptAround,
} from "@/lib/all-star-games";
import {
  MAX_AUTO_ADDS,
  headlineAccepts,
  parseInvitePosts,
  parseInviteTables,
  parseTrackerPage,
  sameInvitee,
  planInvite,
  type InviteRow,
  type ListPlayer,
} from "@/lib/all-star-offlist";
import { addOffListPlayer, offListPolicies, saveInvite, saveOffList, trackerUrls } from "@/lib/all-star-offlist-store";
import { readXSyndication } from "@/lib/draft-declarations-priority";
import { searchNews, type NewsItem } from "@/lib/draft-declarations-news";
import { playerNameKey } from "@/lib/player-name";

// Reads each game's website, X account and roster pages and records accepted invites. Bowls whose website has no player
// list (Hula, American) also use invite tracker pages and news headlines, because X now hides posts from logged-out readers.
// Shared by the "Check invites" button on the All-Star Games page and the nightly scheduled check.
// dryRun reports what a check would find without saving anything.
type Source = {
  kind: "website" | "twitter" | "tracker" | "news" | "roster_a" | "roster_b";
  url: string;
  rosterKey: "A" | "B" | null;
};
type Hit = { player: ListPlayer; rosterKey: "A" | "B" | null; kind: string; url: string; excerpt: string };
const DRAFT_CLASS = 2027;
type Fetched = { source: Source; text: string; raw: string; url: string; error: string | null; news?: NewsItem[] };

// X's public embed feed first (it also gives the real name behind "@handle has accepted"), then the page reader.
async function readX(url: string) {
  const handle = new URL(url).pathname.split("/").filter(Boolean)[0] || "";
  try {
    const posts = await readXSyndication(handle),
      since = `${DRAFT_CLASS - 1}-11-01`;
    const text = posts
      .filter(p => !p.postedOn || p.postedOn >= since)
      .map(p => p.text + (p.names?.length ? " (" + p.names.join(", ") + ")" : ""))
      .join("\n\n");
    return { text, raw: text, url };
  } catch {
    return fetchAllStarSource(url);
  }
}
async function readNews(bowl: string) {
  const phrase = `"${bowl}"`,
    since = `${DRAFT_CLASS - 1}-11-01`,
    window = " after:" + since;
  const queries = [
    `${phrase} accepts invite`,
    `${phrase} accepts invitation`,
    `${phrase} quarterback OR QB accepts`,
    `${phrase} "running back" OR RB accepts`,
    `${phrase} "wide receiver" OR WR accepts`,
    `${phrase} "tight end" OR TE accepts`,
  ];
  const got = await Promise.allSettled(queries.map(x => searchNews(x + window))),
    ok = got.flatMap(x => (x.status === "fulfilled" ? [x.value] : []));
  if (!ok.length) throw new Error("The news search could not be read.");
  return [
    ...new Map(
      ok
        .flat()
        .filter(n => n.date >= since)
        .map(n => [n.url, n]),
    ).values(),
  ];
}
async function readSource(s: Source, bowl: string): Promise<Fetched> {
  try {
    if (s.kind === "news") {
      const news = await readNews(bowl);
      return { source: s, text: "", raw: "", url: s.url, error: null, news };
    }
    return { source: s, ...(await (s.kind === "twitter" ? readX(s.url) : fetchAllStarSource(s.url))), error: null };
  } catch (e: unknown) {
    return { source: s, text: "", raw: "", url: s.url, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function runAllStarCheck(requested = "", opts: { dryRun?: boolean } = {}) {
  const dryRun = Boolean(opts.dryRun),
    q = await ensureTursoSchema();
  const everyone = rows(
    await q.execute({
      sql: "select id,name,position,college,draft_class from players where draft_class>=? and position in ('QB','RB','WR','TE') order by position,watch_order,name",
      args: [DRAFT_CLASS],
    }),
  ).map((p: any) => ({
    id: Number(p.id),
    name: String(p.name),
    position: String(p.position || ""),
    college: String(p.college || ""),
    draft_class: Number(p.draft_class),
  })) as ListPlayer[];
  const archived = rows(
    await q.execute({
      sql: "select player_name,college from archived_players where draft_class>=?",
      args: [DRAFT_CLASS],
    }),
  ) as any[];
  const policies = await offListPolicies(q),
    trackers = await trackerUrls(q);
  const settings = rows(await q.execute("select * from all_star_game_settings")),
    games = requested ? ALL_STAR_GAMES.filter(g => g.key === requested) : ALL_STAR_GAMES;
  const results: any[] = [];
  // Every game's pages are read at the same time, so one slow site can't use up the time limit.
  const reads = await Promise.all(
    games.map(async g => {
      const row = settings.find((x: any) => x.game_key === g.key);
      const config = {
        websiteUrl: String(row?.website_url || g.websiteUrl),
        twitterUrl: String(row?.twitter_url || g.twitterUrl),
        rosterAName: String(row?.roster_a_name || g.rosterAName),
        rosterAUrl: String(row?.roster_a_url || ""),
        rosterBName: String(row?.roster_b_name || g.rosterBName),
        rosterBUrl: String(row?.roster_b_url || ""),
      };
      const sources: Source[] = [
        ...trackers[g.key].map(url => ({ kind: "tracker" as const, url, rosterKey: null })),
        ...(trackers[g.key].length
          ? [
              {
                kind: "news" as const,
                url:
                  "https://news.google.com/search?q=" + encodeURIComponent(`"${g.legacyName}" ${DRAFT_CLASS} accepts`),
                rosterKey: null,
              },
            ]
          : []),
        { kind: "twitter", url: config.twitterUrl, rosterKey: null },
        { kind: "website", url: config.websiteUrl, rosterKey: null },
        ...(config.rosterAUrl ? [{ kind: "roster_a" as const, url: config.rosterAUrl, rosterKey: "A" as const }] : []),
        ...(config.rosterBUrl ? [{ kind: "roster_b" as const, url: config.rosterBUrl, rosterKey: "B" as const }] : []),
      ];
      return { g, config, fetched: await Promise.all(sources.map(s => readSource(s, g.legacyName))) };
    }),
  );
  for (const { g, config, fetched } of reads) {
    const found = new Map<number, Hit>();
    let newsHits = 0;
    const keep = (hit: Hit) => {
      const prev = found.get(hit.player.id),
        rank = (h: Hit) => (h.rosterKey ? 2 : 1);
      if (!prev || rank(hit) >= rank(prev)) found.set(hit.player.id, hit);
    };

    // 1) The bowl's own player table, read row by row. 2) Any other wording on the page or X feed that names someone on the list.
    const invitees: { row: InviteRow; f: (typeof fetched)[number] }[] = [];
    for (const f of fetched) {
      if (f.error) continue;
      // Headlines only ever confirm someone already on the list.
      if (f.news) {
        for (const p of everyone) {
          if (p.draft_class !== DRAFT_CLASS) continue;
          const n = f.news.find(x => headlineAccepts(x.title, g.legacyName, p));
          if (n) {
            newsHits++;
            keep({
              player: p,
              rosterKey: null,
              kind: "news",
              url: n.url,
              excerpt: `${n.outlet} (${n.date}): ${n.title}`,
            });
          }
        }
        continue;
      }
      // Trackers: only their player list counts, never a name in a sidebar or related story.
      if (f.source.kind === "tracker") {
        for (const r of parseTrackerPage(f.raw, DRAFT_CLASS)) invitees.push({ row: r, f });
        continue;
      }
      const table = f.source.kind === "twitter" ? [] : parseInviteTables(f.raw, DRAFT_CLASS),
        named = new Set(table.map(r => playerNameKey(r.name)));
      for (const r of f.source.kind === "twitter" ? parseInvitePosts(f.text) : table) invitees.push({ row: r, f });
      for (const p of everyone) {
        if (p.draft_class !== DRAFT_CLASS || named.has(playerNameKey(p.name))) continue;
        if (!sourceHasPlayer(f.text, p.name, f.source.kind, [config.rosterAName, config.rosterBName])) continue;
        keep({
          player: p,
          rosterKey: f.source.rosterKey,
          kind: f.source.kind,
          url: f.url,
          excerpt: excerptAround(f.text, p.name),
        });
      }
    }

    const prior = new Map(
      (
        rows(
          await q.execute({
            sql: "select name_key,status,match_id from all_star_offlist where draft_class=? and game_key=?",
            args: [DRAFT_CLASS, g.key],
          }),
        ) as any[]
      ).map(x => [String(x.name_key), x]),
    );
    const createdIds = new Set<number>(),
      offList: any[] = [],
      handled = new Set<string>();
    for (const { row: r, f } of invitees) {
      const nameKey = playerNameKey(r.name),
        plan = planInvite(r, { draftClass: DRAFT_CLASS, policy: policies[g.key], players: everyone, archived }),
        was = prior.get(nameKey);
      const hit = (player: ListPlayer): Hit => ({
        player,
        rosterKey: f.source.rosterKey,
        kind: f.source.kind,
        url: f.url,
        excerpt: [r.rawPosition, r.name, r.college].filter(Boolean).join(" · "),
      });
      if (plan.status === "ON_LIST") {
        const p = everyone.find(x => x.id === plan.playerId);
        if (p) keep(hit(p));
        continue;
      }
      if (plan.status === "IGNORE" || handled.has(nameKey)) continue;
      handled.add(nameKey);
      if (r.via === "tracker" && offList.some(x => x.nameKey !== nameKey && sameInvitee(x, r))) continue; // the other tracker's spelling of the same player
      // Decisions already made stand: left off, matched to someone else, or added and later removed by hand.
      if (was?.status === "LINKED") {
        const p = everyone.find(x => x.id === Number(was.match_id));
        if (p) keep(hit(p));
        continue;
      }
      if (was?.status === "DISMISSED" || was?.status === "ADDED") continue;
      const info = {
        name: r.name,
        position: r.position === "?" ? "" : r.position,
        college: r.college,
        via: r.via,
        url: f.url,
      };
      let status = plan.status as string,
        reason = plan.reason || null,
        matchId = plan.playerId || null;
      if (status === "ADD" && createdIds.size >= MAX_AUTO_ADDS) {
        status = "REVIEW";
        reason = `More than ${MAX_AUTO_ADDS} new players in one check, so the rest wait for you.`;
      }
      if (status === "ADD") {
        try {
          const id = dryRun ? -1 - createdIds.size : Number((await addOffListPlayer(q, g.key, info, DRAFT_CLASS)).id);
          const player: ListPlayer = {
            id,
            name: r.name,
            position: r.position,
            college: r.college,
            draft_class: DRAFT_CLASS,
          };
          everyone.push(player);
          createdIds.add(id);
          keep(hit(player));
          status = "ADDED";
          matchId = id;
        } catch (e: unknown) {
          status = "REVIEW";
          reason = "Couldn't be added automatically: " + (e instanceof Error ? e.message : String(e));
        }
      }
      if (!dryRun) await saveOffList(q, DRAFT_CLASS, g.key, nameKey, { ...info, status, reason, matchId });
      offList.push({ nameKey, ...info, status, reason });
    }

    const existing = rows(
        await q.execute({ sql: "select player_id from all_star_invites where game_key=?", args: [g.key] }),
      ),
      existingSet = new Set(existing.map((x: any) => Number(x.player_id)));
    const now = new Date().toISOString();
    let added = 0,
      updated = 0;
    const addedPlayers: any[] = [];
    for (const hit of found.values()) {
      if (existingSet.has(hit.player.id)) updated++;
      else {
        added++;
        addedPlayers.push({
          id: hit.player.id,
          name: hit.player.name,
          position: hit.player.position,
          college: hit.player.college,
          newToList: createdIds.has(hit.player.id),
          rosterKey: hit.rosterKey,
          rosterName: hit.rosterKey === "A" ? config.rosterAName : hit.rosterKey === "B" ? config.rosterBName : null,
        });
      }
      if (!dryRun) await saveInvite(q, g.key, hit.player.id, hit);
    }
    // How many players each page actually listed, so a page that loads but yields nothing is visible instead of looking like "no new invites".
    const sourceSummary = fetched.map(f => {
      const mine = invitees.filter(x => x.f === f);
      return {
        kind: f.source.kind,
        url: f.url,
        ok: !f.error,
        error: f.error,
        loginRequired: f.error === X_LOGIN_REQUIRED,
        listed: f.news ? newsHits : mine.length,
        skill: mine.filter(x => x.row.position && x.row.position !== "?").length,
      };
    });
    const scan = { checkedAt: now, matched: found.size, added, updated, newToList: createdIds.size, sourceSummary };
    if (!dryRun)
      await q.execute({
        sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
        args: ["all_star_scan_" + g.key, JSON.stringify(scan), now],
      });
    results.push({ gameKey: g.key, name: g.name, ...scan, addedPlayers, offList });
  }
  return {
    checkedAt: new Date().toISOString(),
    dryRun,
    results,
    totalAdded: results.reduce((n, x) => n + x.added, 0),
    totalMatched: results.reduce((n, x) => n + x.matched, 0),
  };
}
