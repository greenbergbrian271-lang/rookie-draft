import { ensureTursoSchema, rows } from "@/lib/turso";
import { TRUSTED_HOSTS, hostOf, hostMatches, loadLearnedHosts, loadTrackerUrl } from "@/lib/draft-declarations";
import { namesSchool } from "@/lib/draft-declarations-priority";
import {
  classifyHeadline,
  headlineNames,
  isPortalHeadline,
  judgeNews,
  searchNews,
  type NewsItem,
  type NewsVerdict,
} from "@/lib/draft-declarations-news";
import { readTracker, schoolsAgree, normalizePlayerName } from "@/lib/draft-tracker";
import { playerNameSimilarity } from "@/lib/player-name";

// Shared by the Draft Declarations popup (/api/draft-declarations/scan) and the overnight check (/api/cron/draft-declarations),
// so both follow exactly the same rules: tracker first, then a free news search of trusted sources (no AI, no quota).

export type Evidence = {
  outlet: string;
  url: string;
  headline: string;
  date: string;
  claim: string;
  kind: "news" | "official" | "social" | "learned";
  grounded: boolean;
};
export type Result = {
  playerId: number;
  decision: "DECLARED" | "RETURNING" | "UNDECIDED";
  confidence: "High" | "Medium" | "Low" | "None";
  summary: string;
  evidence: Evidence[];
};

// Step 1 of a scan: read the master underclassmen tracker directly (no AI) and match its list to the undecided players.
// `extra`: players who left this class (the returning re-check), matched alongside the ones still in it.
export async function trackerMatches(
  draftClass: number,
  playerIds: number[],
  extra: any[] = [],
): Promise<TrackerPhase> {
  const wanted = new Set<number>(playerIds.map(Number).filter(Boolean));
  const url = await loadTrackerUrl(draftClass);
  if (!url)
    return {
      tracker: {
        ok: false,
        url: "",
        count: 0,
        error: "No tracker link is set for this class (gear icon).",
        unmatched: [],
      },
      results: [],
    };
  const read = await readTracker(url);
  if (!read.ok)
    return {
      tracker: { ok: false, url, count: 0, error: read.error || "Could not read the tracker.", unmatched: [] },
      results: [],
    };
  const c = await ensureTursoSchema();
  const all = [
    ...(rows(
      await c.execute({
        sql: "select id,name,position,college,draft_class from players where draft_class=?",
        args: [draftClass],
      }),
    ) as any[]),
    ...extra,
  ];
  // Players whose status is already decided are never touched or searched again.
  const decidedIds = new Set(
    (
      rows(
        await c.execute({ sql: "select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR')", args: [] }),
      ) as any[]
    ).map(r => Number(r.player_id)),
  );
  for (const id of decidedIds) wanted.delete(id);
  const byName = new Map<string, any[]>();
  for (const p of all) {
    const k = normalizePlayerName(p.name);
    if (!k) continue;
    (byName.get(k) || byName.set(k, []).get(k)!).push(p);
  }
  const host = hostOf(url),
    outlet = host === "nfl.com" ? "NFL.com tracker" : host || "Tracker";
  const results: any[] = [],
    unmatched: string[] = [],
    used = new Set<number>();
  for (const e of read.entries) {
    let cands = byName.get(normalizePlayerName(e.name)) || [],
      fuzzy = false;
    // Spelling differences ("Sherril" vs "Sherrill"): same school and a near-identical name.
    if (!cands.length) {
      cands = all.filter(p => schoolsAgree(p.college || "", e.school) && playerNameSimilarity(p.name, e.name) >= 0.85);
      fuzzy = cands.length === 1;
      if (!fuzzy) cands = [];
    }
    const samePos = (p: any) => String(p.position || "").toUpperCase() === e.position;
    const best =
      cands.find(p => schoolsAgree(p.college || "", e.school) && samePos(p)) ||
      cands.find(p => schoolsAgree(p.college || "", e.school)) ||
      cands.find(samePos) ||
      (cands.length === 1 ? cands[0] : null);
    if (!best) {
      unmatched.push(e.name + " (" + e.position + ", " + e.school + ")");
      continue;
    }
    if (!wanted.has(Number(best.id)) || used.has(Number(best.id))) continue; // already declared / not in this scan
    used.add(Number(best.id));
    const schoolOk = schoolsAgree(best.college || "", e.school),
      posOk = samePos(best);
    const confidence = fuzzy ? "Medium" : schoolOk && posOk ? "High" : schoolOk || posOk ? "Medium" : "Low";
    const evidence: any[] = [
      {
        outlet,
        url,
        headline: "Listed under " + e.school,
        date: "",
        claim: "Listed as intending to enter the " + draftClass + " draft.",
        kind: hostMatches(host, TRUSTED_HOSTS) ? "news" : "learned",
        grounded: true,
      },
    ];
    if (e.url) {
      const h = hostOf(e.url);
      evidence.push({
        outlet: "Announcement linked by the tracker" + (h ? " (" + h + ")" : ""),
        url: e.url,
        headline: "",
        date: "",
        claim: "",
        kind: "tracker",
        grounded: true,
      });
    }
    results.push({
      playerId: Number(best.id),
      decision: "DECLARED",
      confidence,
      summary:
        "Listed on the " +
        outlet +
        " under " +
        e.school +
        (fuzzy
          ? ` as "${e.name}" (spelled differently from your list).`
          : schoolOk && posOk
            ? "."
            : " (school/position differs from your list, so check it)."),
      evidence,
      via: "tracker",
    });
  }
  return {
    tracker: { ok: true, url, count: read.entries.length, matched: results.length, unmatched: unmatched.slice(0, 40) },
    results,
  };
}

export type TrackerPhase = {
  tracker: { ok: boolean; url: string; count: number; matched?: number; error?: string; unmatched: string[] };
  results: any[];
};

// Decisions for a class start landing in mid-November of the season before; older headlines are last year's news.
export const seasonStart = (draftClass: number) => `${draftClass - 1}-11-15`;
const DECISION_WORDS =
  '("NFL draft" OR declares OR declaring OR returning OR return OR returns OR "re-signs" OR portal)';
const plainSchool = (college: string) =>
  String(college || "")
    .replace(/\(.*?\)/g, " ")
    .replace(/["\s]+/g, " ")
    .trim();

export function toResult(p: any, v: NewsVerdict, learned: string[]): Result & { via: string } {
  const top = v.used[0].item,
    portal = v.decision === "RETURNING" && isPortalHeadline(top.title);
  return {
    playerId: Number(p.id),
    decision: v.decision,
    confidence: v.confidence,
    via: "web",
    summary:
      `${portal ? "Transfer portal (counts as Returning) · " : ""}${top.outlet} (${top.date}): "${top.title}"${v.why ? " · " + v.why : ""}`.slice(
        0,
        300,
      ),
    evidence: v.used.slice(0, 4).map(({ item }) => ({
      outlet: item.outlet.slice(0, 60),
      url: item.url,
      headline: item.title.slice(0, 200),
      date: item.date,
      claim: item.title.slice(0, 300),
      kind: hostMatches(item.host, learned) && !hostMatches(item.host, TRUSTED_HOSTS) ? "learned" : "news",
      grounded: true,
    })),
  };
}
const judge = (p: any, items: NewsItem[], learned: string[]) =>
  judgeNews(items, String(p.name), {
    trusted: h => hostMatches(h, TRUSTED_HOSTS) || hostMatches(h, learned),
    namesSchool: t => namesSchool(p.college || "", t),
    since: seasonStart(Number(p.draft_class)),
  });

export function newsQuery(p: any) {
  const name = String(p.name)
    .replace(/"/g, "")
    .replace(/\s+(jr\.?|sr\.?|ii|iii|iv|v)$/i, "");
  return `"${name}" ${plainSchool(p.college)} ${DECISION_WORDS} after:${seasonStart(Number(p.draft_class))}`;
}

// Step 2 of a scan: search the news for up to 8 players. Only headlines from trusted outlets count as evidence.
export async function searchDecisions(playerIds: number[]): Promise<{ results: Result[]; searchesRun: number }> {
  const ids = playerIds.map(Number).filter(Boolean).slice(0, 8);
  if (!ids.length) return { results: [], searchesRun: 0 };
  const c = await ensureTursoSchema(),
    marks = ids.map(() => "?").join(",");
  const players = rows(
    await c.execute({
      sql: `select id,name,position,college,draft_class from players where id in (${marks})`,
      args: ids,
    }),
  ) as any[];
  const declared = new Set(
    (
      rows(
        await c.execute({ sql: "select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR')", args: [] }),
      ) as any[]
    ).map(r => Number(r.player_id)),
  );
  const todo = players.filter(p => !declared.has(Number(p.id))),
    learned = await loadLearnedHosts(),
    results: Result[] = [];
  // Four at a time, to stay polite to the news feed.
  for (let i = 0; i < todo.length; i += 4)
    results.push(
      ...(await Promise.all(
        todo.slice(i, i + 4).map(async (p): Promise<Result> => {
          const items = await searchNews(newsQuery(p));
          const v = judge(p, items, learned);
          return v
            ? toResult(p, v, learned)
            : {
                playerId: Number(p.id),
                decision: "UNDECIDED",
                confidence: "None",
                summary: "No qualifying announcement found.",
                evidence: [],
              };
        }),
      )),
    );
  return { results, searchesRun: todo.length };
}

// Every declare / return headline from a span of dates, matched against the undecided players. It takes the same handful of
// searches however many players there are, so it can run through the day; the 3 AM run still searches player by player.
export async function searchHeadlines(
  draftClass: number,
  from: string,
  to: string,
  opts: { site?: string; includeDecided?: boolean } = {},
) {
  const season = draftClass - 1,
    when = `after:${from} before:${new Date(Date.parse(to + "T00:00:00Z") + 86400000).toISOString().slice(0, 10)}`;
  const queries = [
    `"declares for the" "NFL draft" college football ${when}`,
    `declaring "${draftClass} NFL draft" college football ${when}`,
    `"returning to" college football "${season + 1} season" ${when}`,
    `("forgoes NFL draft" OR "bypasses NFL draft" OR "re-signs") college football ${when}`,
    ...["quarterback", "running back", "wide receiver", "tight end"].map(
      pos => `"transfer portal" "${pos}" enters ${when}`,
    ),
    ...(opts.site ? [`site:${opts.site} ("NFL draft" OR returning OR portal) ${when}`] : []),
  ];
  const seen = new Map<string, NewsItem>();
  for (let i = 0; i < queries.length; i += 4)
    for (const list of await Promise.all(queries.slice(i, i + 4).map(q => searchNews(q))))
      for (const it of list) seen.set(it.url, it);
  const learned = [...(await loadLearnedHosts()), ...(opts.site ? [opts.site] : [])];
  const items = [...seen.values()].filter(x => x.date >= from);
  const c = await ensureTursoSchema();
  const players = rows(
    await c.execute({
      sql:
        "select id,name,position,college,draft_class from players where draft_class=?" +
        (opts.includeDecided
          ? ""
          : " and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))"),
      args: [draftClass],
    }),
  ) as any[];
  const results: any[] = [];
  for (const p of players) {
    const about = items.filter(x => headlineNames(x.title, String(p.name)));
    if (!about.length) continue;
    const v = judge(p, about, learned);
    if (!v) continue;
    results.push({
      ...toResult(p, v, learned),
      name: String(p.name),
      position: String(p.position || ""),
      college: String(p.college || ""),
    });
  }
  return {
    results,
    found: items.filter(x => classifyHeadline(x.title)).length,
    notOnList: [] as string[],
    searchesRun: queries.length,
  };
}

// "Search back" for one source and date window. X posts can't be searched for free, so an X account's window is covered
// through the news instead (reporters' posts are written up quickly). A web source also gets a search of its own site.
export const searchBackSource = (
  src: { kind: "x" | "web"; value: string; url: string; label: string },
  draftClass: number,
  from: string,
  to: string,
) => searchHeadlines(draftClass, from, to, { site: src.kind === "web" ? hostOf(src.url) : undefined });
