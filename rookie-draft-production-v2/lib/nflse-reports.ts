import { ensureTursoSchema } from "@/lib/turso";
import { findReportsPath, parseReports, type NflseReport } from "@/lib/nflse";

// Trevor Sikkema's and Connor Rogers' written reports. NFLSE gives the file a new address each time it changes, and the
// address is only named in the site's own scripts, so it is looked up there. Reports are kept in memory, not saved.
const BASE = "https://nflseshow.com",
  KEY = "nflse_reports_path",
  LAST_KNOWN = "/scouting/6fd6977ad3cfb808.json",
  MAX_AGE = 12 * 60 * 60 * 1000;
const CAN_WRITE = process.env.VERCEL_ENV !== "preview";
let memory: { at: number; reports: Record<string, NflseReport> } | null = null;

async function text(path: string) {
  const r = await fetch(BASE + path, {
    cache: "no-store",
    headers: { "user-agent": "RookieDraft/1.0" },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error("NFLSE returned HTTP " + r.status);
  return r.text();
}
async function savedPath() {
  try {
    const c = await ensureTursoSchema(),
      r = await c.execute({ sql: "select value from settings where key=?", args: [KEY] });
    return String(r.rows[0]?.value || "") || null;
  } catch {
    return null;
  }
}
async function currentPath() {
  try {
    const html = await text("/big-board"),
      scripts = [...new Set([...html.matchAll(/\/_next\/static\/chunks\/[\w.~-]+\.js/g)].map(m => m[0]))]
        .sort((a, b) => Number(b.includes("prospect")) - Number(a.includes("prospect")))
        .slice(0, 60);
    for (let i = 0; i < scripts.length; i += 10) {
      const found = (
        await Promise.all(
          scripts.slice(i, i + 10).map(s =>
            text(s)
              .then(findReportsPath)
              .catch(() => null),
          ),
        )
      ).find(Boolean);
      if (!found) continue;
      if (CAN_WRITE) {
        const c = await ensureTursoSchema();
        await c
          .execute({
            sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
            args: [KEY, found, new Date().toISOString()],
          })
          .catch(() => {});
      }
      return found;
    }
  } catch {}
  return null;
}

export async function loadNflseReports(): Promise<Record<string, NflseReport>> {
  if (memory && Date.now() - memory.at < MAX_AGE) return memory.reports;
  let failure: unknown;
  for (const next of [currentPath, savedPath, async () => LAST_KNOWN]) {
    const path = await next();
    if (!path) continue;
    try {
      const reports = parseReports(JSON.parse(await text(path)));
      memory = { at: Date.now(), reports };
      return reports;
    } catch (e) {
      failure = e;
    }
  }
  if (memory) return memory.reports;
  throw failure instanceof Error ? failure : new Error("NFLSE's scouting reports are unavailable");
}
