// Turns an analyst's article, video or PDF into ranking rows, using the Google AI key the site already has.
// Nothing here saves anything: Brian checks the rows in Data Center first.
import { playerNameKey } from "./player-name";
import type { AnalystRow } from "./beast-parse";

export type ReadRow = AnalystRow & { clipSeconds: number | null };
const POSITIONS = ["QB", "RB", "WR", "TE"];

export function youtubeId(link: string): string | null {
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, ""),
    ok = (v: string | null | undefined) => (v && /^[\w-]{11}$/.test(v) ? v : null);
  if (host === "youtu.be") return ok(u.pathname.slice(1).split("/")[0]);
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
  return ok(u.searchParams.get("v")) || ok(u.pathname.match(/^\/(?:live|shorts|embed)\/([^/]+)/)?.[1]);
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  eacute: "é",
};
export function htmlToText(html: string): { title: string; text: string } {
  const decode = (s: string) =>
    s
      .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => {
        const c = parseInt(n, x ? 16 : 10);
        return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : "";
      })
      .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
  const title = decode(
    (
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1] ||
      html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim(),
  );
  const text = decode(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<\/(td|th)>/gi, " | ")
      .replace(/<(br|hr)\b[^>]*>|<\/(p|div|li|tr|h[1-6]|section|article|table|dt|dd)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
  return { title, text };
}

export function readerPrompt(o: { kind: "text" | "video"; analyst: string; draftClass: number; known: string[] }) {
  return `You are copying one analyst's NFL draft rankings into a table. Analyst: ${o.analyst || "the author"}. Draft class: ${o.draftClass}.
Return every quarterback, running back, wide receiver and tight end that the ${o.kind === "video" ? "video" : "document"} RANKS, in order. Skip every other position, but still count them when they take up overall rank numbers.

Rules:
- Copy only what is actually ${o.kind === "video" ? "said or shown on screen" : "written"}. Never use outside knowledge, never guess, and never fill in a rank that isn't given. Use null for anything not given.
- overallRank is the player's place on a list that mixes all positions. positionRank is his place among his own position. On a list of one position only, fill positionRank and leave overallRank null. If a mixed list also gives position ranks, fill both; don't work out positionRank yourself.
- If a list says where its numbers start or counts down, use the player's real rank, not the order he is mentioned in.
- If more than one person's rankings appear, use only ${o.analyst || "the main author"}'s.
- Players only mentioned in passing, honorable mentions without a rank, past NFL players and comparisons are not ranked players. Leave them out.
- grade: a round or draft grade the analyst gives him, like "1st round". Otherwise null.
- report: one to three short sentences in your own words on what the analyst says about him. Don't quote. null if nothing is said.
${o.kind === "video" ? "- time: when the analyst starts discussing him, written like 1:22:04 or 7:05, counted from the start of the full video. null if he only appears in a list on screen.\n- This may be one part of a longer video. Include every ranked player shown in a list on screen, even if he is discussed in another part.\n" : ""}- If there are no rankings, return an empty list.
${o.known.length ? `\nCorrect spellings, for names you hear or read that clearly match. This is only a spelling aid; a name being here doesn't mean he was ranked:\n${o.known.join("; ")}\n` : ""}`;
}
const nullable = (type: string) => ({ type, nullable: true });
export const READER_SCHEMA = {
  type: "OBJECT",
  properties: {
    players: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          position: { type: "STRING", enum: POSITIONS },
          school: nullable("STRING"),
          overallRank: nullable("INTEGER"),
          positionRank: nullable("INTEGER"),
          grade: nullable("STRING"),
          report: nullable("STRING"),
          time: nullable("STRING"),
        },
        required: ["name", "position"],
      },
    },
  },
  required: ["players"],
};

/** "1:22:04" or "82:04" to seconds. Anything else, including a bare number, is ignored. */
export function clockSeconds(v: unknown): number | null {
  const m = String(v ?? "")
    .trim()
    .match(/^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
/** Cleans the AI's answer. With `source`, any name that isn't really in the document is dropped and reported. With `part`, times outside that stretch of video are ignored. */
export function cleanRead(
  j: any,
  source?: string,
  part?: { start: number; end: number },
): { rows: ReadRow[]; dropped: string[] } {
  const text = source == null ? null : playerNameKey(source),
    seen = new Set<string>(),
    rows: ReadRow[] = [],
    dropped: string[] = [];
  const num = (v: unknown, max: number) => {
      const n = Number(v);
      return v != null && Number.isInteger(n) && n > 0 && n <= max ? n : null;
    },
    str = (v: unknown) => {
      const t = String(v ?? "").trim();
      return t && !/^(null|n\/a|none)$/i.test(t) ? t : null;
    };
  for (const p of Array.isArray(j?.players) ? j.players : []) {
    const name = str(p?.name),
      position = String(p?.position || "").toUpperCase(),
      key = playerNameKey(name);
    if (!name || !key || !POSITIONS.includes(position) || seen.has(key + position)) continue;
    if (text != null && !text.includes(key)) {
      dropped.push(name);
      continue;
    }
    seen.add(key + position);
    const at = clockSeconds(p?.time),
      inPart = at != null && (!part || (at >= part.start && at <= part.end));
    rows.push({
      name,
      position,
      college: str(p?.school) || "",
      positionRank: num(p?.positionRank, 999),
      overallRank: num(p?.overallRank, 2000),
      grade: str(p?.grade),
      report: str(p?.report),
      clipSeconds: inPart ? at : null,
    });
  }
  return { rows, dropped };
}

export class ReaderError extends Error {
  kind: "busy" | "unreadable" | "other";
  constructor(message: string, kind: "busy" | "unreadable" | "other" = "other") {
    super(message);
    this.kind = kind;
  }
}
type Part = Record<string, unknown>;
/** Asks Google's model. Tries the one the site already uses, then the newest, if the first is busy or out of free quota. */
export async function askReader(parts: Part[], video = false): Promise<{ json: any; model: string; tokens: number }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ReaderError("The Google AI key isn't set up, so only CSV files and The Beast can be read.");
  const models = [...new Set([process.env.GEMINI_MODEL || "gemini-2.5-flash", "gemini-flash-latest"])];
  let status = 0,
    detail = "";
  for (const model of models) {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(240000),
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 60000,
            responseMimeType: "application/json",
            responseSchema: READER_SCHEMA,
            ...(video ? { mediaResolution: "MEDIA_RESOLUTION_LOW" } : {}),
          },
        }),
      },
    );
    const raw = await r.text();
    if (r.ok) {
      const j = JSON.parse(raw),
        c = j?.candidates?.[0];
      if (c?.finishReason === "MAX_TOKENS")
        throw new ReaderError("That list is too long to read in one go. Split it into smaller files.");
      const text = (c?.content?.parts || [])
        .filter((p: any) => !p?.thought)
        .map((p: any) => String(p?.text || ""))
        .join("")
        .trim();
      try {
        return { json: JSON.parse(text), model, tokens: Number(j?.usageMetadata?.promptTokenCount || 0) };
      } catch {
        detail = "unreadable answer";
        continue;
      }
    }
    status = r.status;
    detail = raw.slice(0, 300);
    if (r.status === 400 || r.status === 401 || r.status === 403) break;
  }
  console.warn("[ANALYST READER]", status, detail);
  if (status === 429)
    throw new ReaderError(
      "Google's free limit has been reached for now. Wait a few minutes and try again; if it keeps happening, try tomorrow.",
      "busy",
    );
  if (video && (status === 400 || status === 403))
    throw new ReaderError("Google couldn't open that video. It has to be public .", "unreadable");
  throw new ReaderError(
    "The AI reader isn't available right now. Try again in a few minutes.",
    status >= 500 ? "busy" : "other",
  );
}
/** Videos are read in 20-minute parts: given a 94-minute show at once, the AI missed half of a Top 12. */
export const VIDEO_PART = 1200;
export const videoPart = (id: string, start: number): Part => ({
  file_data: { file_uri: "https://www.youtube.com/watch?v=" + id },
  video_metadata: { start_offset: start + "s", end_offset: start + VIDEO_PART + "s", fps: 0.5 },
});

/** Joins the parts of one video or file. The rank given most often wins, and anything that disagreed is reported. */
export function mergeReads(parts: ReadRow[][]): { rows: ReadRow[]; warnings: string[] } {
  const groups = new Map<string, ReadRow[]>(),
    warnings: string[] = [];
  for (const part of parts)
    for (const r of part) {
      const k = playerNameKey(r.name) + r.position;
      groups.set(k, [...(groups.get(k) || []), r]);
    }
  const vote = (list: (number | null)[]) => {
    const n = new Map<number, number>();
    for (const v of list) if (v != null) n.set(v, (n.get(v) || 0) + 1);
    const s = [...n].sort((a, b) => b[1] - a[1]);
    return { value: s[0]?.[0] ?? null, split: s.length > 1 };
  };
  let rows: ReadRow[] = [...groups.values()].map(g => {
    const o = vote(g.map(r => r.overallRank)),
      p = vote(g.map(r => r.positionRank)),
      best = [...g].sort((a, b) => (b.report?.length || 0) - (a.report?.length || 0))[0];
    if (o.split || p.split) warnings.push(`${g[0].name} was given more than one rank. Check him.`);
    return {
      ...g[0],
      college: g.find(r => r.college)?.college || "",
      overallRank: o.value,
      positionRank: p.value,
      grade: g.find(r => r.grade)?.grade ?? null,
      report: best.report,
      clipSeconds: best.clipSeconds ?? g.find(r => r.clipSeconds != null)?.clipSeconds ?? null,
    };
  });
  // If anyone is ranked, the unranked were only mentioned.
  if (rows.some(r => r.overallRank || r.positionRank)) rows = rows.filter(r => r.overallRank || r.positionRank);
  // A run of 1, 2, 3… at a single position is a position list, even if the AI called it overall.
  const all = rows.map(r => r.overallRank).filter((v): v is number => v != null),
    one = new Set(rows.map(r => r.position)).size === 1;
  if (
    one &&
    all.length >= 3 &&
    new Set(all).size === all.length &&
    Math.max(...all) - Math.min(...all) + 1 === all.length &&
    rows.every(r => r.positionRank == null || r.overallRank == null || r.positionRank === r.overallRank)
  )
    rows = rows.map(r => ({ ...r, positionRank: r.positionRank ?? r.overallRank, overallRank: null }));
  rows.sort(
    (a, b) =>
      (a.overallRank ?? 9999) - (b.overallRank ?? 9999) ||
      a.position.localeCompare(b.position) ||
      (a.positionRank ?? 9999) - (b.positionRank ?? 9999),
  );
  for (const pos of POSITIONS) {
    const ranks = rows.filter(r => r.position === pos && r.positionRank).map(r => r.positionRank!),
      max = Math.max(0, ...ranks),
      missing = Array.from({ length: max }, (_, i) => i + 1).filter(n => !ranks.includes(n)),
      twice = [...new Set(ranks.filter((n, i) => ranks.indexOf(n) !== i))];
    if (missing.length)
      warnings.push(
        `No ${pos} found at ${missing
          .slice(0, 8)
          .map(n => pos + n)
          .join(", ")}${missing.length > 8 ? " and more" : ""}.`,
      );
    if (twice.length) warnings.push(`More than one ${pos} at ${twice.map(n => pos + n).join(", ")}.`);
  }
  const seen = rows.map(r => r.overallRank).filter(Boolean),
    dup = [...new Set(seen.filter((n, i) => seen.indexOf(n) !== i))];
  if (dup.length) warnings.push(`More than one player at overall #${dup.join(", #")}.`);
  return { rows, warnings };
}
