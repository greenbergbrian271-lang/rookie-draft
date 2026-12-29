import { ensureTursoSchema } from "@/lib/turso";
import { recordKtcSnapshot } from "@/lib/ktc-history";
import { KTC_FEED_SOURCE, KTC_FEED_URL, parseKtcFeed } from "@/lib/ktc-feed";

export type KtcPlayer = {
  name: string;
  position: string;
  team: string;
  value: number;
  tepValue: number;
  ktcId?: number;
  slug?: string;
};

export type KtcDataset = {
  players: KtcPlayer[];
  fetchedAt: string;
  source: string;
};

export type KtcMatch = {
  player: KtcPlayer;
  method: "exact" | "alias" | "first-last";
};

const CACHE_KEY = "ktc_values_cache_v5";
// The last dataset read from KTC itself (Nov 23, 2026). Never overwritten: it is the reference for KTC's player names.
const REFERENCE_KEY = "ktc_values_cache_v4";
// Previews share the production database, so they read values but never save them.
const CAN_WRITE = process.env.VERCEL_ENV !== "preview";
let memory: KtcDataset | null = null;
const SIX_HOURS = 6 * 60 * 60 * 1000;

const NAME_ALIASES: Record<string, string> = {
  "zonovan knight": "bam knight",
  "bam knight": "zonovan knight",
  "gabe davis": "gabriel davis",
  "gabriel davis": "gabe davis",
  "chig okonkwo": "chigoziem okonkwo",
  "chigoziem okonkwo": "chig okonkwo",
  "hollywood brown": "marquise brown",
  "marquise brown": "hollywood brown",
};

export function normalizeKtcName(value: string) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’'‘`´.-]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstLast(value: string) {
  const parts = normalizeKtcName(value).split(" ").filter(Boolean);
  return parts.length >= 2 ? parts[0] + " " + parts[parts.length - 1] : parts.join(" ");
}

async function readCache(key = CACHE_KEY): Promise<KtcDataset | null> {
  try {
    const c = await ensureTursoSchema();
    const result = await c.execute({ sql: "select value from settings where key=?", args: [key] });
    if (!result.rows.length) return null;
    const parsed = JSON.parse(String(result.rows[0]?.value || "null"));
    if (!parsed?.players?.length || !parsed?.fetchedAt) return null;
    return parsed as KtcDataset;
  } catch {
    return null;
  }
}

async function writeCache(dataset: KtcDataset) {
  memory = dataset;
  if (!CAN_WRITE) return;
  const c = await ensureTursoSchema();
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [CACHE_KEY, JSON.stringify(dataset), new Date().toISOString()],
  });
}

/** Why the most recent live KTC fetch failed (null after a success). The loader falls back to saved values on failure. */
export let lastKtcFetchError: string | null = null;

export async function loadKtcDataset(force = false): Promise<KtcDataset> {
  const fresh = (d: KtcDataset | null) => !!d && Date.now() - Date.parse(d.fetchedAt) < SIX_HOURS;
  if (!force && fresh(memory)) return memory!;
  const cached = await readCache();
  if (!force && cached && fresh(cached)) {
    memory = cached;
    return cached;
  }

  // Only needed for a fetch or as the last resort, so it is not read on the normal path.
  const reference = await readCache(REFERENCE_KEY);
  try {
    const res = await fetch(KTC_FEED_URL, {
      cache: "no-store",
      headers: { accept: "application/json", "user-agent": "RookieDraft/1.0" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("The KTC value feed returned HTTP " + res.status);
    const players = parseKtcFeed(await res.json(), reference);
    const dataset: KtcDataset = { players, fetchedAt: new Date().toISOString(), source: KTC_FEED_SOURCE };
    await writeCache(dataset);
    if (CAN_WRITE) await recordKtcSnapshot(dataset.players).catch(() => {});
    lastKtcFetchError = null;
    return dataset;
  } catch (e) {
    lastKtcFetchError = e instanceof Error ? e.message : String(e);
    const fallback = cached || memory || reference;
    if (fallback) return fallback;
    throw e;
  }
}

export function createKtcMatcher(dataset: KtcDataset) {
  const exact = new Map<string, KtcPlayer[]>();
  const compact = new Map<string, KtcPlayer[]>();
  const fl = new Map<string, KtcPlayer[]>();

  const add = (map: Map<string, KtcPlayer[]>, key: string, p: KtcPlayer) => {
    if (!key) return;
    const list = map.get(key) || [];
    list.push(p);
    map.set(key, list);
  };

  for (const p of dataset.players) {
    const norm = normalizeKtcName(p.name);
    add(exact, norm, p);
    add(compact, norm.replace(/\s/g, ""), p);
    add(fl, firstLast(p.name), p);
  }

  const choose = (list: KtcPlayer[] | undefined, position: string) => {
    if (!list?.length) return null;
    const pos = list.filter(p => !position || p.position === position);
    if (pos.length === 1) return pos[0];
    if (pos.length > 1) return pos[0];
    return list.length === 1 ? list[0] : null;
  };

  return (name: string, position: string): KtcMatch | null => {
    const norm = normalizeKtcName(name);
    let player = choose(exact.get(norm), position);
    if (player) return { player, method: "exact" };

    const alias = NAME_ALIASES[norm];
    if (alias) {
      player = choose(exact.get(normalizeKtcName(alias)), position);
      if (player) return { player, method: "alias" };
    }

    player = choose(compact.get(norm.replace(/\s/g, "")), position);
    if (player) return { player, method: "exact" };

    player = choose(fl.get(firstLast(name)), position);
    if (player) return { player, method: "first-last" };
    return null;
  };
}

export function getKtcPickYears(dataset: KtcDataset) {
  const years = new Set<number>();
  for (const p of dataset.players) {
    if (!["PICK", "RDP"].includes(p.position)) continue;
    const match = p.name.match(/^(\d{4})\s+(?:Early|Mid|Late)\s+/i);
    if (match) years.add(Number(match[1]));
  }
  return [...years].filter(Number.isFinite).sort((a, b) => a - b);
}

export function getKtcPickValue(
  dataset: KtcDataset,
  season: number,
  round: number,
  tier: "Early" | "Mid" | "Late" = "Mid",
) {
  const suffix = round === 1 ? "st" : round === 2 ? "nd" : round === 3 ? "rd" : "th";
  const wanted = normalizeKtcName(`${season} ${tier} ${round}${suffix}`);
  const exact = dataset.players.find(p => ["PICK", "RDP"].includes(p.position) && normalizeKtcName(p.name) === wanted);
  if (exact) return exact.value;

  // KTC sometimes omits ordinal suffixes in embedded data; tolerate that form.
  const fallback = normalizeKtcName(`${season} ${tier} ${round}`);
  const loose = dataset.players.find(
    p => ["PICK", "RDP"].includes(p.position) && normalizeKtcName(p.name) === fallback,
  );
  return loose?.value ?? null;
}
