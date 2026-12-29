// Photo fixes for one draft class: players with no saved headshot, or whose saved one no longer loads.
// Player records are never written to (past classes are locked); results are kept in the cache per class.
// Every photo is checked before it is used, and a namesake at another school is rejected.
// A player with no photo anywhere gets his own school's logo.
import { ensureTursoSchema, rows } from "@/lib/turso";
import { collegeKey, findCollegeTeam, resolvePlayerMedia } from "@/lib/college-team";
import { nflPlayersCached } from "@/lib/in-season-leagues";
import { normalizePlayerName, playerNameKey } from "@/lib/player-name";
import { cacheGet, cacheSet } from "@/lib/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const BATCH = 36,
  TTL = 90 * 86400,
  RETRY_MISS = 14 * 86400_000;
/** saved: the player's own headshot when checked. url: replacement ("" = none found). ok: the saved one works. */
type Entry = { saved: string; ok?: boolean; url: string; logo: string; at: number; why?: string; tried?: boolean };
const espn = (league: string, id: unknown) =>
  /^\d+$/.test(String(id ?? "")) ? `https://a.espncdn.com/i/headshots/${league}/players/full/${id}.png` : "";

// ESPN profiles found by hand (school and position checked) for players the search misses. Keyed by name and class, so a namesake can't match.
const VERIFIED: Record<string, string> = Object.fromEntries(
  [
    ["Sawyer Robertson", 2026, "4432759"],
    ["Rahsul Faison", 2026, "5156933"],
    ["Le'Veon Moss", 2026, "4685470"],
    ["Eric McAlister", 2026, "4602185"],
    ["Devin Voisin", 2026, "4570507"],
    ["Samuel Brown", 2025, "4587977"],
  ].map(([name, year, id]) => [playerNameKey(name) + "|" + year, String(id)]),
);

/** Throws when the host can't be reached, so an outage is never remembered as "no photo". */
async function loads(url: string) {
  if (!url) return false;
  const r = await fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (r.status >= 500 || r.status === 429) throw new Error("Photo host " + r.status);
  return r.ok && /^image\//.test(r.headers.get("content-type") || "image/");
}
const lastName = (name: unknown) => normalizePlayerName(name).split(/\s+/).pop() || "";
async function firstThatLoads(urls: string[]) {
  for (const url of urls) if (await loads(url)) return url;
  return "";
}

export async function GET(req: Request) {
  try {
    const draftClass = Number(new URL(req.url).searchParams.get("draftClass"));
    if (!Number.isInteger(draftClass) || draftClass < 2000 || draftClass > 2100)
      return Response.json({ error: "Valid draftClass required." }, { status: 400 });
    const c = await ensureTursoSchema();
    const players = rows(
      await c.execute({
        sql: "select id,name,position,college,headshot_url from players where draft_class=? order by watch_order,id",
        args: [draftClass],
      }),
    ) as any[];
    const key = "player-photos:v3:" + draftClass,
      verifiedId = (p: any) => VERIFIED[playerNameKey(p.name) + "|" + draftClass],
      known = (await cacheGet<Record<string, Entry>>(key)) || {},
      now = Date.now();
    const current = (p: any) => {
      const e = known[String(p.id)];
      return e &&
        e.saved === String(p.headshot_url || "") &&
        (e.ok || e.url || (now - e.at < RETRY_MISS && !(verifiedId(p) && !e.tried)))
        ? e
        : undefined;
    };
    const todo = players.filter(p => !current(p)),
      batch = todo.slice(0, BATCH);
    let failed = 0;
    if (batch.length) {
      const byName = new Map<string, any[]>(),
        byLast = new Map<string, any[]>();
      try {
        for (const p of Object.values(await nflPlayersCached())) {
          const k = playerNameKey(p?.full_name || [p?.first_name, p?.last_name].join(" "));
          if (!k) continue;
          byName.set(k, [...(byName.get(k) || []), p]);
          const last = lastName(p.last_name);
          byLast.set(last, [...(byLast.get(last) || []), p]);
        }
      } catch {}
      const check = async (p: any) => {
        const saved = String(p.headshot_url || ""),
          name = String(p.name),
          college = String(p.college || "");
        if (saved && (await loads(saved))) {
          known[String(p.id)] = { saved, ok: true, url: "", logo: "", at: now };
          return;
        }
        const team = await findCollegeTeam(college),
          logo = team?.logo || "";
        // Sleeper lists school and rookie year, so a match there is the right man, and gives his ESPN id.
        const position = (x: any) => x.position === p.position || (x.fantasy_positions || []).includes(p.position),
          school = (x: any) => Boolean(x.college) && collegeKey(x.college) === collegeKey(college),
          rookie = (x: any) => String(x.metadata?.rookie_year || "") === String(draftClass);
        let pro = (byName.get(playerNameKey(name)) || []).find(x => position(x) && (school(x) || rookie(x)));
        // Nicknames ("Mo" / "Mohamed"): same surname, school and position, plus the same rookie year or first two letters. Must be the only one.
        if (!pro) {
          const first = normalizePlayerName(name).slice(0, 2),
            near = (byLast.get(lastName(name)) || []).filter(
              x =>
                position(x) &&
                school(x) &&
                (rookie(x) || normalizePlayerName(x.first_name || "").slice(0, 2) === first),
            );
          if (near.length === 1) pro = near[0];
        }
        const urls = [verifiedId(p), pro?.espn_id]
          .flatMap(id => [espn("college-football", id), espn("nfl", id)])
          .filter(Boolean);
        let why = "";
        const media = await resolvePlayerMedia(pro?.full_name || name, college);
        const same = !media.teamId || !team || String(media.teamId) === String(team.id);
        if (media.espnId && same)
          urls.push(media.url, espn("college-football", media.espnId), espn("nfl", media.espnId));
        else if (media.espnId) why = "ESPN match is at another school";
        if (pro) urls.push(`https://sleepercdn.com/content/nfl/players/${pro.player_id}.jpg`);
        const url = await firstThatLoads([...new Set(urls.filter(Boolean))]);
        known[String(p.id)] = {
          saved,
          url,
          logo,
          at: now,
          tried: Boolean(verifiedId(p)),
          ...(url ? {} : { why: why || (urls.length ? "no working photo" : "not found") }),
        };
      };
      for (let i = 0; i < batch.length; i += 8)
        await Promise.all(
          batch.slice(i, i + 8).map(p =>
            check(p).catch(() => {
              failed++;
            }),
          ),
        );
      if (batch.length > failed) await cacheSet(key, known, TTL);
    }
    const fixes: Record<string, { url: string; logo: string }> = {},
      unresolved: any[] = [];
    for (const p of players) {
      const e = current(p);
      if (!e || e.ok) continue;
      fixes[String(p.id)] = { url: e.url, logo: e.logo };
      if (!e.url) unresolved.push({ id: p.id, name: p.name, college: p.college, logo: Boolean(e.logo), why: e.why });
    }
    // A whole batch failing means the photo hosts are unreachable: stop, and let a later visit try again.
    return Response.json({
      fixes,
      unresolved,
      remaining: batch.length && failed === batch.length ? 0 : todo.length - batch.length + failed,
    });
  } catch (e: any) {
    return Response.json({ error: "Could not load photos", detail: e?.message }, { status: 500 });
  }
}
