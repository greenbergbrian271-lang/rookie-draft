import { ensureTursoSchema, rows } from "@/lib/turso";
import { fetchAllStarSource, safeHttpsUrl } from "@/lib/all-star-games";
import { normalizePlayerName } from "@/lib/draft-tracker";
import { hostOf } from "@/lib/draft-declarations";
import { dropUndone } from "@/lib/draft-declarations-news";

// "Check these sources first": X accounts and web pages Brian adds in the Draft Declarations gear settings.
// They are read directly (no AI web search, so no search quota is used), right after the master tracker and before
// the general web search. A player is only matched when his full name appears in a post / near the text, and the
// wording around it says declare or return. Returning findings always wait for review; Declared findings are applied
// automatically only when the post also names his school.

export const PRIORITY_KEY = "draft_declarations_priority_sources_v1";
export type PrioritySource = {
  id: string;
  kind: "x" | "web";
  value: string;
  url: string;
  label: string;
  addedAt: string;
};

export function parseSourceInput(raw: string): PrioritySource | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const now = new Date().toISOString();
  const handle = (h: string) =>
    /^[A-Za-z0-9_]{1,15}$/.test(h)
      ? {
          id: "x:" + h.toLowerCase(),
          kind: "x" as const,
          value: h,
          url: "https://x.com/" + h,
          label: "@" + h,
          addedAt: now,
        }
      : null;
  if (/^@?[A-Za-z0-9_]{1,15}$/.test(s)) return handle(s.replace(/^@/, ""));
  const url = safeHttpsUrl(/^https?:\/\//i.test(s) ? s : "https://" + s);
  if (!url) return null;
  const u = new URL(url),
    host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "x.com" || host === "twitter.com" || host === "mobile.twitter.com") {
    const h = u.pathname.split("/").filter(Boolean)[0] || "";
    return handle(h);
  }
  return {
    id: "web:" + url.toLowerCase(),
    kind: "web",
    value: url,
    url,
    label: host + (u.pathname.length > 1 ? u.pathname.replace(/\/$/, "") : ""),
    addedAt: now,
  };
}

export async function loadPrioritySources(c?: any): Promise<PrioritySource[]> {
  try {
    c = c || (await ensureTursoSchema());
    const r = rows(await c.execute({ sql: "select value from settings where key=?", args: [PRIORITY_KEY] }))[0] as any;
    const v = JSON.parse(String(r?.value || "[]"));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export async function savePrioritySources(c: any, list: PrioritySource[]) {
  const now = new Date().toISOString();
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [PRIORITY_KEY, JSON.stringify(list.slice(0, 40)), now],
  });
}

const RETURN_RE =
  /\b(return(s|ing)? (to|for) (school|college|campus|[a-z.&' ]{2,30}for)|will return|is returning|(he'?s|i'?m) returning|returning for (his|a|another|one|the)|run(ning)? it back|one more (year|season|ride)|another (year|season) (at|in|with)|coming back (to|for|in)|back for (his|a|another|one)|staying (in school|at|with|in)|stay(s)? in school|withdraw(s|n|ing)? from the|will not (declare|enter)|won'?t (declare|enter)|not (declaring|entering)|bypass(es|ing)? the)\b/i;
const DECLARE_RE =
  /\b(declar(e|es|ed|ing) (for )?the (20\d\d )?(nfl )?draft|declares for|has declared|enter(s|ing|ed)? the (20\d\d )?nfl draft|(intends?|intention|plans?|decided|decides) to (enter|declare for) the (20\d\d )?(nfl )?draft|forgo(es|ing)? (his )?(remaining|final|senior|last)|turn(s|ing)? pro|going pro|headed to the nfl|accepted (an|his) invit)/i;
// Entering the transfer portal counts as RETURNING (he stays in college, at a new school). Brian fixes the rare
// portal player who later declares by hand. Returning calls always wait for review.
const PORTAL_RE =
  /\b(enter(s|ing|ed)?( his name)?( in| into)? the (ncaa )?(transfer )?portal|plans? to (enter|hit) the (ncaa )?(transfer )?portal|(in|into|to) the (ncaa )?transfer portal|transfer portal entry|entering the portal|hit(s|ting)? the portal)\b/i;
// Posts as read from X: "[@TransferPortal](https://x.com/TransferPortal)" -> "transfer portal", "#TransferPortal" -> "transfer portal".
// (Hayes Fawcett writes "plans to enter the @TransferPortal", which the plain "transfer portal" wording never matched.)
export function plainPost(text: string) {
  return String(text || "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[@#]?\b(ncaa)?transfer_?portal\b/gi, "transfer portal");
}
export function isPortalEntry(text: string) {
  return PORTAL_RE.test(plainPost(text));
}

export function classifyDecision(raw: string): "DECLARED" | "RETURNING" | null {
  const text = plainPost(raw);
  const r = RETURN_RE.test(text) || PORTAL_RE.test(text),
    d = DECLARE_RE.test(text);
  if (r && !d) return "RETURNING";
  if (d && !r) return "DECLARED";
  return null; // both or neither: not clear enough to call
}

type Segment = { text: string; url: string; when: string; postedOn?: string; names?: string[] }; // names = display names of the accounts a post tags; postedOn = YYYY-MM-DD when the source gives a real date

// X accounts: first X's public embed timeline (structured posts), then the page reader as a fallback.
function decodeHtml(s: string) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
export async function readXSyndication(handle: string): Promise<Segment[]> {
  const r = await fetch(
    "https://syndication.twitter.com/srv/timeline-profile/screen-name/" + encodeURIComponent(handle),
    {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        accept: "text/html",
      },
    },
  );
  if (!r.ok) throw new Error("X embed feed HTTP " + r.status);
  const html = await r.text(),
    m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("X embed feed had no posts");
  const data = JSON.parse(m[1]);
  const entries: any[] = data?.props?.pageProps?.timeline?.entries || [];
  const out: Segment[] = [];
  for (const e of entries) {
    const t = e?.content?.tweet;
    if (!t) continue;
    const base = t.retweeted_status || t;
    const text = decodeHtml(String(base.full_text || base.text || ""));
    const user = String(base.user?.screen_name || handle),
      id = String(base.id_str || t.id_str || "");
    if (!text || !id) continue;
    const d = Date.parse(String(t.created_at || ""));
    out.push({
      text,
      url: `https://x.com/${user}/status/${id}`,
      when: Number.isFinite(d)
        ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })
        : "",
      postedOn: Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : undefined,
      names: (base.entities?.user_mentions || []).map((u: any) => decodeHtml(String(u?.name || ""))).filter(Boolean),
    });
  }
  if (!out.length) throw new Error("X embed feed returned 0 posts");
  return out;
}
export async function readSource(
  src: PrioritySource,
): Promise<{ segs: Segment[]; reader: string; sample: string; notes: string[] }> {
  const notes: string[] = [];
  if (src.kind === "x") {
    try {
      const segs = await readXSyndication(src.value);
      return {
        segs,
        reader: "X embed feed",
        sample: segs
          .slice(0, 2)
          .map(x => x.text)
          .join(" | ")
          .slice(0, 300),
        notes,
      };
    } catch (e: any) {
      notes.push(String(e?.message || e));
    }
  }
  const { text } = await fetchAllStarSource(src.url);
  const segs = segmentsFor(src, src.kind === "web" ? decodeHtml(text).replace(/&#x27;|&#39;/g, "'") : text);
  if (src.kind === "x" && !segs.length)
    notes.push("page reader returned no posts (X often hides profiles from logged-out readers)");
  return { segs, reader: "page reader", sample: text.replace(/\s+/g, " ").slice(0, 300), notes };
}
// X profile pages (read through the same reader the all-star check uses) list each post after its status link: "[Dec 11](https://x.com/h/status/123) text…".
function segmentsFor(src: PrioritySource, text: string): Segment[] {
  if (src.kind === "x") {
    const re = /\[([^\]]{1,20})\]\((https:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+)[^)]*\)/g;
    const hits: { at: number; end: number; url: string; when: string }[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) hits.push({ at: m.index, end: m.index + m[0].length, url: m[2], when: m[1] });
    if (hits.length)
      return hits.map((h, i) => ({
        text: text.slice(h.end, Math.min(i + 1 < hits.length ? hits[i + 1].at : text.length, h.end + 1200)),
        url: h.url,
        when: h.when,
      }));
    // Other layout: "## Name's posts" followed by one "*   post text" bullet per post (no per-post links).
    const body = text.slice(Math.max(0, text.search(/##[^\n]*posts/i)));
    const items = body
      .split(/\n\s*\*\s{1,4}/)
      .slice(1)
      .map(t => t.trim())
      .filter(t => t.length > 20);
    return items.map(t => {
      const link = /https:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status\/\d+/.exec(t);
      return { text: t.slice(0, 1200), url: link ? link[0] : src.url, when: "" };
    });
  }
  return [{ text, url: src.url, when: "" }];
}

const norm = (s: string) => " " + normalizePlayerName(s) + " ";
export function namesSchool(college: string, text: string) {
  const t =
      " " +
      String(text || "")
        .toLowerCase()
        .replace(/[^a-z0-9&]+/g, " ") +
      " ",
    c = String(college || "")
      .toLowerCase()
      .replace(/\(.*?\)/g, " ")
      .replace(/[^a-z0-9&]+/g, " ")
      .trim();
  if (c && t.includes(" " + c + " ")) return true; // "tcu", "lsu", "ole miss", "texas a&m"
  return schoolWords(college).some(w => t.includes(" " + w + " "));
}
const schoolWords = (college: string) =>
  String(college || "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(university|of|the|college|state)\b/g, " ")
    .split(/[^a-z]+/)
    .filter(w => w.length >= 4);

export type PriorityReport = {
  label: string;
  url: string;
  ok: boolean;
  error?: string;
  posts: number;
  matched: number;
  reader?: string;
  sample?: string;
  notes?: string[];
};
// `returning`: match these players instead of the class (the returning re-check). Posts are read newest first, and the decision
// he is undoing ("declares after announcing his return") is ignored.
export async function priorityMatches(
  draftClass: number,
  playerIds: number[],
  only?: PrioritySource[],
  returning?: any[],
): Promise<{ sources: PriorityReport[]; results: any[] }> {
  const c = await ensureTursoSchema();
  const list = only || (await loadPrioritySources(c));
  if (!list.length) return { sources: [], results: [] };
  const wanted = new Set(playerIds.map(Number));
  const classify = (t: string) => classifyDecision(returning ? dropUndone(t) : t);
  const players = (
    returning ||
    (rows(
      await c.execute({ sql: "select id,name,position,college from players where draft_class=?", args: [draftClass] }),
    ) as any[])
  ).filter(p => wanted.has(Number(p.id)));
  const keyed = players.map(p => ({ p, key: norm(p.name) })).filter(x => x.key.trim().split(" ").length >= 2);
  const results = new Map<number, any>(),
    sources: PriorityReport[] = [];
  for (const src of list) {
    try {
      const read = await readSource(src),
        segs = returning
          ? [...read.segs].sort((a, b) => (b.postedOn || "").localeCompare(a.postedOn || ""))
          : read.segs;
      let matched = 0;
      for (const seg of segs) {
        const hay = norm(seg.text);
        for (const { p, key } of keyed) {
          const at = hay.indexOf(key);
          if (at < 0) continue;
          let window = seg.text,
            decision: "DECLARED" | "RETURNING" | null = null;
          if (src.kind === "web") {
            // Pages: look at every mention of the full name. Tracker tables put a status right after the name
            // ("Luke Hasz Returning · Dec. 2", "Junior Sherrill WR Vanderbilt No. 105 Declared"); the first status word wins,
            // and statuses that aren't a decision (All-Star Invite, Opting out, Undecided…) count as no call.
            const nameRe = new RegExp(
              String(p.name)
                .trim()
                .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
                .replace(/'/g, "['’ʼ`´]?")
                .replace(/\s+/g, "\\s+"),
              "gi",
            );
            const calls = new Set<string>();
            let firstAt = -1,
              m: RegExpExecArray | null;
            while ((m = nameRe.exec(seg.text))) {
              // Link labels like "Open source for Luke Hasz (new tab)" are followed by the NEXT row: ignore them.
              if (/source for\s*$/i.test(seg.text.slice(Math.max(0, m.index - 20), m.index))) continue;
              if (firstAt < 0) firstAt = m.index;
              const fwd = seg.text
                .slice(m.index + m[0].length, m.index + m[0].length + 60)
                .split(/\(new tab\)|Open source for|\.\s/i)[0]; // stays inside his row / sentence
              const t =
                /\b(Returning|Declared|All-Star Invite|Opting out|Undecided|Not announced|Transfer|Out \()/i.exec(fwd);
              if (t) {
                const w = t[1].toLowerCase();
                if (w === "returning" || w === "transfer") calls.add("RETURNING");
                else if (w === "declared") calls.add("DECLARED");
                else calls.add("OTHER");
                continue;
              }
              // Prose: only the sentence that names him.
              const a = Math.max(seg.text.lastIndexOf(". ", m.index), seg.text.lastIndexOf("\n", m.index)) + 1;
              let b = seg.text.indexOf(". ", m.index + m[0].length);
              if (b < 0 || b - m.index > 400) b = m.index + 300;
              const sentence = seg.text.slice(a, b),
                c = classify(sentence);
              if (c && namesSchool(p.college, sentence)) calls.add(c); // prose only counts when the same sentence names his school
            }
            if (firstAt < 0) continue;
            window = seg.text.slice(Math.max(0, firstAt - 60), firstAt + 340);
            const real = [...calls].filter(x => x !== "OTHER");
            if (calls.has("OTHER") && !real.length) continue;
            decision = real.length === 1 ? (real[0] as any) : null; // conflicting calls on one page: skip
          } else {
            decision = classify(window || seg.text.slice(0, 800));
          }
          if (!decision) continue;
          const portal =
            decision === "RETURNING" && PORTAL_RE.test(plainPost(window)) && !RETURN_RE.test(plainPost(window));
          const schoolNamed = namesSchool(p.college, window);
          const confidence = decision === "DECLARED" ? (schoolNamed ? "High" : "Low") : schoolNamed ? "High" : "Medium";
          const snippet = window.replace(/\s+/g, " ").trim().slice(0, 220);
          const prev = results.get(Number(p.id));
          if (prev && (prev.confidence === "High" || prev.decision !== decision)) continue; // keep the first clear call; conflicting calls stay with the first
          results.set(Number(p.id), {
            playerId: Number(p.id),
            decision,
            confidence,
            summary: `${portal ? "Transfer portal (counts as Returning) · " : ""}${src.label}${seg.when ? " (" + seg.when + ")" : ""}: "${snippet}"`,
            evidence: [
              {
                outlet: src.kind === "x" ? src.label + " on X" : hostOf(src.url) || src.label,
                url: seg.url,
                headline: snippet.slice(0, 140),
                date: "",
                claim: snippet,
                kind: "priority",
                grounded: true,
              },
            ],
            via: "priority",
            postedOn: seg.postedOn,
          });
          matched++;
        }
      }
      sources.push({
        label: src.label,
        url: src.url,
        ok: segs.length > 0,
        error: segs.length ? undefined : "No posts could be read (" + (read.notes.join("; ") || "empty page") + ")",
        posts: segs.length,
        matched,
        reader: read.reader,
        sample: read.sample,
        notes: read.notes,
      });
    } catch (e: any) {
      sources.push({
        label: src.label,
        url: src.url,
        ok: false,
        error: String(e?.message || "Could not read").slice(0, 160),
        posts: 0,
        matched: 0,
      });
    }
  }
  return { sources, results: [...results.values()] };
}
