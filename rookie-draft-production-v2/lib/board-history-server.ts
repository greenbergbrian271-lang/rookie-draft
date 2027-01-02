// Feeds the real Final Draft Boards to lib/board-history.ts, through the same routes the page uses, so the saved
// ranks are the ranks on screen.
import { GET as getBoard } from "@/app/api/final-board/live/route";
import { GET as getRosters } from "@/app/api/dynasty-rosters/route";
import { getIntegrations } from "@/lib/integrations";
import { loadScoutingGlossary } from "@/lib/scouting-glossary-store";
import { ensureTursoSchema, rows } from "@/lib/turso";
import { LEAGUE_SHORT_LABELS } from "@/lib/final-board";
import { saveBoardHistory, type BoardSource } from "@/lib/board-history";

async function body(res: Response) {
  const j = await res.json();
  if (!res.ok) throw new Error(j?.detail || j?.error || "HTTP " + res.status);
  return j;
}

/** Why a league's saved roster can't be used, or null. The live board would quietly drop its handcuff bonuses. */
function rosterProblem(roster: any): string | null {
  if (!roster) return "its Sleeper roster is missing";
  if (roster.source !== "Sleeper") return "its roster is the old Google Sheet copy; refresh Sleeper on Dynasty Rosters";
  if (!roster.players?.length || !roster.startingCoverage?.length)
    return "its Sleeper roster is empty; refresh Sleeper on Dynasty Rosters";
  return null;
}

export async function activeDraftClass(c: any): Promise<number> {
  const r = rows(await c.execute("select value from settings where key='active_draft_class'"))[0],
    draftClass = Number(r?.value);
  if (!Number.isInteger(draftClass) || draftClass < 2027) throw new Error("The active draft class is not set");
  return draftClass;
}

export async function saveAllBoards(confirm?: Record<string, number>) {
  const c = await ensureTursoSchema(),
    draftClass = await activeDraftClass(c);
  const [integrations, glossary, rosterData] = await Promise.all([
    getIntegrations(),
    loadScoutingGlossary(c),
    getRosters()
      .then(body)
      .catch(() => null),
  ]);
  const load = (view: string) => async () => {
    const url = `http://internal/api/final-board/live?view=${encodeURIComponent(view)}&draftClass=${draftClass}`;
    return (await body(await getBoard(new Request(url)))).rows;
  };
  const boards: BoardSource[] = [
    { key: "base", label: "Base", tePremium: false, load: load("base") },
    { key: "tep", label: "TE Premium", tePremium: true, load: load("tep") },
    ...integrations.sleeper.leagues
      .filter(l => l.enabled !== false)
      .map(l => {
        const roster = rosterData?.rosters?.find((r: any) => r.key === l.key);
        return {
          key: "league:" + l.key,
          label: LEAGUE_SHORT_LABELS[l.key] || l.name,
          tePremium: Boolean(l.tePremium),
          load: load("league:" + l.key),
          rosterProblem: rosterProblem(roster),
          rosterPlayers: roster?.players?.length ?? 0,
        };
      }),
  ];
  const run = await saveBoardHistory(c, { draftClass, boards, glossary, confirm });
  return { ...run, rostersFrom: (rosterData?.refreshedAt as string) || null };
}
