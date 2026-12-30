import { normalizePlayerName } from "./player-name";

// Free news search for declare / return decisions: Google News' RSS feed, read headline by headline with plain rules.
// No AI and no API key, so there is no quota to run out of. (It replaced Gemini's Google Search tool, whose free quota is gone.)
export type NewsItem = { title: string; outlet: string; host: string; url: string; date: string };
export type HeadlineCall = "DECLARED" | "RETURNING" | null;

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&(apos|#39|#x27);/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();

export function parseNewsFeed(xml: string): NewsItem[] {
  const out: NewsItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const pick = (re: RegExp) => decode(re.exec(m[1])?.[1] || "");
    const outlet = pick(/<source[^>]*>([\s\S]*?)<\/source>/),
      link = pick(/<link>([\s\S]*?)<\/link>/),
      ts = Date.parse(pick(/<pubDate>([\s\S]*?)<\/pubDate>/));
    let title = pick(/<title>([\s\S]*?)<\/title>/),
      host = "";
    if (outlet && title.endsWith(" - " + outlet)) title = title.slice(0, -(outlet.length + 3));
    try {
      host = new URL(pick(/<source[^>]*url="([^"]*)"/)).hostname.replace(/^www\./, "").toLowerCase();
    } catch {}
    if (title && link && host && Number.isFinite(ts))
      out.push({ title, outlet: outlet || host, host, url: link, date: new Date(ts).toISOString().slice(0, 10) });
  }
  return out;
}

export async function searchNews(query: string, retry = true): Promise<NewsItem[]> {
  const r = await fetch("https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=" + encodeURIComponent(query), {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok && retry && (r.status === 429 || r.status === 503)) {
    await new Promise(res => setTimeout(res, 3000));
    return searchNews(query, false);
  }
  if (!r.ok) throw new Error("The news search refused the request (HTTP " + r.status + ")");
  const xml = await r.text();
  if (!/<rss/i.test(xml)) throw new Error("The news search returned an unexpected page (HTTP 503)"); // e.g. a "too many requests" page
  return parseNewsFeed(xml);
}

// Not an announcement: questions, opinion, speculation, mock drafts, and stories about someone else's decision.
const NOT_NEWS =
  /\?|\bvs\.?(\s|$)|\b(should|could|might|may|would|if|expected|likely|considering|weighing|undecided|rumou?rs?|predict(s|ion|ions|ing)?|mock|projection|projected|profile|scouting report|big board|deadline|tracker|list of|must do|needs? to|wants?|offers?|hopes?|hoping|urges?|trying|convince|replac(e|es|ing|ement)|without|after losing|before declaring|teammates?|father|brother|former|hints?|possible|potential(ly)?|destinations?|landing spots?|best career move|means? for|calls? for|door open|claims?|claimed|linked|discuss(es|ed|ing)?|dilemma|future|whether|pays off|paying off|insider|said after|what .{1,40} said|buzz|questions)\b/i;
const STAYS =
  /\b(forgo(es|ing)?|skip(s|ping)?|bypass(es|ing)?|pass(es|ing)? on|put(s|ting)? off|delay(s|ing)?|withdraw(s|ing)? from|(does|did|will) not (enter|declare)|(won|doesn|didn)'?t (enter|declare)|not (entering|declaring)|instead of)\b.{0,30}\b(nfl|draft)\b/i;
const DECLARES =
  /\b(declar(es|ed|ing)|to declare|will declare) (early )?for (the )?((20\d\d|nfl) )*draft\b|\benter(s|ed|ing)? (the )?((20\d\d|nfl) )+draft\b|\bturn(s|ing)? pro\b|\bforgo(es|ing)? (his )?(senior|junior|final|remaining|last)\b|\b(heads|headed|leaves|leaving) (early )?(to|for) (the )?nfl\b/i;
const RETURNS =
  /\b(re-?sign(s|ed|ing)?|return(s|ing)? (to|for)|(will|to|plans to|set to|decides to) (return|stay|come back)|(announces|confirms) (his |he'?s |he is )?return(ing)?|(brings?|bringing|gets?|getting|welcomes?) back|(coming|comes|running it|runs it|run it) back|back (for|in) (20\d\d|his|a|another|one)|stay(s|ing) (at|in|with|put)|keeps?\b.{0,60}\bfor (the )?20\d\d)\b/i;
const PORTAL =
  /\b((enter(s|ed|ing)?|hit(s|ting)?|headed (to|for)|in|into) (his name (in|into) )?(the )?(ncaa )?(transfer )?portal|transfer portal (plans|entry|decision)|transfer(s|ring) (to|from)|(commits|flips) to)\b/i;
// "Returns" that are about playing, not about staying in school.
const ON_FIELD =
  /\b(injur(y|ies|ed)|practice|lineup|start(er|ing)|action|field|stage|punts?|kick(off|s)?|suspension|touchdowns?|bowl|playoffs?|quarterfinals?|semifinals?|game|week \d+|form|availability)\b/i;
// "Dante Moore returning to Oregon: ..." is about Moore, even if another player is named after the colon.
const clauses = (title: string) => title.split(/\s*[:;|—–]\s+|\s+-\s+/).filter(Boolean);

const plain = (t: string) => String(t || "").replace(/[@#]?\b(ncaa)?transfer_?portal\b/gi, "transfer portal");
export function isPortalHeadline(title: string) {
  return PORTAL.test(plain(title));
}
export function classifyHeadline(raw: string): HeadlineCall {
  const title = plain(raw);
  if (NOT_NEWS.test(title)) return null;
  if (STAYS.test(title)) return "RETURNING";
  const d = DECLARES.test(title),
    p = PORTAL.test(title),
    r = p || (RETURNS.test(title) && !ON_FIELD.test(title));
  return d === r ? null : d ? "DECLARED" : "RETURNING"; // both or neither: not clear enough to call
}
/** The call a headline makes about this player: read only the part of it that names him. `direct` = "<name> declares ...". */
export function callFor(title: string, name: string): { call: HeadlineCall; direct: boolean } {
  if (NOT_NEWS.test(title)) return { call: null, direct: false };
  for (const part of clauses(title)) {
    if (!headlineNames(part, name)) continue;
    const call = classifyHeadline(part);
    if (!call) continue;
    const m = DECLARES.exec(part),
      before = m ? key(part.slice(0, m.index) + " .") : "";
    const at = before.lastIndexOf(key(name));
    return { call, direct: call === "DECLARED" && at >= 0 && before.length - at - key(name).length <= 25 };
  }
  return { call: null, direct: false };
}

const key = (s: string) => " " + normalizePlayerName(s) + " ";
/** The headline has to carry the player's full name; "Johnson returns" could be anyone. */
export function headlineNames(title: string, name: string) {
  const k = key(name);
  return k.trim().split(" ").length >= 2 && key(title + " .").includes(k);
}

export type NewsCall = { item: NewsItem; call: "DECLARED" | "RETURNING" };
export type NewsVerdict = {
  decision: "DECLARED" | "RETURNING";
  confidence: "High" | "Medium" | "Low";
  used: NewsCall[];
  why: string;
};

/**
 * One player's verdict from his headlines. Only outlets in `trusted` count. Declared is saved without review at Medium or
 * High, so those need a headline that names his school as well; anything short of that, or any disagreement, is Low (review).
 */
export function judgeNews(
  items: NewsItem[],
  name: string,
  opts: { trusted: (host: string) => boolean; namesSchool: (title: string) => boolean; since: string },
): NewsVerdict | null {
  const calls: NewsCall[] = [],
    titles = new Set<string>();
  let direct = false;
  for (const item of items) {
    if (item.date < opts.since || !opts.trusted(item.host) || !headlineNames(item.title, name)) continue;
    const dup = item.host + key(item.title);
    if (titles.has(dup)) continue;
    titles.add(dup);
    const { call, direct: d } = callFor(item.title, name);
    if (call) {
      calls.push({ item, call });
      direct = direct || d;
    }
  }
  if (!calls.length) return null;
  calls.sort((a, b) => b.item.date.localeCompare(a.item.date));
  const decision = calls[0].call,
    used = calls.filter(c => c.call === decision),
    mixed = used.length < calls.length;
  const hosts = new Set(used.map(c => c.item.host)),
    school = used.some(c => opts.namesSchool(c.item.title));
  if (mixed)
    return {
      decision,
      confidence: "Low",
      used: calls,
      why: "Headlines disagree, so this uses the newest one. Check it.",
    };
  if (!school)
    return {
      decision,
      confidence: "Low",
      used,
      why: "No headline names his school, so make sure it's the same player.",
    };
  if (decision === "DECLARED" && !direct)
    return { decision, confidence: "Low", used, why: "The headline may be about someone else. Check it." };
  return { decision, confidence: hosts.size >= 2 ? "High" : "Medium", used, why: "" };
}

// --- Re-check of players already marked Returning ---
// A change of mind usually names both decisions ("declares for NFL Draft after announcing return"). Drop the one being
// undone, so the call comes from what he is doing now.
const PORTAL_EXIT =
  /\b(withdr(aws?|awn|ew|awing)|exit(s|ed|ing)?|pull(s|ed|ing)? out|backs? out|removes? his name)\s+(from|of)?\s*(the )?(ncaa )?(transfer )?portal\b/gi;
const UNDONE = /\b(after|despite|instead of|rather than|following|no longer)\b(?:(?!\.\s)[^,;:|—–\n])*/gi;
export function dropUndone(text: string) {
  return text.replace(PORTAL_EXIT, " ").replace(UNDONE, " ").replace(/\s+/g, " ").trim();
}
export function callNow(title: string, name: string): { call: HeadlineCall; direct: boolean } {
  if (NOT_NEWS.test(title)) return { call: null, direct: false };
  return callFor(dropUndone(title), name);
}

/**
 * Has a Returning player since declared? Unlike judgeNews, older "returning" headlines are expected and don't count
 * against him. Returns null unless a trusted headline says he is declaring. Nothing here is ever saved without review.
 */
export function judgeReversal(
  items: NewsItem[],
  name: string,
  opts: {
    trusted: (host: string) => boolean;
    namesSchool: (title: string) => boolean;
    since: string;
    markedOn: string;
  },
): NewsVerdict | null {
  const calls: NewsCall[] = [],
    titles = new Set<string>();
  let direct = false;
  for (const item of items) {
    if (item.date < opts.since || !opts.trusted(item.host) || !headlineNames(item.title, name)) continue;
    const dup = item.host + key(item.title);
    if (titles.has(dup)) continue;
    titles.add(dup);
    const { call, direct: d } = callNow(item.title, name);
    if (call) {
      calls.push({ item, call });
      if (call === "DECLARED") direct = direct || d;
    }
  }
  const newest = (call: string) =>
    calls
      .filter(c => c.call === call)
      .map(c => c.item.date)
      .sort()
      .pop() || "";
  const declaredOn = newest("DECLARED"),
    returnOn = newest("RETURNING");
  if (!declaredOn) return null;
  const old = !!opts.markedOn && declaredOn < opts.markedOn;
  if (old && returnOn > declaredOn) return null; // declared, then came back, then marked Returning: already settled
  const used = calls.filter(c => c.call === "DECLARED").sort((a, b) => b.item.date.localeCompare(a.item.date));
  const low = (why: string): NewsVerdict => ({ decision: "DECLARED", confidence: "Low", used, why });
  if (returnOn >= declaredOn) return low("Another headline from " + returnOn + " says he's returning. Check it.");
  if (old) return low("This is older than your Returning call (" + opts.markedOn + "). Check it.");
  if (!used.some(c => opts.namesSchool(c.item.title)))
    return low("No headline names his school, so make sure it's the same player.");
  if (!direct) return low("The headline may be about someone else. Check it.");
  return {
    decision: "DECLARED",
    confidence: new Set(used.map(c => c.item.host)).size >= 2 ? "High" : "Medium",
    used,
    why: "",
  };
}
