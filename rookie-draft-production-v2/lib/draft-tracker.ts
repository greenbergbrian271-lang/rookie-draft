import { safeHttpsUrl, normalizeSourceText } from "@/lib/all-star-games";
import { normalizePlayerName } from "@/lib/player-name";

export type TrackerEntry = { name: string; position: string; school: string; url: string };
export type TrackerRead = { ok: boolean; url: string; via: string; entries: TrackerEntry[]; error?: string };

const POS = "QB|RB|WR|TE|FB|HB|OL|OT|OG|C|DL|DE|DT|EDGE|LB|CB|S|DB|K|P|ATH|IOL|NT";
const clean = (s: string) =>
  s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim();

// NFL.com serves server-rendered HTML; r.jina.ai returns markdown. Both are normalised to the same markdown-ish text first.
export function htmlToMarkdown(html: string) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(
      /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_m, l, t) => "\n" + "#".repeat(Number(l)) + " " + t.replace(/<[^>]+>/g, " ") + "\n",
    )
    .replace(
      /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_m, h, t) => "[" + t.replace(/<[^>]+>/g, " ") + "](" + h + ")",
    )
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|tr|ul|ol)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
}

// Tracker layout: a heading per school, then one bullet per player like "- [Austin Simmons, QB](https://x.com/…)".
// Also tolerates "Austin Simmons, QB" without a link, and "School" given as a bold/plain line above the bullets.
export function parseTracker(text: string): TrackerEntry[] {
  const out: TrackerEntry[] = [],
    seen = new Set<string>();
  let school = "",
    inList = false;
  const playerRe = new RegExp(
    "^\\s*(?:[-*•]\\s*)?(?:\\[\\s*)?([A-Z][A-Za-z.'’ʼ′`´\\- ]{1,48}?)\\s*,\\s*(" +
      POS +
      ")\\b[^\\]\\n]*?(?:\\]\\(([^)\\s]+)[^)]*\\))?\\s*(?:[—–-].*)?$",
  );
  for (const raw of text.split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) {
      const t = clean(h[1]);
      if (/prospects?\s+who\s+intend|intend\s+to\s+enter|declared|underclassmen\s+who/i.test(t)) {
        inList = true;
        school = "";
        continue;
      }
      if (/related\s+content|eligibility\s+q&a|^when\b|^who\b/i.test(t)) {
        if (/related\s+content/i.test(t)) inList = false;
        school = "";
        continue;
      }
      if (inList) school = t.replace(/\s*\(\d+\)\s*$/, "");
      continue;
    }
    if (!inList) continue;
    const m = line.match(playerRe);
    if (m) {
      const name = clean(m[1]),
        key = normalizePlayerName(name) + "|" + school;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, position: m[2].toUpperCase(), school, url: m[3] || "" });
      continue;
    }
    // A short all-caps / bold line with no comma is a school label in some layouts.
    if (
      !/[,\[]/.test(line) &&
      line.length < 40 &&
      /^(\*\*)?[A-Za-z&.'’\- ]+(\*\*)?:?$/.test(line) &&
      !/^(related|share|skip)/i.test(line)
    )
      school = clean(line).replace(/:$/, "");
  }
  return out;
}

export async function readTracker(rawUrl: string): Promise<TrackerRead> {
  const url = safeHttpsUrl(rawUrl);
  if (!url)
    return { ok: false, url: rawUrl, via: "", entries: [], error: "The tracker link is not a public HTTPS address." };
  const attempts: { via: string; target: string; md: boolean }[] = [
    { via: "direct", target: url, md: false },
    { via: "reader", target: "https://r.jina.ai/" + url, md: true },
  ];
  let last = "";
  for (const a of attempts) {
    try {
      const r = await fetch(a.target, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; rookie-draft-tracker/1.0)",
          accept: "text/html,text/markdown,text/plain,*/*",
        },
      });
      if (!r.ok) {
        last = a.via + " HTTP " + r.status;
        continue;
      }
      const body = (await r.text()).slice(0, 2_000_000),
        md = a.md ? body : htmlToMarkdown(body),
        entries = parseTracker(md);
      if (entries.length) return { ok: true, url, via: a.via, entries };
      last = a.via + ": page loaded but no player list was found";
    } catch (e: any) {
      last = a.via + ": " + (e?.message || "fetch failed");
    }
  }
  return { ok: false, url, via: "", entries: [], error: last || "Could not read the tracker." };
}

// Common nicknames/abbreviations so "Mizzou" matches "MISSOURI", "Penn St." matches "Penn State", etc.
const ALIASES: [RegExp, string][] = [
  [/\bmizzou\b/g, "missouri"],
  [/\bole miss\b/g, "mississippi"],
  [/\bpitt\b/g, "pittsburgh"],
  [/\buconn\b/g, "connecticut"],
  [/\bumass\b/g, "massachusetts"],
  [/\bcal\b/g, "california"],
  [/\bbama\b/g, "alabama"],
  [/\bva tech\b/g, "virginia tech"],
  [/\bgeorgia tech\b/g, "georgia tech"],
  [/\bfsu\b/g, "florida state"],
  [/\bosu\b/g, "ohio state"],
  [/\bmsu\b/g, "michigan state"],
  [/\bsmu\b/g, "southern methodist"],
  [/\bbyu\b/g, "brigham young"],
  [/\btcu\b/g, "texas christian"],
  [/\bucf\b/g, "central florida"],
  [/\bunlv\b/g, "nevada las vegas"],
  [/\bwestern mich\b/g, "western michigan"],
  [/\bst\b/g, "state"],
];
const schoolNorm = (s: string) => {
  let t = normalizeSourceText(s);
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return t
    .replace(/\b(university|of|the)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};
export function schoolsAgree(a: string, b: string) {
  const x = schoolNorm(a),
    y = schoolNorm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}
export { normalizePlayerName };
