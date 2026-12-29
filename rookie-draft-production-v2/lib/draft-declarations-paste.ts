// Posts Brian pastes in by hand, for X accounts the site can't read. Same wording rules as the automatic checks, and
// nothing is saved here: every player found goes to the review table for his call.
import { classifyDecision, isPortalEntry, namesSchool, plainPost } from "./draft-declarations-wording";
import { normalizePlayerName } from "./player-name";

export const MAX_PASTE = 60_000;
export type PastePlayer = { id: number; name: string; position: string; college: string };
export type PastedPost = { text: string; handle: string; url: string };
export type PasteFinding = {
  playerId: number;
  name: string;
  position: string;
  college: string;
  decision: "DECLARED" | "RETURNING" | "UNDECIDED";
  confidence: "High" | "Medium" | "Low" | "None";
  summary: string;
  evidence: {
    outlet: string;
    url: string;
    headline: string;
    date: string;
    claim: string;
    kind: string;
    grounded: boolean;
  }[];
};

const STATUS_LINK = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d+)\S*/i;
const DATE_LINE =
  /^(?:·.*|\d{1,2}[smhd]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}(?:, \d{4})?)$/i;

/** Splits pasted text into posts: at each "Name / @handle / · date" heading, after a post's link, at a rule, or at two blank lines. */
export function splitPosts(raw: string): PastedPost[] {
  const lines = String(raw || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map(l => l.trim());
  const starts = new Set<number>([0]);
  lines.forEach((line, i) => {
    const next = lines.slice(i + 1).find(Boolean) || "";
    if (/^.{0,50}@[A-Za-z0-9_]{1,15}\s*·/.test(line) && !/^@/.test(line)) starts.add(i);
    else if (/^@[A-Za-z0-9_]{1,15}(\s*·.*)?$/.test(line) && (line.includes("·") || DATE_LINE.test(next))) {
      // The account's display name is the line above its handle.
      let above = i - 1;
      while (above >= 0 && !lines[above]) above--;
      starts.add(above >= 0 && lines[above].length <= 50 && !STATUS_LINK.test(lines[above]) ? above : i);
    }
    if (STATUS_LINK.test(line) && line.replace(STATUS_LINK, "").trim() === "") starts.add(i + 1);
    if (/^[-_=*]{3,}$/.test(line)) starts.add(i + 1);
    if (!line && !lines[i + 1] && i + 1 < lines.length) starts.add(i + 1);
  });
  const at = [...starts].sort((a, b) => a - b);
  return at
    .map((from, n) => {
      const body = lines
        .slice(from, at[n + 1] ?? lines.length)
        .join("\n")
        .trim();
      const link = STATUS_LINK.exec(body);
      const heading = /(?:^|\n)[^\n@]{0,50}@([A-Za-z0-9_]{1,15})\s*(?:·|\n|$)/.exec(
        body.split("\n").slice(0, 3).join("\n"),
      );
      return {
        text: body.replace(new RegExp(STATUS_LINK.source, "gi"), "").trim(),
        handle: link?.[1] || heading?.[1] || "",
        url: link ? `https://x.com/${link[1]}/status/${link[2]}` : "",
      };
    })
    .filter(p => /[a-z]/i.test(p.text));
}

// Line breaks and sentence ends, but not the period in "Jr." or an initial.
const SENTENCES = /\n+|(?<=[.!?])(?<!\b(?:jr|sr|st|vs|no|[a-z])\.)\s+/i;
// "C.J. Baxter" and "CJ Baxter" are the same name.
const flat = (s: string) => " " + normalizePlayerName(s).replace(/\b([a-z]) (?=[a-z]\b)/g, "$1") + " ";
const names = (text: string, player: PastePlayer) => {
  const key = flat(player.name);
  return key.trim().includes(" ") && flat(text + " .").includes(key);
};
const RANK = { High: 3, Medium: 2, Low: 1, None: 0 };

export function readPastedPosts(raw: string, players: PastePlayer[]): { posts: number; findings: PasteFinding[] } {
  const posts = splitPosts(raw),
    found = new Map<number, PasteFinding>();
  for (const post of posts) {
    const text = plainPost(post.text),
      named = players.filter(p => names(text, p));
    const pieces = text.split(SENTENCES).filter(Boolean);
    for (const p of named) {
      // His own sentence first. If that isn't a clear call, the rest of what the post says before it names another player.
      const own = pieces.filter(s => names(s, p)).join("\n");
      let scope = own,
        decision = own ? classifyDecision(own) : null,
        confidence: PasteFinding["confidence"] = "None";
      if (decision) confidence = namesSchool(p.college, text) ? "High" : "Medium";
      else {
        if (named.length === 1) scope = text;
        else {
          const from = pieces.findIndex(s => names(s, p));
          const after = pieces.slice(from + 1).findIndex(s => named.some(o => o.id !== p.id && names(s, o)));
          scope = pieces.slice(from, after < 0 ? undefined : from + 1 + after).join("\n");
        }
        decision = classifyDecision(scope);
        if (decision) confidence = named.length === 1 ? "Medium" : "Low";
      }
      const snippet = (own && confidence !== "None" ? scope : text).replace(/\s+/g, " ").trim().slice(0, 260);
      const finding: PasteFinding = {
        playerId: p.id,
        name: p.name,
        position: p.position,
        college: p.college,
        decision: decision || "UNDECIDED",
        confidence,
        summary: decision === "RETURNING" && isPortalEntry(scope) ? "Transfer portal, which counts as Returning." : "",
        evidence: [
          {
            outlet: post.handle ? `@${post.handle} on X` : "Pasted post",
            url: post.url,
            headline: snippet,
            date: "",
            claim: snippet,
            kind: "paste",
            grounded: true,
          },
        ],
      };
      const prev = found.get(p.id);
      if (!prev) found.set(p.id, finding);
      else if (prev.decision !== "UNDECIDED" && decision && prev.decision !== decision) {
        // Two pasted posts disagree: show both and let him choose.
        found.set(p.id, {
          ...prev,
          decision: "UNDECIDED",
          confidence: "None",
          summary: "",
          evidence: [...prev.evidence, ...finding.evidence],
        });
      } else {
        const best = RANK[finding.confidence] > RANK[prev.confidence] && prev.evidence.length === 1 ? finding : prev;
        found.set(p.id, { ...best, evidence: [...prev.evidence, ...finding.evidence] });
      }
    }
  }
  return { posts: posts.length, findings: [...found.values()] };
}
