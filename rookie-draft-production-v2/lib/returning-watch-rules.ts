// "Returning, still watching": a player who is going back to school but stays in this class while Brian finishes grading
// him. From February 1 he moves to the next class by himself, unless one of his team's games still needs work.
export const WATCH_TAG = "RETURNING_WATCH";

/** February 1 of the draft year: Feb 1, 2027 for the 2027 class. The same date every year. */
export const moveDate = (draftClass: number) => `${draftClass}-02-01`;
export const easternDay = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
export const moveIsDue = (draftClass: number, now = new Date()) => easternDay(now) >= moveDate(draftClass);

export type BlockingGame = { id: number; title: string; kickoff: string; status: "NEED_TO_GRADE" | "IN_PROGRESS" };

const key = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const parse = (v: any) => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};
/** The game's status exactly as the Game Notes page sections it. */
const statusOf = (g: any) => String(g.game_status || (Number(g.need_to_grade) ? "NEED_TO_GRADE" : "COMPLETED"));

function teamNames(g: any): string[] {
  const title = String(g.title || "")
    .replace(/\s*-\s*[A-Z][a-z]+\s+\d{1,2},\s+\d{4}$/, "")
    .split(/\s+(?:vs\.?|at|@)\s+/i);
  const saved = parse(g.matchup_snapshot)?.teams;
  return [
    g.home_team,
    g.away_team,
    ...(title.length === 2 ? title : []),
    ...(Array.isArray(saved) ? saved.flatMap((t: any) => [t?.name, t?.location, t?.displayName]) : []),
  ]
    .map(key)
    .filter(Boolean);
}

/**
 * His team's games that are still in Need to Grade or In Progress, plus any such game whose notes name him.
 * `aliases` are his school's names from ESPN. Without them (ESPN down), a looser match is used so he waits rather than
 * moves too early.
 */
export function blockingGames(
  player: { name: string; college: string },
  games: any[],
  aliases: string[] | null,
): BlockingGame[] {
  const exact = new Set([player.college, ...(aliases || [])].map(key).filter(Boolean)),
    college = key(player.college),
    name = key(player.name);
  return games
    .filter(g => ["NEED_TO_GRADE", "IN_PROGRESS"].includes(statusOf(g)))
    .filter(
      g =>
        teamNames(g).some(t => exact.has(t) || (!aliases && !!college && t.startsWith(college + " "))) ||
        (name.includes(" ") && (" " + key(g.notes) + " ").includes(" " + name + " ")),
    )
    .map(g => ({
      id: Number(g.id),
      title: String(g.title || ""),
      kickoff: String(g.kickoff || ""),
      status: statusOf(g) as BlockingGame["status"],
    }));
}
