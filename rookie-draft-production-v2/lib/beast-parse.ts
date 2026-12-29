// Reads Dane Brugler's draft guide, The Beast, from the text in its PDF: rank, round grade and summary for QB, RB, WR and TE.
// The file is read in the browser (it is too big to send to the server) and only these rows are uploaded.
export type PdfText = { s: string; x: number; y: number; h: number; w?: number };
export type AnalystRow = {
  name: string;
  position: string;
  college: string;
  positionRank: number | null;
  overallRank: number | null;
  grade: string | null;
  report: string | null;
};
const SECTIONS: Record<string, string> = {
  QUARTERBACKS: "QB",
  "RUNNING BACKS": "RB",
  "WIDE RECEIVERS": "WR",
  "TIGHT ENDS": "TE",
};

type Line = { y: number; h: number; cells: string[] };
function toLines(items: PdfText[]): Line[] {
  const lines: { y: number; items: PdfText[] }[] = [];
  for (const i of items) {
    if (!i.s.trim()) continue;
    const l = lines.find(l => Math.abs(l.y - i.y) < 3);
    if (l) l.items.push(i);
    else lines.push({ y: i.y, items: [i] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map(l => ({
      y: l.y,
      h: Math.max(...l.items.map(i => i.h)),
      cells: l.items.sort((a, b) => a.x - b.x).map(i => i.s.trim()),
    }));
}
const gradeText = (g: string) => (/^FA$/i.test(g) ? "Free agent" : g);

/** Which edition's layout this is: 2026 on (a SUMMARY heading and GRADE / OVR. RANK box), 2025 ("QB1 Name" write-ups, "THE BEAST |" page headers), the older one ("1. NAME | School" write-ups, through 2024), or not The Beast. */
export function beastLayout(pages: PdfText[][]): "current" | "headed" | "legacy" | null {
  const has = (re: RegExp) => pages.some(p => p.some(i => re.test(i.s.trim())));
  // 2026 on: "QB1 · Name · School" write-ups with a GRADE / OVR. RANK box and a SUMMARY heading on its own line.
  if (
    has(/^OVR\. RANK$/) &&
    has(/^SUMMARY$/) &&
    pages.some(p => p.some(i => i.h >= 15 && /^(QB|RB|WR|TE)\d+$/.test(i.s.trim())))
  )
    return "headed";
  if (has(/^THE BEAST \|/)) return "current";
  return has(/^SUMMARY:/) && has(/^BACKGROUND:/) && has(/^[A-Z][A-Z.'’\- ]+ \| \S/) ? "legacy" : null;
}
export type BeastResult = { rows: AnalystRow[]; draftClass: number | null; problems: string[] };
export function parseBeast(pages: PdfText[][]): BeastResult {
  const layout = beastLayout(pages);
  if (layout === "legacy") return parseLegacyBeast(pages);
  if (layout === "headed") return parseHeadedBeast(pages);
  const rows: AnalystRow[] = [],
    listed: { position: string; rank: number; name: string }[] = [];
  let position = "",
    player: AnalystRow | null = null,
    summary: string[] | null = null,
    rest = false,
    lastY = 0,
    lastSeason = 0;
  const finish = () => {
    if (player) {
      player.report = summary?.join("").trim() || null;
      rows.push(player);
    }
    player = null;
    summary = null;
  };
  for (const page of pages) {
    let first = true;
    for (const line of toLines(page)) {
      const text = line.cells.join(" ").replace(/\s+/g, " ").trim();
      if (/^THE BEAST \|/.test(text)) continue;
      if (line.h >= 19 && /^[A-Z0-9 ]{4,}$/.test(text)) {
        finish();
        rest = false;
        position = SECTIONS[text] || "";
        continue;
      }
      if (!position) continue;
      const head = line.h >= 15 && text.match(/^(QB|RB|WR|TE)\s?(\d+)\s+(.+)$/);
      if (head) {
        finish();
        rest = false;
        const school = line.cells.length > 2 ? line.cells.at(-1)! : "",
          name = school ? head[3].slice(0, -school.length).trim() : head[3];
        player = {
          name,
          position: head[1],
          college: school.replace(/,\s*[^,]*$/, "").trim(),
          positionRank: Number(head[2]),
          overallRank: null,
          grade: null,
          report: null,
        };
        continue;
      }
      if (/^BEST OF THE REST/.test(text)) {
        finish();
        rest = true;
        continue;
      }
      if (rest) {
        const m = line.cells[0].match(/^(\d+)(?:\s+(.+))?$/);
        if (m) {
          const name = m[2] || line.cells[1] || "",
            college = (m[2] ? line.cells[1] : line.cells[2]) || "";
          if (/[a-z]/i.test(name))
            rows.push({
              name,
              position,
              college,
              positionRank: Number(m[1]),
              overallRank: null,
              grade: null,
              report: null,
            });
        }
        continue;
      }
      const row = !player && text.match(/^(\d+)\.\s/);
      if (row) {
        listed.push({ position, rank: Number(row[1]), name: line.cells[1] || "" });
        continue;
      }
      if (!player) continue;
      const season = text.match(/^(20\d\d): ?\(/);
      if (season) lastSeason = Math.max(lastSeason, Number(season[1]));
      const grade = text.match(/^GRADE:\s*(.+)$/);
      if (grade && summary) {
        const top = grade[1].match(/\((?:No\.\s*|#)(\d+) overall\)/i);
        player.grade = gradeText(grade[1].replace(/\s*\(.*\)\s*$/, "").trim());
        player.overallRank = top ? Number(top[1]) : null;
        finish();
        continue;
      }
      const start = text.match(/^SUMMARY:\s*(.*)$/);
      if (start) {
        summary = [start[1]];
      } else if (summary) summary.push(!first && lastY - line.y > 15 ? "\n\n" + text : " " + text);
      lastY = line.y;
      first = false;
    }
  }
  finish();
  const problems = listed
    .filter(l => !rows.some(r => r.position === l.position && r.positionRank === l.rank))
    .map(l => `${l.position}${l.rank} ${l.name}`);
  return { rows, draftClass: lastSeason ? lastSeason + 1 : null, problems };
}

// ---- The older layout (2024 and before) ----
// Its text has stray spaces inside words ("con cepts", "thr ee", "20 -plus"). A word that appears whole elsewhere in the guide is closed up
// when it is at least ten times as common as one of its halves, so "for mer" becomes "former" but "stand out" and "a way" stay as written.
const LEGACY_SECTIONS: Record<string, string> = {
  QUARTERBACKS: "QB",
  RUNNINGBACKS: "RB",
  WIDERECEIVERS: "WR",
  TIGHTENDS: "TE",
};
function vocabulary(pages: PdfText[][]) {
  const count = new Map<string, number>();
  for (const p of pages)
    for (const i of p)
      for (const w of i.s.toLowerCase().split(/[^a-z’']+/)) if (w) count.set(w, (count.get(w) || 0) + 1);
  return count;
}
export function mend(text: string, count: Map<string, number>) {
  const n = (w: string) => count.get(w.toLowerCase()) || 0;
  return text
    .replace(/(\d) -(?=[a-z\d])/g, "$1-")
    .replace(/(\w)- (?=[a-z])/g, "$1-")
    .replace(/([A-Za-z’']+) (?=([A-Za-z]+))/g, (m, a: string, b: string) =>
      /^[a-z]/.test(b) && n(a + b) >= 3 && Math.min(n(a), n(b)) < Math.max(2, n(a + b) / 10) ? a : m,
    );
}
function legacyLines(items: PdfText[]): Line[] {
  const lines: { y: number; items: PdfText[] }[] = [];
  for (const i of items) {
    const l = lines.find(l => Math.abs(l.y - i.y) < 3);
    if (l) l.items.push(i);
    else lines.push({ y: i.y, items: [i] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .flatMap(l => {
      const cells: string[] = [];
      let cell = "",
        end = -Infinity,
        space = false;
      for (const i of l.items.sort((a, b) => a.x - b.x)) {
        if (!i.s.trim()) {
          if (cell) space = true;
          continue;
        }
        const gap = i.x - end;
        if (cell && (i.w == null || gap > 4)) {
          cells.push(cell);
          cell = "";
          space = false;
        }
        // 2023 draws spaced-out headings as overlapping letter pairs ("Q", "QU", "UA" … "KS", "S"); each pair adds one new letter.
        if (cell && i.w != null && gap < -2 && cell.at(-1) === i.s[0]) {
          cell += i.s.slice(1);
          end = Math.max(end, i.x + i.w);
          continue;
        }
        cell += (cell && (space || gap > 1.5) ? " " : "") + i.s;
        space = false;
        end = i.x + (i.w ?? 0);
      }
      if (cell) cells.push(cell);
      const clean = cells.map(c => c.replace(/\s+/g, " ").trim()).filter(Boolean);
      return clean.length ? [{ y: l.y, h: Math.max(...l.items.map(i => i.h)), cells: clean }] : [];
    });
}
/** The large all-caps headings on a page ("OFFENSIVE TACKLES"), in any edition's layout. Used to stop reading once the skill positions are done. */
export function beastHeadings(items: PdfText[]) {
  return legacyLines(items)
    .filter(l => l.h >= 12 && l.cells.length === 1 && /^[A-Z /]{4,}$/.test(l.cells[0]))
    .map(l => l.cells[0].replace(/ /g, ""));
}
/** "J.J. MCCARTHY" to "J.J. McCarthy". Names already in mixed case are left alone. */
export function nameCase(name: string) {
  if (/[a-z]/.test(name)) return name;
  return name
    .split(" ")
    .map(w =>
      /^(II|III|IV|V|[A-Z]J|J[BCDFGHKLMNPRSTVWXZ])$/.test(w)
        ? w
        : w
            .toLowerCase()
            .replace(/(^|[-'’.])([a-z])/g, (_, p, c) => p + c.toUpperCase())
            .replace(/^Mc([a-z])/, (_, c) => "Mc" + c.toUpperCase()),
    )
    .join(" ");
}
function parseLegacyBeast(pages: PdfText[][]): BeastResult {
  const words = vocabulary(pages),
    rows: AnalystRow[] = [],
    listed: { position: string; rank: number; name: string }[] = [];
  let position = "",
    player: AnalystRow | null = null,
    summary: string[] | null = null,
    lastY = 0,
    lastSeason = 0;
  const finish = () => {
    if (player) {
      player.report = summary ? mend(summary.join("").trim(), words) || null : null;
      rows.push(player);
    }
    player = null;
    summary = null;
  };
  for (const page of pages) {
    let first = true;
    for (const line of legacyLines(page)) {
      const text = line.cells.join(" ");
      // Page furniture: "BACK TO TABLE OF CONTENTS 4" (2024), "[17] CONTENTS" (2023), "[Type here]".
      if (/^BACK TO TABLE OF CONTENTS|^\[Type here\]|^(\[\d+\] ?)?CONTENTS$|^\[\d+\]$/.test(text)) continue;
      if (line.h >= 12 && line.cells.length === 1 && /^[A-Z /]{4,}$/.test(text)) {
        finish();
        position = LEGACY_SECTIONS[text.replace(/ /g, "").replace(/\/.*$/, "")] || "";
        continue;
      }
      if (!position) continue;
      const head =
        /^\d+\.$/.test(line.cells[0]) &&
        line.cells[1]?.includes("|") &&
        text.match(/^(\d+)\.\s+([^|]+?)\s*\|\s*(.+?)\s+\d{4}\s*\|/);
      if (head) {
        finish();
        player = {
          name: nameCase(head[2].trim()),
          position,
          college: head[3].trim(),
          positionRank: Number(head[1]),
          overallRank: null,
          grade: null,
          report: null,
        };
        continue;
      }
      if (!player && /^\d+\.$/.test(line.cells[0]) && line.cells.length >= 4) {
        listed.push({ position, rank: parseInt(line.cells[0]), name: line.cells[1] });
        continue;
      }
      if (!player) continue;
      const season = text.match(/^(20\d\d): ?\(/);
      if (season) lastSeason = Math.max(lastSeason, Number(season[1]));
      const grade = text.match(/^GRADE\s*:\s*(.+)$/);
      if (grade && summary) {
        const top = grade[1].match(/\((?:No\.\s*|#)(\d+) overall\)/i);
        player.grade = gradeText(grade[1].replace(/\s*\(.*\)\s*$/, "").trim());
        player.overallRank = top ? Number(top[1]) : null;
        finish();
        continue;
      }
      const start = text.match(/^SUMMARY:\s*(.*)$/);
      if (start) summary = [start[1]];
      else if (summary) summary.push(!first && lastY - line.y > 15 ? "\n\n" + text : " " + text);
      lastY = line.y;
      first = false;
    }
  }
  finish();
  const problems = listed
    .filter(l => !rows.some(r => r.position === l.position && r.positionRank === l.rank && r.report))
    .map(l => `${l.position}${l.rank} ${l.name}`);
  return { rows, draftClass: lastSeason ? lastSeason + 1 : null, problems };
}

// ---- The 2026 layout ----
// Each write-up opens with "QB1 · Name · School" in large type and a GRADE / OVR. RANK box; the summary follows a SUMMARY heading
// and runs until the next heading, write-up or position.
const HEADED_SECTIONS: Record<string, string> = {
  QUARTERBACKS: "QB",
  "RUNNING BACKS": "RB",
  "WIDE RECEIVERS": "WR",
  "TIGHT ENDS": "TE",
};
function parseHeadedBeast(pages: PdfText[][]): BeastResult {
  const rows: AnalystRow[] = [],
    listed: { position: string; rank: number; name: string }[] = [];
  let position = "",
    player: AnalystRow | null = null,
    summary: string[] | null = null,
    reading = false,
    box: string[][] | null = null,
    lastY = 0,
    year = 0;
  const finish = () => {
    if (player) {
      player.report =
        summary
          ?.join("")
          .replace(/(\w)- (?=[a-z])/g, "$1-")
          .trim() || null;
      rows.push(player);
    }
    player = null;
    summary = null;
  };
  for (const page of pages) {
    let first = true;
    for (const line of legacyLines(page)) {
      const text = line.cells.join(" ");
      const guide = text.match(/^THE BEAST (\d{4}) NFL Draft Guide$/);
      if (guide) {
        year = Number(guide[1]);
        continue;
      }
      if (/^Back to table of contents/i.test(text)) continue;
      if (line.h >= 19 && /^[A-Z ]{4,}$/.test(text)) {
        finish();
        reading = false;
        position = HEADED_SECTIONS[text] || "";
        continue;
      }
      if (!position) continue;
      const head = line.h >= 15 && /^(QB|RB|WR|TE)\d+$/.test(line.cells[0]) && line.cells[0].match(/^([A-Z]+)(\d+)$/);
      if (head) {
        finish();
        box = null;
        reading = false;
        const rest = line.cells.slice(1),
          college = rest.length > 1 ? rest.at(-1)! : "",
          name = (rest.length > 1 ? rest.slice(0, -1) : rest).join(" ");
        player = {
          name: nameCase(name),
          position: head[1],
          college,
          positionRank: Number(head[2]),
          overallRank: null,
          grade: null,
          report: null,
        };
        continue;
      }
      if (!player && /^\d+$/.test(line.cells[0]) && line.cells.length >= 4) {
        listed.push({ position, rank: Number(line.cells[0]), name: line.cells[1] });
        continue;
      }
      if (!player) continue;
      if (line.cells[0] === "GRADE" && line.cells[1] === "OVR. RANK") {
        box = [];
        continue;
      }
      if (box && !(line.h >= 9.3 && line.cells.length === 1 && /^[A-Z ]+$/.test(text))) {
        box.push(line.cells);
        continue;
      }
      if (box) {
        // The box's values row has a cell for each column; a long grade ("7th round-" / "Free Agent") wraps onto lines above and below it.
        const values = box.reduce((a, b) => (b.length > a.length ? b : a), [] as string[]),
          wrapped = values.length < 8;
        const grade: string = box.map(b => (b !== values ? b.join(" ") : wrapped ? "" : values[0])).join("");
        const rank = values[wrapped ? 0 : 1];
        player.grade =
          gradeText(
            grade
              .replace(/[\u200b\u00ad]/g, "")
              .replace(/\bround\b/i, "Round")
              .trim(),
          ) || null;
        player.overallRank = /^\d+$/.test(rank || "") ? Number(rank) : null;
        box = null;
      }
      if (line.h >= 9.3 && line.cells.length === 1 && /^[A-Z ]+$/.test(text)) {
        reading = text === "SUMMARY";
        if (reading) summary = [];
        first = true;
        continue;
      }
      if (reading && summary)
        summary.push(!first && lastY - line.y > 15 ? "\n\n" + text : (summary.length ? " " : "") + text);
      lastY = line.y;
      first = false;
    }
  }
  finish();
  const problems = listed
    .filter(l => !rows.some(r => r.position === l.position && r.positionRank === l.rank && r.report))
    .map(l => `${l.position}${l.rank} ${l.name}`);
  return { rows, draftClass: year || null, problems };
}

/** Rankings from any other analyst, as a spreadsheet saved to CSV. Column names are matched loosely. */
export function parseAnalystCsv(records: Record<string, unknown>[]): AnalystRow[] {
  const key = (k: string) => k.toLowerCase().replace(/[^a-z]/g, "");
  const num = (v: string) => {
    const n = Number(v.replace(/[^\d.]/g, ""));
    return v && n > 0 ? Math.round(n) : null;
  };
  return records
    .map(r => {
      const v = new Map(Object.entries(r).map(([k, x]) => [key(k), String(x ?? "").trim()])),
        get = (...names: string[]) => names.map(n => v.get(n)).find(Boolean) || "";
      return {
        name: get("name", "player", "playername"),
        position: get("position", "pos").toUpperCase().replace(/\d+$/, ""),
        college: get("school", "college", "team"),
        positionRank: num(get("positionrank", "posrank") || (get("position", "pos").match(/\d+$/)?.[0] ?? "")),
        overallRank: num(get("rank", "overallrank", "overall")),
        grade: get("grade", "round", "projection") || null,
        report: get("report", "summary", "notes", "writeup") || null,
      };
    })
    .filter(r => r.name && ["QB", "RB", "WR", "TE"].includes(r.position));
}
