import { normalizePlayerName, playerNameKey, playerNameSimilarity } from "./player-name";

// Reads the player table a bowl publishes and decides what to do with invitees who are NOT on Players to Scout.
// Pure (no fetching, no database) so the rules can be unit tested.

export type OffListPolicy = "ADD" | "SKIP";
// Senior and East-West scouting staffs are trusted: their QB/RB/WR/TE invitees join the list. Hula and American are only listed.
export const DEFAULT_OFFLIST_POLICY: Record<string, OffListPolicy> = {
  "senior-bowl": "ADD",
  "shrine-bowl": "ADD",
  "hula-bowl": "SKIP",
  "american-bowl": "SKIP",
};
export const OFFLIST_POLICY_KEY = "all_star_offlist_policy";
// More brand-new players than this from one game in one check looks like a wrong page, so they wait for approval instead.
export const MAX_AUTO_ADDS = 20;

export type InviteRow = {
  name: string;
  college: string;
  rawPosition: string;
  position: string;
  via: "website" | "twitter" | "tracker";
};
export type ListPlayer = { id: number; name: string; position: string; college: string; draft_class: number };
export type OffListPlan = {
  status: "ON_LIST" | "IGNORE" | "ADD" | "SKIP" | "REVIEW";
  playerId?: number;
  reason?: string;
};

const SKILL: Record<string, string> = {
  QB: "QB",
  RB: "RB",
  HB: "RB",
  TB: "RB",
  WR: "WR",
  TE: "TE",
  QUARTERBACK: "QB",
  "RUNNING BACK": "RB",
  "WIDE RECEIVER": "WR",
  "TIGHT END": "TE",
};
const OTHER = new Set(
  "OL OT OG OC C G T LT RT LG RG IOL DL DT DE NT NG IDL EDGE ED ER LB ILB OLB MLB DB CB NB S SS FS SAF K PK P PT LS PUNTER KICKER FB".split(
    " ",
  ),
);
/** QB/RB/WR/TE, "" for a position that doesn't count in fantasy, or "?" when the bowl's label isn't a position at all. */
export function skillPosition(raw: string) {
  const v = raw.trim().toUpperCase();
  if (SKILL[v]) return SKILL[v];
  const parts = v
      .split(/[\/,&-]/)
      .map(x => x.trim())
      .filter(Boolean),
    hit = parts.map(x => SKILL[x]).find(Boolean);
  if (hit) return hit;
  return parts.length && parts.every(x => OTHER.has(x)) ? "" : "?";
}

const SCHOOL_ALIASES: Record<string, string> = {
  "brigham young": "BYU",
  "southern california": "USC",
  "louisiana state": "LSU",
  "southern methodist": "SMU",
  "texas christian": "TCU",
  mississippi: "Ole Miss",
  connecticut: "UConn",
  "central florida": "UCF",
  umass: "Massachusetts",
  "app state": "Appalachian State",
  "north carolina state": "NC State",
  pitt: "Pittsburgh",
  miami: "Miami (FL)",
  "miami fl": "Miami (FL)",
  "nevada las vegas": "UNLV",
  fau: "Florida Atlantic",
  usf: "South Florida",
};
export function aliasCollege(value: string) {
  const v = value.trim().replace(/\s+/g, " ");
  return SCHOOL_ALIASES[v.toLowerCase().replace(/-/g, " ")] || v;
}
const collegeKey = (v: string) =>
  aliasCollege(v)
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");

const SMALL = new Set(["TY", "BO", "JO", "AL", "ED", "CY", "MO", "LE", "DE", "LA", "ST", "DI", "DU", "EL", "VI", "AB"]);
/** Senior Bowl prints names in capitals; everything else is left exactly as the bowl wrote it. */
export function displayName(name: string) {
  const v = name.trim().replace(/\s+/g, " ");
  if (v !== v.toUpperCase()) return v;
  return v
    .split(" ")
    .map(w => {
      const bare = w.replace(/\./g, "");
      if (/^(II|III|IV|V)$/.test(bare)) return bare;
      if (/^[A-Z]{2}$/.test(bare) && !SMALL.has(bare) && bare !== "JR" && bare !== "SR") return w;
      return w
        .toLowerCase()
        .replace(/(^|[-'’.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
        .replace(/^Mc(\p{L})/u, (_, b) => "Mc" + b.toUpperCase());
    })
    .join(" ");
}

function cellText(html: string) {
  return html
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#0?39;|&#8217;|&#x27;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}
// The page's own heading says which game a table is for. Past rosters sit on some of the same sites.
function headingYear(before: string) {
  const text = before.replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  const years = text.match(/\b20[1-4]\d\b/g);
  return years ? Number(years[years.length - 1]) : null;
}
function rowsFromGrid(grid: string[][]): InviteRow[] {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z ]/g, "")
      .trim();
  for (let h = 0; h < Math.min(grid.length, 4); h++) {
    const head = grid[h].map(norm),
      at = (...names: string[]) => head.findIndex(x => names.includes(x));
    const pos = at("position", "pos"),
      first = at("first name", "first"),
      last = at("last name", "last"),
      full = at("name", "player", "player name", "full name"),
      college = at("college", "school", "university", "team");
    if (pos < 0 || !((first >= 0 && last >= 0) || full >= 0)) continue;
    return grid.slice(h + 1).flatMap(r => {
      const name = displayName(first >= 0 && last >= 0 ? `${r[first] || ""} ${r[last] || ""}` : r[full] || ""),
        raw = (r[pos] || "").trim();
      if (name.split(" ").length < 2 || !raw) return [];
      return [
        {
          name,
          college: college >= 0 ? aliasCollege(r[college] || "") : "",
          rawPosition: raw,
          position: skillPosition(raw),
          via: "website" as const,
        },
      ];
    });
  }
  return [];
}
/** Every player in the page's invite/roster tables for this draft class (HTML tables, or the markdown ones a text reader returns). */
export function parseInviteTables(raw: string, year: number): InviteRow[] {
  const out: InviteRow[] = [],
    seen = new Set<string>();
  const take = (grid: string[][], before: string) => {
    if (headingYear(before) !== year) return;
    for (const r of rowsFromGrid(grid)) {
      const k = playerNameKey(r.name) + "|" + collegeKey(r.college);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(r);
      }
    }
  };
  for (const m of raw.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const grid = [...m[0].matchAll(/<tr\b[\s\S]*?(?=<tr\b|<\/table>)/gi)].map(tr =>
      [...tr[0].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)(?=<\/t[hd]>|<t[hd]\b|<\/tr>|$)/gi)].map(c => cellText(c[1])),
    );
    take(grid, raw.slice(0, m.index));
  }
  if (!out.length) {
    const lines = raw.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim().startsWith("|")) continue;
      const start = i;
      while (i < lines.length && lines[i].trim().startsWith("|")) i++;
      const grid = lines
        .slice(start, i)
        .filter(l => !/^[\s|:-]+$/.test(l))
        .map(l =>
          l
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map(cellText),
        );
      take(grid, lines.slice(0, start).join("\n"));
    }
  }
  return out;
}

/** Tracker pages: a table (Pos | Name | School) or one line per player ("RB Gavin Sawchuk, Northwestern, rSr, 5110, 200, 4.50e"). */
export function parseTrackerPage(raw: string, year: number): InviteRow[] {
  const table = parseInviteTables(raw, year);
  if (table.length) return table.map(r => ({ ...r, via: "tracker" as const }));
  // Line lists carry the year in the page title, not beside each line. Last year's page must never count.
  const title = cellText(
    /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] || /^\s*Title:([^\n]*)/.exec(raw)?.[1] || "",
  );
  if (!title.includes(String(year))) return [];
  const lines = raw
    .replace(/<(script|style|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|h[1-6]|div)>/gi, "\n")
    .split("\n")
    .map(cellText);
  const out: InviteRow[] = [],
    seen = new Set<string>();
  for (const line of lines) {
    const m = /^[-*•\s]*([A-Z]{1,4}(?:\/[A-Z]{1,4})?)\s+(\p{Lu}[^,]{2,40}),\s*([^,]{2,40}),.*\b\d{4}\b/u.exec(
      line.replace(/\*\*/g, ""),
    );
    if (!m) continue;
    const name = displayName(m[2]),
      college = aliasCollege(m[3]),
      k = playerNameKey(name) + "|" + collegeKey(college);
    if (name.split(" ").length < 2 || seen.has(k)) continue;
    seen.add(k);
    out.push({ name, college, rawPosition: m[1], position: skillPosition(m[1]), via: "tracker" });
  }
  return out;
}
/** Two trackers spell some names differently ("Veltkamp" / "Veltcamp"): same position, same school, nearly the same name. */
export function sameInvitee(
  a: { name: string; position: string; college: string },
  b: { name: string; position: string; college: string },
) {
  return (
    a.position === b.position &&
    collegeKey(a.college) === collegeKey(b.college) &&
    playerNameSimilarity(a.name, b.name) >= 0.8
  );
}

const ACCEPTS =
  /\b(accept(s|ed|ing)?|invited?|invit(e|es|ation|ations)|selected|headed|heading|bound|earns?|to (play|participate|compete) in|set for)\b/i;
const NOT_ACCEPTED =
  /\?|\b(should|could|might|may|snub(s|bed)?|declin(e|es|ed)|turn(s|ed)? down|withdraws?|withdrew|opts? out|predict\w*|deserves?|hopes?|former|coach(es)?|mvp|recap|standouts?)\b/i;
const HEADLINE_POS: [RegExp, string][] = [
  [/\b(qb|quarterback)\b/i, "QB"],
  [/\b(rb|running back|tailback)\b/i, "RB"],
  [/\b(wr|wide receiver|receiver|wideout)\b/i, "WR"],
  [/\b(te|tight end)\b/i, "TE"],
  [
    /\b(ot|ol|og|dl|dt|lb|cb|db|edge|safety|cornerback|linebacker|center|guard|kicker|punter|long snapper|lineman|offensive tackle|defensive \w+)\b/i,
    "",
  ],
];
/** Does this news headline say this player accepted this bowl's invite? Needs his full name, the bowl and an acceptance. */
export function headlineAccepts(title: string, bowl: string, player: { name: string; position: string }): boolean {
  // "Navy All-American Bowl" is a high school game, not the American Bowl.
  const text = title.replace(/all[- ]american bowl/gi, " ");
  const name = " " + normalizePlayerName(player.name) + " ",
    hay = " " + normalizePlayerName(text + " .") + " ";
  if (name.trim().split(" ").length < 2 || !hay.includes(name) || !text.toLowerCase().includes(bowl.toLowerCase()))
    return false;
  if (!ACCEPTS.test(text) || NOT_ACCEPTED.test(text)) return false;
  const said = HEADLINE_POS.filter(([re]) => re.test(text)).map(([, p]) => p);
  return !said.length || said.includes(player.position); // "LB James Jones accepts…" is someone else
}

/** Skill players announced in "Invitation Accepted" posts. A post rarely gives a clean school, so these never add anyone on their own. */
export function parseInvitePosts(text: string): InviteRow[] {
  const out: InviteRow[] = [],
    seen = new Set<string>();
  const re =
    /\b(QB|RB|HB|WR|TE)\s+(\p{Lu}[\p{L}'’.\-]+(?:\s+\p{Lu}[\p{L}'’.\-]*){1,3})\s+(?:\(\[?@|from\s+(\p{Lu}[\p{L}&.' ]+?)\s+(?:is|has)\b)/gu;
  for (const m of text.matchAll(re)) {
    if (!/\baccept/i.test(text.slice(Math.max(0, m.index - 260), m.index + m[0].length + 160))) continue;
    const name = displayName(m[2]),
      k = playerNameKey(name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      name,
      college: m[3] ? aliasCollege(m[3]) : "",
      rawPosition: m[1],
      position: skillPosition(m[1]),
      via: "twitter",
    });
  }
  return out;
}

const surname = (n: string) => normalizePlayerName(n).split(" ").pop() || "";
/** What to do with one invitee, given the list, the archive, and this game's rule. */
export function planInvite(
  row: InviteRow,
  ctx: {
    draftClass: number;
    policy: OffListPolicy;
    players: ListPlayer[];
    archived: { player_name: string; college?: string | null }[];
  },
): OffListPlan {
  const key = playerNameKey(row.name),
    same = ctx.players.filter(p => playerNameKey(p.name) === key);
  const sameSchool = (c?: string | null) => !row.college || !c || collegeKey(row.college) === collegeKey(String(c));
  const mine = same.filter(p => p.draft_class === ctx.draftClass),
    hit = mine.find(p => sameSchool(p.college)) || mine[0];
  // A defender who shares a name with someone on the list, at another school, is a different person.
  if (hit && (row.position !== "" || sameSchool(hit.college))) return { status: "ON_LIST", playerId: hit.id };
  if (row.position === "") return { status: "IGNORE" };
  if (row.position === "?") return { status: "REVIEW", reason: `The bowl lists his position as "${row.rawPosition}".` };
  if (ctx.archived.some(a => playerNameKey(a.player_name) === key && sameSchool(a.college)))
    return { status: "REVIEW", reason: "You archived him earlier." };
  const later = same.find(p => p.draft_class > ctx.draftClass && sameSchool(p.college));
  if (later) return { status: "REVIEW", reason: `He is on your ${later.draft_class} list.` };
  const near = ctx.players.find(
    p =>
      p.draft_class === ctx.draftClass &&
      p.position === row.position &&
      Boolean(row.college) &&
      sameSchool(p.college) &&
      (playerNameSimilarity(p.name, row.name) >= 0.85 || surname(p.name) === surname(row.name)),
  );
  if (near) return { status: "REVIEW", playerId: near.id, reason: `Could be ${near.name}, already on your list.` };
  if (ctx.policy === "SKIP") return { status: "SKIP" };
  if (row.via === "twitter")
    return { status: "REVIEW", reason: "Seen on X only. He'll be added once the bowl's website lists him." };
  if (!row.college) return { status: "REVIEW", reason: "The bowl's page doesn't give his school." };
  return { status: "ADD" };
}
export function readPolicies(value: unknown): Record<string, OffListPolicy> {
  let saved: any = {};
  try {
    saved = JSON.parse(String(value || "{}")) || {};
  } catch {}
  return Object.fromEntries(
    Object.entries(DEFAULT_OFFLIST_POLICY).map(([k, d]) => [
      k,
      saved[k] === "ADD" || saved[k] === "SKIP" ? saved[k] : d,
    ]),
  );
}
