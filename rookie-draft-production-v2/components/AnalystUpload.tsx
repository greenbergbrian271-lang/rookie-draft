"use client";
import Papa from "papaparse";
import { useEffect, useRef, useState } from "react";
import { beastHeadings, beastLayout, parseAnalystCsv, parseBeast, type PdfText } from "@/lib/beast-parse";
import { mergeReads, youtubeId, type ReadRow } from "@/lib/analyst-reader";
import { BRUGLER, X_HANDLES } from "@/lib/analyst-reports";
import styles from "./AnalystReports.module.css";

type Upload = {
  analyst: string;
  name: string;
  outlet: string | null;
  x: string | null;
  draftClass: number;
  positions: string;
  players: number;
  reports: number;
  uploadedAt: string;
};
type Check = {
  analyst: string;
  draftClass: number;
  positions: string[];
  total: number;
  reports: number;
  players: number;
  matched: number;
  missing: string[];
  saved: boolean;
};
type Kind = "pdf" | "csv" | "web" | "youtube";
type Source = { title: string; url: string | null };
const KINDS: [Kind, string][] = [
  ["pdf", "PDF"],
  ["csv", "CSV"],
  ["web", "Web page"],
  ["youtube", "YouTube video"],
];
const HELP: Record<Kind, string> = {
  pdf: "A draft guide, a rankings sheet, or any web page saved as a PDF. The Beast is recognized automatically.",
  csv: "Columns: Name, Position, School, Rank, Position Rank, Grade, Report. Only Name and Position are required.",
  web: "A public article or rankings page. If the page needs a login, save it as a PDF and upload that.",
  youtube: "A public rankings video. It's read 20 minutes at a time, so an hour-long show takes a few minutes.",
};
const UNLOCK =
  "Open it on a computer with its password, then save an unlocked copy. In Preview: File, Export, with Encrypt off. In Chrome: Print, Save as PDF.";
const TEMPLATE = "Name,Position,School,Rank,Position Rank,Grade,Report\n",
  POSITIONS = ["QB", "RB", "WR", "TE"],
  CHUNK = 60_000;
const wait = (s: number) => new Promise(r => setTimeout(r, s * 1000));
const plain = (rows: Omit<ReadRow, "clipSeconds">[]): ReadRow[] => rows.map(r => ({ ...r, clipSeconds: null }));

async function openPdf(file: File) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
}
/** Reads the PDF's text on this device. The Beast stops after the tight ends. */
async function readPdf(file: File, progress: (s: string) => void): Promise<PdfText[][]> {
  const task = await openPdf(file),
    doc = await task.promise.catch((e: unknown) => {
      if ((e as { name?: string })?.name === "PasswordException")
        throw new Error("This PDF is locked with a password, so nothing was read. " + UNLOCK);
      throw e;
    }),
    pages: PdfText[][] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      if (n % 10 === 1) progress(`Reading page ${n} of ${doc.numPages}…`);
      const page = await doc.getPage(n),
        content = await page.getTextContent();
      const items = content.items.flatMap((i: any) =>
        typeof i.str === "string"
          ? [
              {
                s: i.str as string,
                x: i.transform[4] as number,
                y: i.transform[5] as number,
                h: i.height as number,
                w: i.width as number,
              },
            ]
          : [],
      );
      page.cleanup();
      if (isBeast(pages) && beastHeadings(items).some(h => /^OFFENSIVE(TACKLES|LINEMEN)$/.test(h))) break;
      pages.push(items);
    }
  } finally {
    await task.destroy();
  }
  return pages;
}
const isBeast = (pages: PdfText[][]) => beastLayout(pages) != null;
function pageText(items: PdfText[]) {
  const lines: { y: number; items: PdfText[] }[] = [];
  for (const i of items) {
    if (!i.s.trim()) continue;
    const l = lines.find(l => Math.abs(l.y - i.y) < 3);
    if (l) l.items.push(i);
    else lines.push({ y: i.y, items: [i] });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map(l =>
      l.items
        .sort((a, b) => a.x - b.x)
        .map(i => i.s)
        .join(" ")
        .replace(/\s+/g, " "),
    )
    .join("\n");
}
/** Splits long text on line breaks, so no player is cut in half mid-line. */
function split(text: string) {
  const out: string[] = [];
  let rest = text;
  while (rest.length > CHUNK) {
    let at = rest.lastIndexOf("\n", CHUNK);
    if (at < CHUNK / 2) at = CHUNK;
    out.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  if (rest.trim()) out.push(rest);
  return out;
}

export default function AnalystUpload() {
  const [uploads, setUploads] = useState<Upload[]>([]),
    [who, setWho] = useState(BRUGLER.key),
    [name, setName] = useState(""),
    [outlet, setOutlet] = useState(""),
    [x, setX] = useState("");
  const [kind, setKind] = useState<Kind>("pdf"),
    [link, setLink] = useState(""),
    [draftClass, setDraftClass] = useState(2027);
  const [rows, setRows] = useState<ReadRow[] | null>(null),
    [byAi, setByAi] = useState(false),
    [warnings, setWarnings] = useState<string[]>([]),
    [source, setSource] = useState<Source | null>(null),
    [edited, setEdited] = useState(false);
  const [check, setCheck] = useState<Check | null>(null),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    run = useRef(0);
  const load = () =>
    fetch("/api/analyst-reports", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(j => setUploads(j?.uploads || []))
      .catch(() => {});
  useEffect(() => {
    void load();
    if (location.hash === "#analyst-reports") document.getElementById("analyst-reports")?.scrollIntoView();
  }, []);
  const saved = [...new Map(uploads.filter(u => u.analyst !== BRUGLER.key).map(u => [u.analyst, u])).values()],
    brugler = who === BRUGLER.key;
  const analyst = brugler ? BRUGLER.name : name.trim(),
    handle = brugler ? X_HANDLES[BRUGLER.key] : x;
  const reset = () => {
    run.current++;
    setRows(null);
    setCheck(null);
    setError("");
    setWarnings([]);
    setSource(null);
    setByAi(false);
    setEdited(false);
    setBusy("");
  };
  const pick = (key: string) => {
    reset();
    setWho(key);
    const u = saved.find(u => u.analyst === key);
    setName(u?.name || "");
    setOutlet(u?.outlet || "");
    setX(u?.x || "");
  };

  async function send(list: ReadRow[], year: number, save: boolean, from: Source | null) {
    const r = await fetch("/api/analyst-reports" + (save ? "?save=1" : ""), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ analyst, outlet, x: handle, source: from, draftClass: year, rows: list }),
      }),
      j = await r.json().catch(() => null);
    if (!r.ok)
      throw new Error(r.status === 401 ? "Sign in first, then try again." : j?.error || "The upload didn't go through");
    setCheck(j);
    setEdited(false);
    if (save) await load();
  }
  /** One call to the AI reader. Google's free tier fills up for a minute at a time, so a busy answer is worth waiting out. */
  async function read(body: object, id: number, label: string) {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch("/api/analyst-reports/read", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ analyst, draftClass, ...body }),
        }),
        j = await r.json().catch(() => null);
      if (run.current !== id) throw new Error("stopped");
      if (r.ok) return j;
      if (r.status === 401) throw new Error("Sign in first, then try again.");
      if (!(j?.retry || r.status === 504) || attempt >= 4)
        throw new Error(j?.error || "That couldn't be read. Try again in a minute.");
      setBusy(`${label} Google's AI is busy, trying again in ${20 + attempt * 15} seconds…`);
      await wait(20 + attempt * 15);
      if (run.current !== id) throw new Error("stopped");
      setBusy(label);
    }
  }
  async function readText(text: string, id: number) {
    const parts = split(text),
      reads: ReadRow[][] = [],
      dropped: string[] = [];
    for (const [i, part] of parts.entries()) {
      const label =
        parts.length > 1 ? `Finding the rankings, part ${i + 1} of ${parts.length}…` : "Finding the rankings…";
      setBusy(label);
      const j = await read({ kind: "text", text: part }, id, label);
      reads.push(j.rows);
      dropped.push(...(j.dropped || []));
    }
    const m = mergeReads(reads);
    if (dropped.length) m.warnings.push(`Left out because the name isn't in the document: ${dropped.join(", ")}.`);
    return m;
  }
  async function start(
    label: string,
    work: (id: number) => Promise<{ rows: ReadRow[]; ai: boolean; warnings?: string[]; source: Source; year?: number }>,
  ) {
    reset();
    const id = run.current;
    if (!analyst) {
      setError("Enter the analyst's name first");
      return;
    }
    setBusy(label);
    try {
      const out = await work(id);
      if (run.current !== id) return;
      if (!out.rows.length) throw new Error("No ranked QBs, RBs, WRs or TEs were found in that.");
      const year = out.year || draftClass;
      setDraftClass(year);
      setRows(out.rows);
      setByAi(out.ai);
      setWarnings(out.warnings || []);
      setSource(out.source);
      setBusy("Matching players…");
      await send(out.rows, year, false, out.source);
    } catch (e) {
      if (run.current !== id) return;
      setError(e instanceof Error ? e.message : "That couldn't be read");
    }
    if (run.current === id) setBusy("");
  }
  const chooseFile = (f: File) =>
    start("Opening the file…", async id => {
      const from = { title: f.name.replace(/\.(pdf|csv)$/i, ""), url: null };
      if (kind === "csv") {
        const list = parseAnalystCsv(
          Papa.parse<Record<string, unknown>>(await f.text(), { header: true, skipEmptyLines: true }).data,
        );
        if (!list.length)
          throw new Error("No QBs, RBs, WRs or TEs were found. The file needs Name and Position columns.");
        return { rows: plain(list), ai: false, source: from };
      }
      const pages = await readPdf(f, setBusy);
      if (isBeast(pages)) {
        if (!brugler) throw new Error("This is The Beast. Choose Dane Brugler as the analyst.");
        const parsed = parseBeast(pages);
        if (parsed.rows.filter(r => r.report).length < 20)
          throw new Error(
            "This is The Beast, but its layout has changed, so it couldn't be read reliably. Nothing was saved.",
          );
        if (parsed.problems.length)
          throw new Error(
            `${parsed.problems.length} ranked players couldn't be read (${parsed.problems.slice(0, 3).join(", ")}…), so nothing was saved.`,
          );
        return {
          rows: plain(parsed.rows),
          ai: false,
          source: { title: "The Beast", url: null },
          year: parsed.draftClass || undefined,
        };
      }
      // Brugler's write-ups are kept word for word, never as an AI summary. A Beast whose layout isn't recognized stops here.
      if (brugler)
        throw new Error(
          "This PDF wasn't recognized as The Beast, so its summaries couldn't be copied word for word. Nothing was saved. Send it over and its layout can be added.",
        );
      const text = pages.map(pageText).join("\n");
      if (text.trim().length > 200) return { ...(await readText(text, id)), ai: true, source: from };
      if (f.size > 3_000_000)
        throw new Error(
          "This PDF is made of pictures and is over 3 MB, which is too big to read. Try a web link or a CSV.",
        );
      setBusy("Reading the pages as pictures…");
      const bytes = new Uint8Array(await f.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return {
        ...mergeReads([(await read({ kind: "scan", data: btoa(binary) }, id, "Reading the pages as pictures…")).rows]),
        ai: true,
        source: from,
      };
    });
  const openLink = () =>
    start(kind === "web" ? "Opening the page…" : "Watching the video…", async id => {
      if (kind === "web") {
        if (youtubeId(link)) throw new Error("That's a YouTube link. Choose YouTube video above.");
        const page = await read({ kind: "page", url: link }, id, "Opening the page…");
        return {
          ...(await readText(page.text, id)),
          ai: true,
          source: { title: page.title || new URL(page.url).hostname, url: page.url },
        };
      }
      if (!youtubeId(link)) throw new Error("That isn't a link to a YouTube video");
      const reads: ReadRow[][] = [];
      let at: number | null = 0,
        title = "YouTube video",
        url = link;
      while (at != null) {
        const label = at
          ? `Watching the video, from ${Math.round(at / 60)} minutes…`
          : "Watching the first 20 minutes…";
        setBusy(label);
        const j: any = await read({ kind: "video", url: link, start: at }, id, label);
        if (!at) {
          title = j.title || title;
          url = j.url;
        }
        reads.push(j.rows);
        at = j.next;
      }
      return { ...mergeReads(reads), ai: true, source: { title, url } };
    });
  async function act(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy("");
    }
  }
  const change = (i: number, patch: Partial<ReadRow> | null) => {
    setEdited(true);
    setRows(
      list => list && (patch ? list.map((r, n) => (n === i ? { ...r, ...patch } : r)) : list.filter((_, n) => n !== i)),
    );
  };
  const changeClass = (y: number) => {
    setDraftClass(y);
    if (rows && y >= 2020 && y <= 2040) void act("Matching players…", () => send(rows, y, false, source));
  };
  const replaced = check && uploads.find(u => u.name === check.analyst && u.draftClass === check.draftClass),
    overlap = replaced ? check.positions.filter(p => String(replaced.positions).split(",").includes(p)) : [];
  const number = (v: string) => (v && Number(v) > 0 ? Math.floor(Number(v)) : null);

  return (
    <div className="card" id="analyst-reports">
      <h2>Analyst reports</h2>
      <p className="muted">
        Add anyone&apos;s rankings, and they show on each player&apos;s Analyst Reports tab. They never change your
        grades. Trevor and Connor update on their own from NFLSE.
      </p>
      <div className="stat-grid">
        <label>
          Analyst
          <select value={who} disabled={!!busy} onChange={e => pick(e.target.value)}>
            <option value={BRUGLER.key}>Dane Brugler, The Athletic</option>
            {saved.map(u => (
              <option key={u.analyst} value={u.analyst}>
                {u.name}
                {u.outlet ? ", " + u.outlet : ""}
              </option>
            ))}
            <option value="new">Someone new…</option>
          </select>
        </label>
        {!brugler && (
          <>
            <label>
              Analyst&apos;s name
              <input value={name} disabled={!!busy || who !== "new"} onChange={e => setName(e.target.value)} />
            </label>
            <label>
              Outlet (optional)
              <input value={outlet} disabled={!!busy} onChange={e => setOutlet(e.target.value)} />
            </label>
            <label>
              X account (optional)
              <input
                value={x}
                disabled={!!busy}
                placeholder="@name"
                autoCapitalize="none"
                onChange={e => setX(e.target.value)}
              />
            </label>
          </>
        )}
        <label>
          Draft class
          <input
            type="number"
            min="2020"
            max="2040"
            value={draftClass}
            disabled={!!busy}
            onChange={e => changeClass(Number(e.target.value))}
          />
        </label>
      </div>
      <fieldset className={styles.steps} disabled={!!busy} aria-label="What are you adding?">
        {KINDS.map(([k, label]) => (
          <label key={k}>
            <input
              type="radio"
              name="analyst-kind"
              checked={kind === k}
              onChange={() => {
                reset();
                setKind(k);
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {kind === "pdf" || kind === "csv" ? (
        <label className={styles.drop}>
          <b>{kind === "pdf" ? "Choose a PDF" : "Choose a CSV"}</b>
          <span className="muted">{HELP[kind]}</span>
          {kind === "pdf" && (
            <span>
              <b>If it has a password, remove it first.</b> {UNLOCK}
            </span>
          )}
          <input
            type="file"
            disabled={!!busy}
            accept={kind === "pdf" ? "application/pdf,.pdf" : ".csv,text/csv"}
            onChange={e => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void chooseFile(f);
            }}
          />
        </label>
      ) : (
        <form
          className={styles.link}
          onSubmit={e => {
            e.preventDefault();
            void openLink();
          }}
        >
          <label>
            {kind === "web" ? "Link to the page" : "Link to the video"}
            <input
              type="url"
              required
              value={link}
              disabled={!!busy}
              placeholder={kind === "web" ? "https://" : "https://www.youtube.com/watch?v="}
              onChange={e => setLink(e.target.value)}
            />
          </label>
          <button disabled={!!busy}>Read it</button>
          <small className="muted" style={{ flexBasis: "100%" }}>
            {HELP[kind]}
          </small>
        </form>
      )}
      {kind === "csv" && (
        <p>
          <a
            href={"data:text/csv;charset=utf-8," + encodeURIComponent(TEMPLATE)}
            download="analyst-rankings-template.csv"
          >
            Download a blank template
          </a>
        </p>
      )}
      {busy && (
        <p role="status">
          {busy}{" "}
          {/^(Watching|Finding|Reading)/.test(busy) && (
            <button type="button" className="ghost" onClick={reset}>
              Stop
            </button>
          )}
        </p>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--red)" }}>
          {error}
        </p>
      )}
      {check && rows && (
        <div className="notice">
          <b>
            {check.saved ? "Saved" : "Ready to save"}: {check.analyst}, {check.draftClass} class
          </b>
          <p>
            {check.total} players read, {check.reports} with a written report. {check.matched} of your {check.players}{" "}
            {check.positions.join(", ")} prospects are on it.
          </p>
          {check.missing.length > 0 && (
            <details>
              <summary>{check.missing.length} of your players aren&apos;t on it</summary>
              <p>{check.missing.join(" · ")}</p>
            </details>
          )}
          {!check.saved && byAi && (
            <>
              <p>
                <b>Check this list before saving.</b> AI read it from{" "}
                {source?.url ? (
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title}
                  </a>
                ) : (
                  source?.title
                )}
                , and it can get a rank or a name wrong{kind === "youtube" ? ", especially from a video" : ""}. You can
                fix anything here.
              </p>
              {warnings.length > 0 && (
                <ul>
                  {warnings.map(w => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <div className={styles.review}>
                <table>
                  <thead>
                    <tr>
                      <th>Overall</th>
                      <th>Position</th>
                      <th>Player</th>
                      <th aria-label="Remove" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.name + i}>
                        <td>
                          <input
                            type="number"
                            min="1"
                            aria-label={`Overall rank, ${r.name}`}
                            value={r.overallRank ?? ""}
                            onChange={e => change(i, { overallRank: number(e.target.value) })}
                          />
                        </td>
                        <td>
                          <select
                            aria-label={`Position, ${r.name}`}
                            value={r.position}
                            onChange={e => change(i, { position: e.target.value })}
                          >
                            {POSITIONS.map(p => (
                              <option key={p}>{p}</option>
                            ))}
                          </select>{" "}
                          <input
                            type="number"
                            min="1"
                            aria-label={`Position rank, ${r.name}`}
                            value={r.positionRank ?? ""}
                            onChange={e => change(i, { positionRank: number(e.target.value) })}
                          />
                        </td>
                        <td>
                          <input
                            defaultValue={r.name}
                            aria-label={`Name, player ${i + 1}`}
                            onBlur={e => {
                              const v = e.target.value.trim();
                              if (v && v !== r.name) change(i, { name: v });
                            }}
                          />
                          <p className="muted">{[r.college, r.grade].filter(Boolean).join(" · ")}</p>
                          {r.report && <p>{r.report}</p>}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="ghost"
                            aria-label={`Remove ${r.name}`}
                            onClick={() => change(i, null)}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {overlap.length > 0 && !check.saved && (
            <p>
              This replaces his saved {check.draftClass} {overlap.join(", ")} list.
            </p>
          )}
          {!check.saved && (
            <button
              disabled={!!busy || !rows.length}
              onClick={() => void act("Saving…", () => send(rows, draftClass, true, source))}
            >
              {edited ? "Save my corrections to player cards" : "Save to player cards"}
            </button>
          )}
        </div>
      )}
      {uploads.length > 0 && (
        <div className={styles.uploads}>
          {uploads.map(u => (
            <div key={u.analyst + u.draftClass} className="list-row">
              <b>{u.name}</b>
              <span>
                {u.draftClass} class · {String(u.positions).split(",").join(", ")}
              </span>
              <span className="muted">
                {u.players} players · {u.reports} reports · {new Date(u.uploadedAt).toLocaleDateString()}
              </span>
              <button
                className="ghost"
                disabled={!!busy}
                onClick={() => {
                  if (confirm(`Remove ${u.name}'s ${u.draftClass} reports?`))
                    void act("Removing…", async () => {
                      const r = await fetch(
                        `/api/analyst-reports?analyst=${encodeURIComponent(u.analyst)}&draftClass=${u.draftClass}`,
                        { method: "DELETE" },
                      );
                      if (!r.ok) throw new Error("Couldn't remove it");
                      setCheck(null);
                      await load();
                    });
                }}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
