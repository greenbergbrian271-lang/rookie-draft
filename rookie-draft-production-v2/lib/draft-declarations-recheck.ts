import { ensureTursoSchema, rows } from "@/lib/turso";
import { TRUSTED_HOSTS, hostMatches, loadLearnedHosts } from "@/lib/draft-declarations";
import { loadPrioritySources, namesSchool, priorityMatches } from "@/lib/draft-declarations-priority";
import { newsQuery, seasonStart, toResult, trackerMatches, type Result } from "@/lib/draft-declarations-scan";
import { judgeReversal, searchNews } from "@/lib/draft-declarations-news";

// "Re-check returning players": has anyone marked Returning since declared for the draft he was leaving?
// Same sources and order as a normal scan (tracker, "check these sources first", then news). Read-only: approving a
// finding goes through /api/draft-declarations/overturn, which moves him back with his scouting report.

export type ReturningPlayer = {
  id: number;
  name: string;
  position: string;
  college: string;
  draft_class: number;
  markedOn: string;
};

/** Players the returning flow moved out of this class. They now sit in the next class; draft_class here is the one they left. */
export async function returningPlayers(draftClass: number): Promise<ReturningPlayer[]> {
  const c = await ensureTursoSchema();
  const list = rows(
    await c.execute({
      sql: "select p.id,p.name,p.position,p.college,max(r.moved_at) as moved_at from returning_player_reports r join players p on p.id=r.player_id and p.draft_class=r.to_draft_class where r.from_draft_class=? group by p.id order by p.position,p.name",
      args: [draftClass],
    }),
  ) as any[];
  return list.map(p => ({
    id: Number(p.id),
    name: String(p.name),
    position: String(p.position || ""),
    college: String(p.college || ""),
    draft_class: draftClass,
    markedOn: String(p.moved_at || "").slice(0, 10),
  }));
}

const RANK: Record<string, number> = { None: 0, Low: 1, Medium: 2, High: 3 };

/** Step 1: the tracker, then every priority source on its own, so one page still saying "returning" can't hide another's news. */
export async function recheckSources(draftClass: number, players: ReturningPlayer[]) {
  const ids = players.map(p => p.id),
    tm = await trackerMatches(draftClass, ids, players);
  const found = new Map<number, any>(tm.results.map((r: any) => [Number(r.playerId), r])),
    still = new Map<number, string[]>(),
    sources: any[] = [];
  for (const src of await loadPrioritySources()) {
    const pr = await priorityMatches(draftClass, ids, [src], players);
    sources.push(...pr.sources);
    for (const r of pr.results) {
      const id = Number(r.playerId),
        cur = found.get(id);
      if (r.decision === "RETURNING") {
        still.set(id, [...(still.get(id) || []), src.label]);
        continue;
      }
      const marked = players.find(p => p.id === id)?.markedOn || "";
      if (r.postedOn && marked && r.postedOn < marked) {
        r.confidence = "Low";
        r.summary += " · This is older than your Returning call (" + marked + "). Check it.";
      }
      if (!cur) found.set(id, r);
      else {
        cur.evidence = [...cur.evidence, ...r.evidence];
        if (RANK[r.confidence] > RANK[cur.confidence]) cur.confidence = r.confidence;
      }
    }
  }
  for (const [id, r] of found)
    if (still.has(id)) r.summary += " · Still listed as returning by " + still.get(id)!.join(", ") + ".";
  return {
    tracker: tm.tracker,
    priority: { sources, matched: [...found.values()].filter(r => r.via === "priority").length },
    results: [...found.values()],
  };
}

/** Step 2: the news, for up to 8 players. Anyone without a qualifying headline comes back UNDECIDED = no change found. */
export async function recheckNews(players: ReturningPlayer[]): Promise<Result[]> {
  const todo = players.slice(0, 8),
    learned = await loadLearnedHosts(),
    out: Result[] = [];
  for (let i = 0; i < todo.length; i += 4)
    out.push(
      ...(await Promise.all(
        todo.slice(i, i + 4).map(async (p): Promise<Result> => {
          const v = judgeReversal(await searchNews(newsQuery(p)), p.name, {
            trusted: h => hostMatches(h, TRUSTED_HOSTS) || hostMatches(h, learned),
            namesSchool: t => namesSchool(p.college, t),
            since: seasonStart(p.draft_class),
            markedOn: p.markedOn,
          });
          return v
            ? toResult(p, v, learned)
            : { playerId: p.id, decision: "UNDECIDED", confidence: "None", summary: "No change found.", evidence: [] };
        }),
      )),
    );
  return out;
}
