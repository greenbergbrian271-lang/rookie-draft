// Run log for data sources: each scheduled job / manual refresh records when it last ran, whether it
// worked, and the last time it succeeded. Stored in the settings table (key "source_run:<source>").
import { ensureTursoSchema, rows } from "@/lib/turso";

export type SourceRun = {
  at: string;
  ok: boolean;
  detail?: string | null;
  error?: string | null;
  lastSuccessAt?: string | null;
};
const PREFIX = "source_run:";

export async function recordSourceRun(
  source: string,
  result: { ok: boolean; detail?: string | null; error?: string | null },
) {
  try {
    const q = await ensureTursoSchema(),
      key = PREFIX + source,
      now = new Date().toISOString();
    const prev = rows(await q.execute({ sql: "select value from settings where key=?", args: [key] }))[0];
    let previous: SourceRun | null = null;
    try {
      previous = prev ? JSON.parse(String(prev.value)) : null;
    } catch {}
    const run: SourceRun = {
      at: now,
      ok: result.ok,
      detail: result.detail ?? null,
      error: result.ok ? null : String(result.error || "Failed").slice(0, 300),
      lastSuccessAt: result.ok ? now : (previous?.lastSuccessAt ?? null),
    };
    await q.execute({
      sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
      args: [key, JSON.stringify(run), now],
    });
  } catch {
    /* logging must never break the job itself */
  }
}

export async function readSourceRuns(): Promise<Record<string, SourceRun>> {
  const q = await ensureTursoSchema(),
    out: Record<string, SourceRun> = {};
  for (const r of rows(
    await q.execute({ sql: "select key,value from settings where key like ?", args: [PREFIX + "%"] }),
  )) {
    try {
      out[String(r.key).slice(PREFIX.length)] = JSON.parse(String(r.value));
    } catch {}
  }
  return out;
}

/** Wraps a cron GET handler: records success/failure from the response (401s are not recorded). */
export function withSourceRun(
  source: string,
  handler: (req: Request) => Promise<Response>,
  describe?: (body: any) => string | null,
) {
  return async function GET(req: Request) {
    let res: Response;
    try {
      res = await handler(req);
    } catch (e: any) {
      await recordSourceRun(source, { ok: false, error: e?.message });
      throw e;
    }
    if (res.status === 401) return res;
    let body: any = null;
    try {
      body = await res.clone().json();
    } catch {}
    const ok = res.ok && body?.ok !== false && !body?.error;
    await recordSourceRun(source, {
      ok,
      detail: ok && describe ? describe(body) : null,
      error: ok ? null : body?.error || "HTTP " + res.status,
    });
    return res;
  };
}
