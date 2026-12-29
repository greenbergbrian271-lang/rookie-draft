import { ensureTursoSchema } from "@/lib/turso";
import { NFLSE_URL, parseNflseBoard, type NflseBoard } from "@/lib/nflse";

const KEY = "nflse_board_v3",
  MAX_AGE = 12 * 60 * 60 * 1000;
const CAN_WRITE = process.env.VERCEL_ENV !== "preview";
let memory: NflseBoard | null = null;
const fresh = (b: NflseBoard | null) => !!b && Date.now() - Date.parse(b.fetchedAt) < MAX_AGE;

export async function savedNflseBoard(): Promise<NflseBoard | null> {
  try {
    const c = await ensureTursoSchema(),
      r = await c.execute({ sql: "select value from settings where key=?", args: [KEY] });
    const board = JSON.parse(String(r.rows[0]?.value || "null"));
    return board?.players?.length ? (board as NflseBoard) : null;
  } catch {
    return null;
  }
}

/** The latest board, fetched at most twice a day. If NFLSE is down, the last good copy is used and `error` says why. */
export async function loadNflseBoard(): Promise<{ board: NflseBoard; error: string | null }> {
  if (fresh(memory)) return { board: memory!, error: null };
  const saved = await savedNflseBoard();
  if (fresh(saved)) {
    memory = saved;
    return { board: saved!, error: null };
  }
  try {
    const res = await fetch(NFLSE_URL, {
      cache: "no-store",
      headers: { accept: "application/json", "user-agent": "RookieDraft/1.0" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("NFLSE returned HTTP " + res.status);
    const board = parseNflseBoard(await res.json());
    memory = board;
    if (CAN_WRITE) {
      const c = await ensureTursoSchema();
      await c
        .execute({
          sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
          args: [KEY, JSON.stringify(board), board.fetchedAt],
        })
        .catch(() => {});
    }
    return { board, error: null };
  } catch (e) {
    const last = saved || memory;
    if (last) return { board: last, error: e instanceof Error ? e.message : String(e) };
    throw e;
  }
}
