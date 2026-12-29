import { ensureTursoSchema } from "@/lib/turso";
import { workbookReference as w } from "@/lib/workbook-reference";
const MAP: Record<string, string> = {
  "appalachian state": "app state",
  "arizona state": "arizona st.",
  "arkansas state": "arkansas st.",
  army: "army west point",
  "ball state": "ball st.",
  "boise state": "boise st.",
  "central michigan": "central mich.",
  "colorado state": "colorado st.",
  "eastern michigan": "eastern mich.",
  "florida atlantic": "fla. atlantic",
  "florida state": "florida st.",
  "fresno state": "fresno st.",
  "georgia southern": "ga. southern",
  "georgia state": "georgia st.",
  "iowa state": "iowa st.",
  "jacksonville state": "jacksonville st.",
  "kansas state": "kansas st.",
  "kennesaw state": "kennesaw st.",
  "kent state": "kent st.",
  "michigan state": "michigan st.",
  "middle tennessee": "middle tenn.",
  "mississippi state": "mississippi st.",
  mizzou: "missouri",
  "new mexico state": "new mexico st.",
  "northern illinois": "niu",
  "ohio state": "ohio st.",
  "oklahoma state": "oklahoma st.",
  "oregon state": "oregon st.",
  "penn state": "penn st.",
  "sam houston state": "sam houston",
  "san diego state": "san diego st.",
  "san jose state": "san jose st.",
  "south florida": "south fla.",
  "southern miss": "southern miss.",
  "texas state": "texas st.",
  "ul monroe": "ulm",
  usc: "southern california",
  "utah state": "utah st.",
  "washington state": "washington st.",
  "western kentucky": "western ky.",
  "western michigan": "western mich.",
};
const norm = (s: string) => {
  const x = s.toLowerCase().trim().replace(/&amp;/g, "&");
  return MAP[x] || x;
};
const clean = (s: string) =>
  s
    .replace(/<td[^>]*>/g, "")
    .replace(/<\/td>/g, "")
    .replace(/<img[^>]*>/g, "")
    .replace(/<a[^>]*>/g, "")
    .replace(/<\/a>/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
async function fetchStat(kind: "passing" | "rushing") {
  const out: Record<string, any> = {};
  for (let page = 1; page <= 3; page++) {
    const stat = kind === "passing" ? 25 : 23,
      res = await fetch(`https://www.ncaa.com/stats/football/fbs/current/team/${stat}/p${page}`, {
        headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
        cache: "no-store",
      });
    if (!res.ok) break;
    const html = await res.text(),
      body = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)?.[1];
    if (!body) break;
    const rows = body.match(/<tr[^>]*>([\s\S]*?)<\/tr>/g) || [];
    if (!rows.length) break;
    for (const row of rows) {
      const school = row.match(/<a href="[^"]*"[^>]*class="school"[^>]*>([^<]+)<\/a>/)?.[1];
      if (!school) continue;
      const cells = (row.match(/<td[^>]*>([\s\S]*?)<\/td>/g) || []).map(clean);
      if (kind === "passing" && cells.length >= 10)
        out[norm(school)] = {
          games: cells[2],
          completions: cells[4],
          attempts: cells[3],
          yards: cells[6],
          yardsPerAttempt: cells[7],
          yardsPerComp: cells[8],
          touchdowns: cells[9],
          interceptions: cells[5],
        };
      if (kind === "rushing" && cells.length >= 7)
        out[norm(school)] = { rushes: cells[3], yards: cells[4], yardsPerRush: cells[5], touchdowns: cells[6] };
    }
  }
  return out;
}
const num = (v: any) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
export async function POST() {
  try {
    const [passing, rushing] = await Promise.all([fetchStat("passing"), fetchStat("rushing")]),
      q = await ensureTursoSchema(),
      unmatched: string[] = [];
    let updated = 0;
    for (const row of (w.colleges as any[]).slice(2)) {
      const team = String(row[1] || "").trim();
      if (!team) continue;
      const key = norm(team),
        p = passing[key] || passing[team.toLowerCase()],
        r = rushing[key] || rushing[team.toLowerCase()];
      if (!p && !r) {
        unmatched.push(team);
        await q.execute({
          sql: "update college_stats set games=null,completions=null,pass_attempts=null,pass_yards=null,pass_yards_per_attempt=null,pass_yards_per_completion=null,pass_tds=null,pass_interceptions=null,rushes=null,rush_yards=null,yards_per_rush=null,rush_tds=null,total_plays=null,updated_at=? where team=?",
          args: [new Date().toISOString(), team],
        });
        continue;
      }
      await q.execute({
        sql: "insert into college_stats(team,subdivision,rank,players_to_scout,players,games,completions,pass_attempts,pass_yards,pass_yards_per_attempt,pass_yards_per_completion,pass_tds,pass_interceptions,rushes,rush_yards,yards_per_rush,rush_tds,total_plays,yac,air_yards,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict(team) do update set games=coalesce(excluded.games,college_stats.games),completions=coalesce(excluded.completions,college_stats.completions),pass_attempts=coalesce(excluded.pass_attempts,college_stats.pass_attempts),pass_yards=coalesce(excluded.pass_yards,college_stats.pass_yards),pass_yards_per_attempt=coalesce(excluded.pass_yards_per_attempt,college_stats.pass_yards_per_attempt),pass_yards_per_completion=coalesce(excluded.pass_yards_per_completion,college_stats.pass_yards_per_completion),pass_tds=coalesce(excluded.pass_tds,college_stats.pass_tds),pass_interceptions=coalesce(excluded.pass_interceptions,college_stats.pass_interceptions),rushes=coalesce(excluded.rushes,college_stats.rushes),rush_yards=coalesce(excluded.rush_yards,college_stats.rush_yards),yards_per_rush=coalesce(excluded.yards_per_rush,college_stats.yards_per_rush),rush_tds=coalesce(excluded.rush_tds,college_stats.rush_tds),updated_at=excluded.updated_at",
        args: [
          team,
          "FBS",
          num(row[0]),
          num(row[2]),
          String(row[3] || ""),
          num(p?.games),
          num(p?.completions),
          num(p?.attempts),
          num(p?.yards),
          num(p?.yardsPerAttempt),
          num(p?.yardsPerComp),
          num(p?.touchdowns),
          num(p?.interceptions),
          num(r?.rushes),
          num(r?.yards),
          num(r?.yardsPerRush),
          num(r?.touchdowns),
          num(row[21]),
          num(row[25]),
          num(row[26]),
          new Date().toISOString(),
        ],
      });
      const clearColumns = [
        ...(p ? [4, 5, 6, 7, 8, 9, 10, 11, 12, 13] : []),
        ...(r ? [14, 15, 16, 17, 18, 19] : []),
        20,
        21,
        22,
        23,
        24,
        27,
        28,
      ];
      for (const columnIndex of clearColumns)
        await q.execute({
          sql: "delete from college_stat_overrides where team=? and subdivision='FBS' and column_index=?",
          args: [team, columnIndex],
        });
      updated++;
    }
    return Response.json({
      updated,
      unmatched,
      passingTeams: Object.keys(passing).length,
      rushingTeams: Object.keys(rushing).length,
    });
  } catch (e: unknown) {
    return Response.json({ error: e instanceof Error ? e.message : "NCAA refresh failed" }, { status: 500 });
  }
}
