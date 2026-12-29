import { cacheGet, cacheSet } from "@/lib/cache";
import { playerNameKey, samePlayerName } from "@/lib/player-name";
const norm = (s: string) =>
    String(s || "")
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/\s+/g, " "),
  aliases: Record<string, string> = {
    "miami fl": "miami",
    "miami florida": "miami",
    mizzou: "missouri",
    uconn: "connecticut",
    umass: "massachusetts",
    "nc state": "north carolina state",
    usc: "southern california",
    "ole miss": "mississippi",
    cal: "california",
    usf: "south florida",
    "app state": "appalachian state",
    wku: "western kentucky",
    byu: "brigham young",
    smu: "southern methodist",
    ucf: "central florida",
    utep: "texas el paso",
    utsa: "texas san antonio",
    fiu: "florida international",
    uab: "alabama birmingham",
    "texas aandm": "texas a m",
  };
export const collegeKey = (s: string) => aliases[norm(s)] || norm(s);
const KNOWN_ESPN_IDS: Record<string, string> = Object.fromEntries(
  [
    ["Darian Mensah", "5121169"],
    ["Demond Williams Jr.", "5079653"],
    ["Connor Weigman", "4685574"],
    ["Gunner Stockton", "4685578"],
    ["Braxton Woodson", "5158343"],
    ["Mark Fletcher Jr.", "4870736"],
    ["Antwan Raymond", "5209945"],
    ["Quintrevion Wisner", "4871076"],
    ["Gavin Sawchuk", "4685545"],
    ["Bryson Washington", "4954455"],
    ["J'Koby Williams", "5086393"],
    ["Sutton Smith", "4805256"],
    ["Reuben Owens II", "4870934"],
    ["Jordan Lyle", "5079591"],
    ["Lendon Phillips Jr.", "5155048"],
    ["Arlis Boardingham", "4702556"],
    ["DJ Vonnahme", "5218931"],
    ["Cole Spence", "4799991"],
    ["Elija Lofton", "5079503"],
    ["Dylan Wade", "4922996"],
    ["Bryant Wesco", "5112674"],
    ["Cooper Barkate", "4804878"],
    ["Junior Sherril", "5078165"],
    ["Eugene Wilson III", "4921154"],
    ["Wyatt Young", "5148787"],
    ["Ryan Wingo", "5218633"],
    ["Eric Singleton Jr.", "5095360"],
    ["Griffin Wilde", "5154734"],
    ["Trent Walker", "4879567"],
  ].map(([name, id]) => [playerNameKey(name), id]),
);
function logoOf(team: any) {
  return (
    team?.logo || team?.logos?.find?.((x: any) => x?.rel?.includes?.("default"))?.href || team?.logos?.[0]?.href || ""
  );
}
function collectTeams(x: any, out: any[] = []) {
  if (!x || typeof x !== "object") return out;
  if (x.team?.id) out.push(x.team);
  else if (x.id && (x.location || x.displayName)) out.push(x);
  if (Array.isArray(x)) for (const v of x) collectTeams(v, out);
  else for (const v of Object.values(x)) collectTeams(v, out);
  return out;
}
export async function collegeTeams() {
  const cached = await cacheGet<any[]>("cfb:teams:v2");
  if (cached?.length) return cached;
  const r = await fetch("https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?limit=1000", {
    next: { revalidate: 86400 },
  });
  if (!r.ok) throw new Error("ESPN teams " + r.status);
  const raw = collectTeams(await r.json()),
    seen = new Set<string>(),
    teams = raw
      .filter((t: any) => t?.id && !seen.has(String(t.id)) && !!seen.add(String(t.id)))
      .map((t: any) => ({
        id: String(t.id),
        location: t.location || "",
        displayName: t.displayName || "",
        shortDisplayName: t.shortDisplayName || "",
        name: t.name || "",
        abbreviation: t.abbreviation || "",
        logo: logoOf(t),
      }));
  await cacheSet("cfb:teams:v2", teams, 604800);
  return teams;
}
export async function findCollegeTeam(college: string) {
  const k = collegeKey(college),
    teams = await collegeTeams();
  return (
    teams.find((t: any) =>
      [t.location, t.displayName, t.shortDisplayName, t.name, t.abbreviation]
        .filter(Boolean)
        .some((n: string) => collegeKey(n) === k),
    ) || null
  );
}
function collectAthletes(x: any, out: any[] = []) {
  if (!x || typeof x !== "object") return out;
  if (
    (x.id || x.uid) &&
    (x.fullName || x.displayName || x.name) &&
    (x.position?.abbreviation || x.jersey || x.headshot)
  )
    out.push(x);
  if (Array.isArray(x)) for (const v of x) collectAthletes(v, out);
  else for (const v of Object.values(x)) collectAthletes(v, out);
  return out;
}
export async function teamRoster(teamId: string) {
  const key = "cfb:roster:" + teamId,
    cached = await cacheGet<any[]>(key);
  if (cached?.length) return cached;
  const r = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${teamId}/roster`,
    { next: { revalidate: 21600 } },
  );
  if (!r.ok) return [];
  const roster = collectAthletes(await r.json());
  await cacheSet(key, roster, 86400);
  return roster;
}
export async function teamSchedule(teamId: string, season: number) {
  const key = "cfb:team-schedule:v2:" + season + ":" + teamId,
    cached = await cacheGet<any[]>(key);
  if (cached) return cached;
  const urls = [2, 3].map(
    seasonType =>
      `https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${teamId}/schedule?season=${season}&seasontype=${seasonType}`,
  );
  const payloads = await Promise.all(
    urls.map(async url => {
      try {
        const r = await fetch(url, { next: { revalidate: 21600 } });
        if (!r.ok) return [];
        const j = await r.json();
        return Array.isArray(j.events) ? j.events : [];
      } catch {
        return [];
      }
    }),
  );
  const map = new Map<string, any>();
  for (const e of payloads.flat()) {
    const id = String(e?.id || "");
    if (id && !map.has(id)) map.set(id, e);
  }
  const events = [...map.values()].sort((a: any, b: any) => String(a?.date || "").localeCompare(String(b?.date || "")));
  await cacheSet(key, events, 21600);
  return events;
}
function scoreValue(x: any) {
  return String(x?.displayValue ?? x?.value ?? x ?? "");
}
function categoryForPlayer(box: any, teamId: string, athleteId: string, name: string) {
  const t = (box?.players || []).find((x: any) => String(x?.team?.id) === String(teamId));
  if (!t) return null;
  const c = (t.statistics || []).find((x: any) => x?.name === name);
  if (!c) return null;
  const a = (c.athletes || []).find((x: any) => String(x?.athlete?.id) === String(athleteId));
  if (!a) return null;
  return { labels: Array.isArray(c.labels) ? c.labels : [], stats: Array.isArray(a.stats) ? a.stats : [] };
}
function statValue(cat: any, label: string) {
  const i = cat?.labels?.indexOf(label);
  return i >= 0 ? cat.stats?.[i] : null;
}
function addPart(parts: string[], value: any, suffix: string, includeZero = true) {
  if (value === null || value === undefined || value === "") return;
  const n = Number(String(value).replace(/,/g, ""));
  if (!includeZero && Number.isFinite(n) && n === 0) return;
  parts.push(`${value} ${suffix}`);
}
export async function playerGameStatLine(eventId: string, teamId: string, athleteId: string, position: string) {
  if (!eventId || !teamId || !athleteId) return "";
  const key = `cfb:game-player:v1:${eventId}:${athleteId}`,
    cached = await cacheGet<{ line: string }>(key);
  if (cached) return cached.line || "";
  try {
    const r = await fetch(
      `https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=${eventId}`,
      { next: { revalidate: 21600 } },
    );
    if (!r.ok) return "";
    const j = await r.json(),
      passing = categoryForPlayer(j.boxscore, teamId, athleteId, "passing"),
      rushing = categoryForPlayer(j.boxscore, teamId, athleteId, "rushing"),
      receiving = categoryForPlayer(j.boxscore, teamId, athleteId, "receiving"),
      parts: string[] = [];
    if (position === "QB") {
      const ca = statValue(passing, "C/ATT");
      if (ca) parts.push(ca + " CMP");
      addPart(parts, statValue(passing, "YDS"), "YD");
      addPart(parts, statValue(passing, "TD"), "TD");
      addPart(parts, statValue(passing, "INT"), "INT");
      addPart(parts, statValue(rushing, "CAR"), "CAR");
      addPart(parts, statValue(rushing, "YDS"), "YD");
      const rtd = statValue(rushing, "TD");
      if (rtd && Number(rtd) > 0) addPart(parts, rtd, "RUSH TD");
    } else if (position === "RB") {
      addPart(parts, statValue(rushing, "CAR"), "CAR");
      addPart(parts, statValue(rushing, "YDS"), "YD");
      const rtd = statValue(rushing, "TD");
      if (rtd && Number(rtd) > 0) addPart(parts, rtd, "TD");
      addPart(parts, statValue(receiving, "REC"), "REC");
      addPart(parts, statValue(receiving, "YDS"), "YD");
      const recTd = statValue(receiving, "TD");
      if (recTd && Number(recTd) > 0) addPart(parts, recTd, "REC TD");
    } else {
      addPart(parts, statValue(receiving, "REC"), "REC");
      addPart(parts, statValue(receiving, "YDS"), "YD");
      const recTd = statValue(receiving, "TD");
      if (recTd && Number(recTd) > 0) addPart(parts, recTd, "TD");
    }
    const line = parts.join(", ");
    await cacheSet(key, { line }, 2592000);
    return line;
  } catch {
    return "";
  }
}
export async function teamScheduleWithPlayerStats(teamId: string, athleteId: string, position: string, season: number) {
  const events = await teamSchedule(teamId, season);
  return Promise.all(
    events.map(async (e: any) => {
      const comp = e?.competitions?.[0] || {},
        competitors = comp.competitors || [],
        me = competitors.find((x: any) => String(x?.id) === String(teamId) || String(x?.team?.id) === String(teamId)),
        opp = competitors.find((x: any) => x !== me),
        completed = Boolean(comp?.status?.type?.completed),
        neutral = Boolean(comp?.neutralSite),
        relation = neutral ? "vs" : me?.homeAway === "away" ? "@" : "vs",
        teamScore = scoreValue(me?.score),
        opponentScore = scoreValue(opp?.score),
        wl = completed ? (me?.winner === true ? "W" : me?.winner === false ? "L" : "T") : "",
        statusText = comp?.status?.type?.shortDetail || comp?.status?.type?.description || "",
        resultLine = completed
          ? `Final ${wl} ${teamScore}-${opponentScore} ${relation} ${opp?.team?.abbreviation || opp?.team?.shortDisplayName || "Opponent"}`
          : `${statusText || "Scheduled"} ${relation} ${opp?.team?.abbreviation || opp?.team?.shortDisplayName || "Opponent"}`,
        playerStats = completed ? await playerGameStatLine(String(e.id), teamId, athleteId, position) : "";
      return {
        id: String(e.id),
        date: e.date,
        name: e.name,
        shortName: e.shortName,
        completed,
        resultLine,
        playerStats,
        opponent: opp?.team?.displayName || "",
        opponentAbbr: opp?.team?.abbreviation || "",
        teamScore,
        opponentScore,
        status: statusText,
      };
    }),
  );
}
export type PlayerMediaResult = {
  teamId?: string;
  espnId: string;
  url: string;
  jersey: string | null;
  logo: string;
  source: string;
  reason: string;
};
function athleteMedia(a: any, source: string, fallbackLogo = ""): PlayerMediaResult {
  const espnId = String(a?.id || a?.uid || "").match(/(?:a:)?(\d+)$/)?.[1] || "",
    url = String(
      a?.headshot?.href ||
        a?.headshot ||
        a?.image?.default ||
        (espnId ? `https://a.espncdn.com/i/headshots/college-football/players/full/${espnId}.png` : ""),
    ),
    jersey = String(a?.jersey || "").trim() || null,
    logo = String(logoOf(a?.team) || fallbackLogo || "");
  return { teamId: /NFL/.test(source) ? "" : String(a?.team?.id || ""), espnId, url, jersey, logo, source, reason: "" };
}
function espnSearchImage(value: any): string {
  const candidates = [
    value?.image?.default?.href,
    value?.image?.default,
    value?.image?.href,
    value?.headshot?.href,
    value?.headshot,
    value?.thumbnail?.href,
  ];
  for (const item of candidates) if (typeof item === "string" && /^https?:\/\//.test(item)) return item;
  return "";
}
function espnSearchLink(value: any): string {
  const candidates = [value?.link?.web, value?.web, value?.href, value?.url, value?.links?.web?.href];
  for (const item of candidates) if (typeof item === "string") return item;
  return "";
}
function espnSearchId(value: any): string {
  const link = espnSearchLink(value),
    image = espnSearchImage(value),
    uid = String(value?.uid || "");
  return (
    link.match(/\/id\/(\d+)/)?.[1] ||
    image.match(/\/full\/(\d+)(?:\.|\/)/)?.[1] ||
    uid.match(/~a:(\d+)/)?.[1] ||
    String(value?.id || "").match(/^\d{4,}$/)?.[0] ||
    ""
  );
}
function collectEspnSearchCandidates(value: any, out: any[] = [], depth = 0): any[] {
  if (value == null || depth > 7) return out;
  if (Array.isArray(value)) {
    for (const item of value) collectEspnSearchCandidates(item, out, depth + 1);
    return out;
  }
  if (typeof value !== "object") return out;
  const name = String(value.displayName || value.fullName || value.name || "").trim(),
    id = espnSearchId(value);
  if (name && id) out.push(value);
  for (const child of Object.values(value))
    if (child && typeof child === "object") collectEspnSearchCandidates(child, out, depth + 1);
  return out;
}
async function searchEspnPlayer(name: string, college: string) {
  const u = new URL("https://site.web.api.espn.com/apis/search/v2");
  u.search = new URLSearchParams({ query: name, sport: "football", limit: "30" }).toString();
  const r = await fetch(u, { next: { revalidate: 604800 } });
  if (!r.ok) return null;
  const j = await r.json(),
    candidates = collectEspnSearchCandidates(j).filter((x: any) =>
      samePlayerName(x.displayName || x.fullName || x.name || "", name),
    );
  if (!candidates.length) return null;
  const unique = new Map<string, any>();
  for (const x of candidates) {
    const id = espnSearchId(x);
    if (id && !unique.has(id)) unique.set(id, x);
  }
  const ck = collegeKey(college),
    score = (x: any) => {
      let n = 0;
      const link = espnSearchLink(x),
        image = espnSearchImage(x),
        text = [
          link,
          image,
          x.subtitle,
          x.description,
          x.defaultLeagueSlug,
          x.sport,
          x.type,
          x.team?.displayName,
          x.team?.shortDisplayName,
        ]
          .filter(Boolean)
          .join(" ");
      if (/football|nfl|college-football|ncaaf/i.test(text)) n += 20;
      if (/basketball|baseball|soccer|hockey|golf/i.test(text)) n -= 40;
      if (/player|athlete/i.test(String(x.type || ""))) n += 3;
      if (ck) {
        const sk = collegeKey(text);
        if (sk === ck || sk.includes(ck) || ck.includes(sk)) n += 8;
      }
      return n;
    };
  const pool = [...unique.values()].sort((a, b) => score(b) - score(a));
  for (const hit of pool) {
    if (score(hit) < 0) continue;
    const espnId = espnSearchId(hit);
    if (!espnId) continue;
    for (const league of ["college-football", "nfl"]) {
      try {
        const d = await fetch(
          `https://site.web.api.espn.com/apis/common/v3/sports/football/${league}/athletes/${espnId}`,
          { next: { revalidate: 604800 } },
        );
        if (!d.ok) continue;
        const athlete = (await d.json())?.athlete;
        if (athlete && samePlayerName(athlete.displayName || athlete.fullName || "", name)) {
          return athleteMedia(
            athlete,
            league === "nfl" ? "ESPN NFL profile" : "ESPN college profile",
            espnSearchImage(hit),
          );
        }
      } catch {}
    }
    const image = espnSearchImage(hit),
      text = [espnSearchLink(hit), image, hit.subtitle, hit.description, hit.defaultLeagueSlug, hit.sport]
        .filter(Boolean)
        .join(" ");
    if (image && /football|nfl|college-football|ncaaf/i.test(text))
      return athleteMedia({ ...hit, id: espnId, headshot: { href: image } }, "ESPN football search");
  }
  return null;
}
async function knownEspnPlayer(name: string, logo: string): Promise<PlayerMediaResult | null> {
  const id = KNOWN_ESPN_IDS[playerNameKey(name)];
  if (!id) return null;
  try {
    const r = await fetch(
      `https://site.web.api.espn.com/apis/common/v3/sports/football/college-football/athletes/${id}`,
      { next: { revalidate: 604800 } },
    );
    if (r.ok) {
      const athlete = (await r.json())?.athlete;
      if (athlete) return athleteMedia(athlete, "ESPN verified ID", logo);
    }
  } catch {}
  return athleteMedia(
    { id, headshot: { href: `https://a.espncdn.com/i/headshots/college-football/players/full/${id}.png` } },
    "ESPN verified ID",
    logo,
  );
}
export async function resolvePlayerMedia(name: string, college: string) {
  const team = await findCollegeTeam(college).catch(() => null),
    logo = team?.logo || "";
  if (team) {
    const roster = await teamRoster(team.id),
      a = roster.find((x: any) =>
        [x.fullName, x.displayName, x.name, [x.firstName, x.lastName].filter(Boolean).join(" ")]
          .filter(Boolean)
          .some((n: string) => samePlayerName(n, name)),
      );
    if (a) return athleteMedia(a, "ESPN roster", logo);
  }
  const known = await knownEspnPlayer(name, logo);
  if (known) return known;
  const searched = await searchEspnPlayer(name, college);
  if (searched) return { ...searched, logo: logo || searched.logo };
  return {
    espnId: "",
    url: "",
    jersey: null,
    logo: String(logo || ""),
    source: "",
    reason: team ? "player-not-found" : "team-not-found",
  } as PlayerMediaResult;
}
