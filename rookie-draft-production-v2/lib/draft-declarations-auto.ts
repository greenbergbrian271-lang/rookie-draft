import { ensureTursoSchema, rows } from "@/lib/turso";
import { WATCH_TAG } from "@/lib/returning-watch-rules";
import { trackerMatches, searchDecisions, searchHeadlines } from "@/lib/draft-declarations-scan";
import { saveDecisionSources, decisionDates, ensureDecisionSources } from "@/lib/draft-declarations";
import { recordAudit } from "@/lib/audit";
import { priorityMatches, isPortalEntry } from "@/lib/draft-declarations-priority";

// Automatic Search for Draft Declarations (Dec 1 – Jan 31): player by player around 3 AM ET, plus a quick search every ~3 hours.
// Same rules as the "Scan for draft decisions" button: the master underclassmen tracker first, then a trusted-source
// web search only for players the tracker did not cover. Nothing is ever applied automatically: every finding waits
// Declared findings with High/Medium confidence are applied automatically (same save as approving in the popup, with an audit
// entry and the sources kept) and show up in the Decision Timeline. Returning findings, and anything Low confidence, wait in
// draft_declaration_pending for review, because Returning moves the player and his scouting report to the next class.

export const LAST_RUN_KEY = "draft_declarations_auto_last_run";
const BATCH = 8; // players per news-search round (same as the popup)
const GAP_MS = 2500; // spacing between rounds, to stay polite to the news feed
const NEW_BATCH_CUTOFF_MS = 26000; // inside one 60s function run, don't start a new web search after this point
const JUST_CHECKED_MS = 30 * 60_000; // "Run now" right after a search doesn't repeat it
const MAX_WEB_CALLS_PER_RUN = 45;
/** How an automatic Declared is marked. Before Dec 29, 2026 it said "Overnight check". */
export const AUTO_DETAIL = /overnight check|automatic search/i;
/** Everyone not searched since this run began is due, so each run covers the whole list, and its later short runs finish it. */
export const searchCutoff = (startedAt: string, now = Date.now()) =>
  Math.min(Date.parse(startedAt) || now, now - JUST_CHECKED_MS);
export const MAX_HOPS = 14;
const MAX_BUSY_HITS = 4; // per pass: give up for the night after this many "busy / too many requests" refusals
const BUSY_PAUSE_MS = 15000; // after a refusal, the next short run waits this long before trying again      // a night's run is split into short back-to-back runs; this caps how many

export type AutoRunState = {
  night: string;
  draftClass: number;
  startedAt: string;
  finishedAt?: string;
  hops: number;
  trigger: "schedule" | "manual";
  tracker: { ok: boolean; url: string; count: number; matched: number; error?: string; unmatched?: string[] } | null;
  undecided: number;
  newFindings: number;
  priority?: { sources: number; read: number; found: number; failed: string[] };
  busyHits?: number;
  lastBusyAt?: string;
  lastError?: string;
  passes?: number;
  autoDeclared: number;
  autoDeclaredNames: string[];
  webSearched: number;
  webCalls: number;
  remaining: number;
  stopped?: string;
  errors: string[];
};

const ET = "America/New_York";
export function nightKey(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    d,
  );
}
export function inDeclarationWindow(d = new Date()) {
  const m = Number(new Intl.DateTimeFormat("en-US", { timeZone: ET, month: "numeric" }).format(d));
  return m === 12 || m === 1;
}

let tablesReady = false;
export async function ensureAutoTables(c: any) {
  if (tablesReady) return;
  await c.execute(
    "create table if not exists draft_declaration_pending(player_id integer not null,draft_class integer not null,decision text not null,confidence text,summary text,evidence text,via text,found_at text not null,status text not null default 'pending',reviewed_at text,primary key(player_id,draft_class))",
  );
  await c.execute(
    "create table if not exists draft_declaration_checks(player_id integer not null,draft_class integer not null,last_tracker_at text,last_web_at text,last_result text,primary key(player_id,draft_class))",
  );
  tablesReady = true;
}

export async function activeDraftClass(c: any): Promise<number> {
  try {
    const r = rows(
      await c.execute({ sql: "select value from settings where key='active_draft_class'", args: [] }),
    )[0] as any;
    const v = Number(r?.value);
    if (v > 2000) return v;
  } catch {}
  // Fallback: December belongs to next spring's draft, January to this spring's.
  const now = new Date(),
    y = Number(new Intl.DateTimeFormat("en-US", { timeZone: ET, year: "numeric" }).format(now));
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: ET, month: "numeric" }).format(now)) >= 8 ? y + 1 : y;
}

export async function loadLastRun(c: any): Promise<AutoRunState | null> {
  try {
    const r = rows(await c.execute({ sql: "select value from settings where key=?", args: [LAST_RUN_KEY] }))[0] as any;
    return r ? JSON.parse(String(r.value)) : null;
  } catch {
    return null;
  }
}
async function saveRun(c: any, s: AutoRunState) {
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [LAST_RUN_KEY, JSON.stringify(s), new Date().toISOString()],
  });
}

// Apply a confident Declared finding right away. Returns the player's name when it was applied.
async function autoDeclare(c: any, draftClass: number, r: any, via: string): Promise<string | null> {
  if (
    r?.decision !== "DECLARED" ||
    !(r.confidence === "High" || r.confidence === "Medium") ||
    !Array.isArray(r.evidence) ||
    !r.evidence.length
  )
    return null;
  // Safety net: any mention of the transfer portal in the finding means a person decides, never an automatic Declared.
  if (isPortalEntry(findingText(r))) return null;
  const id = Number(r.playerId),
    now = new Date().toISOString();
  const p = rows(await c.execute({ sql: "select name,draft_class from players where id=?", args: [id] }))[0] as any;
  if (!p || Number(p.draft_class) !== draftClass) return null;
  const has = rows(
    await c.execute({
      sql: "select 1 from workflow_tags where player_id=? and tag in ('DECLARES','ALL_STAR')",
      args: [id],
    }),
  );
  if (has.length) return null;
  const outlets = [...new Set(r.evidence.map((e: any) => String(e.outlet || "")).filter(Boolean))].join(", ");
  const detail = ("Yes" + (outlets ? " · " + outlets : "") + " · Automatic search · " + now.slice(0, 10)).slice(0, 300);
  await c.execute({
    sql: "insert into workflow_tags(player_id,tag,detail,updated_at) values(?,?,?,?) on conflict(player_id,tag) do update set detail=excluded.detail,updated_at=excluded.updated_at",
    args: [id, "DECLARES", detail, now],
  });
  try {
    await recordAudit(c, {
      action: "WORKFLOW_TAG_UPDATE",
      entityType: "workflow_tag",
      entityId: id + ":DECLARES",
      summary: (p.name || "Player") + " · DECLARES = " + detail + " (automatic search)",
      before: null,
      after: { detail },
      undoKind: "workflow_tag",
      undoPayload: { playerId: id, tag: "DECLARES", previous: null },
    });
  } catch {}
  try {
    await saveDecisionSources(
      c,
      id,
      draftClass,
      "DECLARED",
      r.evidence
        .filter((e: any) => e.url)
        .map((e: any) => ({ outlet: e.outlet, url: e.url, headline: e.headline || "" })),
    );
  } catch {}
  await c.execute({
    sql: "insert into draft_declaration_pending(player_id,draft_class,decision,confidence,summary,evidence,via,found_at,status,reviewed_at) values(?,?,?,?,?,?,?,?,'applied',?) on conflict(player_id,draft_class) do update set decision=excluded.decision,confidence=excluded.confidence,summary=excluded.summary,evidence=excluded.evidence,via=excluded.via,status='applied',reviewed_at=excluded.reviewed_at",
    args: [
      id,
      draftClass,
      "DECLARED",
      String(r.confidence || ""),
      String(r.summary || "").slice(0, 400),
      JSON.stringify(r.evidence).slice(0, 20000),
      via,
      now,
      now,
    ],
  });
  return String(p.name || "");
}

const findingText = (r: any) =>
  [r?.summary, ...(Array.isArray(r?.evidence) ? r.evidence.flatMap((e: any) => [e?.headline, e?.claim]) : [])]
    .filter(Boolean)
    .join(" \n ");

// Repair: Declared calls the overnight check applied on its own from a post that actually says "transfer portal"
// (e.g. "plans to enter the @TransferPortal" read as "plans to enter" = declaring). Removes the Declared tag and its
// sources and puts the player back on the review list as Returning (portal), where Brian approves the move.
// Only touches automatic calls (see AUTO_DETAIL), never one Brian made himself.
async function repairPortalAutoDeclares(c: any, draftClass: number): Promise<string[]> {
  const list = rows(
    await c.execute({
      sql: "select d.player_id,d.summary,d.evidence,p.name,w.detail from draft_declaration_pending d join workflow_tags w on w.player_id=d.player_id and w.tag='DECLARES' join players p on p.id=d.player_id and p.draft_class=d.draft_class where d.draft_class=? and d.status='applied' and d.decision='DECLARED'",
      args: [draftClass],
    }),
  ) as any[];
  const fixed: string[] = [];
  if (list.length) await ensureDecisionSources(c);
  for (const x of list) {
    if (!AUTO_DETAIL.test(String(x.detail || ""))) continue;
    let ev: any[] = [];
    try {
      ev = JSON.parse(String(x.evidence || "[]"));
    } catch {}
    if (!isPortalEntry(findingText({ summary: x.summary, evidence: ev }))) continue;
    const id = Number(x.player_id),
      now = new Date().toISOString();
    await c.batch(
      [
        { sql: "delete from workflow_tags where player_id=? and tag='DECLARES'", args: [id] },
        {
          sql: "delete from draft_decision_sources where player_id=? and draft_class=? and decision='DECLARED'",
          args: [id, draftClass],
        },
        {
          sql: "update draft_declaration_pending set decision='RETURNING',confidence='High',summary=?,status='pending',reviewed_at=null,found_at=? where player_id=? and draft_class=?",
          args: [
            (
              "Transfer portal (counts as Returning) · corrected: the automatic search had saved this as Declared · " +
              String(x.summary || "")
            ).slice(0, 400),
            now,
            id,
            draftClass,
          ],
        },
      ],
      "write",
    );
    try {
      await recordAudit(c, {
        action: "WORKFLOW_TAG_UPDATE",
        entityType: "workflow_tag",
        entityId: id + ":DECLARES",
        summary:
          String(x.name || "Player") +
          " · DECLARES removed: source was a transfer-portal post (queued for review as Returning)",
        before: { detail: x.detail },
        after: null,
        undoKind: "workflow_tag",
        undoPayload: { playerId: id, tag: "DECLARES", previous: { detail: x.detail } },
      });
    } catch {}
    fixed.push(String(x.name || id));
  }
  return fixed;
}

// Declared (confident) -> applied now; everything else -> review list.
async function handleFinding(
  c: any,
  draftClass: number,
  r: any,
  via: string,
  state: AutoRunState,
  applied: Set<number>,
) {
  // Returning, still watching: his return is settled, so only news that he's declaring matters, and Brian decides that.
  const watching = rows(
    await c.execute({
      sql: "select 1 from workflow_tags where player_id=? and tag=?",
      args: [Number(r?.playerId), WATCH_TAG],
    }),
  ).length;
  if (watching) {
    if (r?.decision === "DECLARED" && (await recordFinding(c, draftClass, r, via))) state.newFindings++;
    return;
  }
  const name = await autoDeclare(c, draftClass, r, via);
  if (name != null) {
    state.autoDeclared++;
    applied.add(Number(r.playerId));
    if (state.autoDeclaredNames.length < 60) state.autoDeclaredNames.push(name);
    return;
  }
  if (await recordFinding(c, draftClass, r, via)) state.newFindings++;
}

// Store a finding for review. Returns true when it is new to Brian (not already waiting, and not a decision he already reviewed).
async function recordFinding(c: any, draftClass: number, r: any, via: string): Promise<boolean> {
  if (!r || r.decision === "UNDECIDED" || !Array.isArray(r.evidence) || !r.evidence.length) return false;
  const id = Number(r.playerId),
    now = new Date().toISOString();
  const cur = rows(
    await c.execute({
      sql: "select decision,status,found_at from draft_declaration_pending where player_id=? and draft_class=?",
      args: [id, draftClass],
    }),
  )[0] as any;
  if (cur && cur.status === "reviewed" && cur.decision === r.decision) return false; // already looked at this exact call; don't nag
  const fresh = !cur || cur.status !== "pending" || cur.decision !== r.decision;
  await c.execute({
    sql: "insert into draft_declaration_pending(player_id,draft_class,decision,confidence,summary,evidence,via,found_at,status,reviewed_at) values(?,?,?,?,?,?,?,?,'pending',null) on conflict(player_id,draft_class) do update set decision=excluded.decision,confidence=excluded.confidence,summary=excluded.summary,evidence=excluded.evidence,via=excluded.via,found_at=?,status='pending',reviewed_at=null",
    args: [
      id,
      draftClass,
      r.decision,
      String(r.confidence || ""),
      String(r.summary || "").slice(0, 400),
      JSON.stringify(r.evidence).slice(0, 20000),
      via,
      now,
      fresh ? now : String(cur?.found_at || now),
    ],
  });
  return fresh;
}

async function markChecked(
  c: any,
  draftClass: number,
  ids: number[],
  col: "last_tracker_at" | "last_web_at",
  result: Map<number, string> | null,
) {
  if (!ids.length) return;
  const now = new Date().toISOString();
  await c.batch(
    ids.map(id => ({
      sql: `insert into draft_declaration_checks(player_id,draft_class,${col},last_result) values(?,?,?,?) on conflict(player_id,draft_class) do update set ${col}=excluded.${col},last_result=coalesce(excluded.last_result,draft_declaration_checks.last_result)`,
      args: [id, draftClass, now, result?.get(id) || null],
    })),
    "write",
  );
}

export async function runAutoCheck(opts: {
  hop: number;
  trigger: "schedule" | "manual";
  backupPass?: boolean;
}): Promise<{ state: AutoRunState; chain: boolean }> {
  const t0 = Date.now(),
    c = await ensureTursoSchema();
  await ensureAutoTables(c);
  const draftClass = await activeDraftClass(c),
    night = nightKey();
  const prev = await loadLastRun(c);
  try {
    await repairPortalAutoDeclares(c, draftClass);
  } catch {}
  // Later short runs of the same night continue the same record; so does the 5:30 AM backup pass (tracker already read).
  const continuing =
    (opts.hop > 0 || !!opts.backupPass) && prev && prev.night === night && prev.draftClass === draftClass;
  const applied = new Set<number>();
  const state: AutoRunState = continuing
    ? {
        ...prev!,
        autoDeclared: prev!.autoDeclared || 0,
        autoDeclaredNames: [...(prev!.autoDeclaredNames || [])],
        errors: [...(prev!.errors || [])],
      }
    : {
        night,
        draftClass,
        startedAt: new Date().toISOString(),
        hops: 0,
        trigger: opts.trigger,
        tracker: null,
        undecided: 0,
        newFindings: 0,
        autoDeclared: 0,
        autoDeclaredNames: [],
        webSearched: 0,
        webCalls: 0,
        remaining: 0,
        errors: [],
      };
  if (continuing && opts.backupPass && opts.hop === 0) {
    state.busyHits = 0;
    state.stopped = undefined;
    state.passes = (state.passes || 1) + 1;
  }
  const note = (m: string) => {
    if (!state.errors.includes(m)) state.errors.push(m);
  };

  // Undecided = in the active class with no Declared / All-Star tag (same definition the popup uses).
  const undecided = rows(
    await c.execute({
      sql: "select p.id,p.scouting_status,p.watch_order from players p where p.draft_class=? and p.id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",
      args: [draftClass],
    }),
  ) as any[];
  state.undecided = undecided.length;
  const ids = undecided.map(p => Number(p.id));

  // Step 1 (first run of the night only): the master underclassmen tracker for every undecided player.
  if (!continuing) {
    try {
      const tm = await trackerMatches(draftClass, ids);
      state.tracker = {
        ok: tm.tracker.ok,
        url: tm.tracker.url,
        count: tm.tracker.count,
        matched: tm.tracker.matched || 0,
        error: tm.tracker.error,
        unmatched: (tm.tracker.unmatched || []).slice(0, 20),
      };
      for (const r of tm.results) await handleFinding(c, draftClass, r, "tracker", state, applied);
      await markChecked(
        c,
        draftClass,
        ids,
        "last_tracker_at",
        new Map(tm.results.map((r: any) => [Number(r.playerId), "DECLARED (tracker)"])),
      );
      if (!tm.tracker.ok) note("Tracker: " + (tm.tracker.error || "could not be read"));
    } catch (e: any) {
      state.tracker = { ok: false, url: "", count: 0, matched: 0, error: e?.message || "failed" };
      note("Tracker: " + (e?.message || "failed"));
    }
    // Step 1b: "check these sources first" (X accounts / pages from the gear settings). Read directly, no search quota.
    try {
      const pr = await priorityMatches(
        draftClass,
        ids.filter(id => !applied.has(id)),
      );
      for (const r of pr.results) await handleFinding(c, draftClass, r, "priority", state, applied);
      state.priority = {
        sources: pr.sources.length,
        read: pr.sources.filter(s => s.ok).length,
        found: pr.results.length,
        failed: pr.sources.filter(s => !s.ok).map(s => s.label),
      };
      if (state.priority.failed.length) note("Couldn't read: " + state.priority.failed.join(", "));
    } catch (e: any) {
      note("Priority sources: " + (e?.message || "failed"));
    }
  }

  // Step 2: web search only for players the tracker didn't cover, who aren't already waiting for review,
  // and who haven't been searched yet in this run. Archived players are skipped. Oldest check first, then board order.
  const waiting = new Set(
    (
      rows(
        await c.execute({
          sql: "select player_id from draft_declaration_pending where draft_class=? and status='pending'",
          args: [draftClass],
        }),
      ) as any[]
    ).map(r => Number(r.player_id)),
  );
  const checks = new Map(
    (
      rows(
        await c.execute({
          sql: "select player_id,last_web_at from draft_declaration_checks where draft_class=?",
          args: [draftClass],
        }),
      ) as any[]
    ).map(r => [Number(r.player_id), r.last_web_at ? Date.parse(String(r.last_web_at)) : 0]),
  );
  const cutoff = searchCutoff(state.startedAt);
  const queue = undecided
    .filter(
      p =>
        !waiting.has(Number(p.id)) &&
        !applied.has(Number(p.id)) &&
        String(p.scouting_status || "") !== "ARCHIVED" &&
        (checks.get(Number(p.id)) || 0) < cutoff,
    )
    .sort(
      (a, b) =>
        (checks.get(Number(a.id)) || 0) - (checks.get(Number(b.id)) || 0) ||
        (Number(a.watch_order) || 1e9) - (Number(b.watch_order) || 1e9),
    )
    .map(p => Number(p.id));

  let stop = "";
  // If the last short run was refused as busy, pause before trying again (per-minute limits reset quickly).
  let paused = false;
  if (!stop && state.lastBusyAt && queue.length) {
    const since = Date.now() - Date.parse(state.lastBusyAt);
    if (since < BUSY_PAUSE_MS) {
      await new Promise(r => setTimeout(r, BUSY_PAUSE_MS - since));
      paused = true;
    }
  }
  let i = 0,
    busy = false;
  while (
    !stop &&
    !busy &&
    i < queue.length &&
    state.webCalls < MAX_WEB_CALLS_PER_RUN &&
    Date.now() - t0 < NEW_BATCH_CUTOFF_MS + (paused ? 8000 : 0)
  ) {
    const batch = queue.slice(i, i + BATCH),
      began = Date.now();
    try {
      const { results } = await searchDecisions(batch);
      const res = new Map<number, string>();
      for (const r of results) {
        res.set(
          Number(r.playerId),
          r.decision + (r.confidence && r.confidence !== "None" ? " (" + r.confidence + ")" : ""),
        );
        await handleFinding(c, draftClass, r, "web", state, applied);
      }
      await markChecked(c, draftClass, batch, "last_web_at", res);
      state.webSearched += batch.length;
      i += batch.length;
    } catch (e: any) {
      const msg = String(e?.message || "failed");
      state.lastError = msg.slice(0, 300);
      if (/\b429\b|\b50[234]\b/.test(msg)) {
        // Busy or too many requests: keep this batch, end this short run, and let the next one retry after a pause.
        state.busyHits = (state.busyHits || 0) + 1;
        state.lastBusyAt = new Date().toISOString();
        busy = true;
        if (state.busyHits >= MAX_BUSY_HITS)
          stop =
            "The search service kept refusing requests (" + msg.slice(0, 160) + "). The rest roll to the next search.";
      } else {
        note("Web search: " + msg.slice(0, 160));
        i += batch.length;
      } // skip this batch, try it again next run
    }
    state.webCalls++;
    if (busy) break;
    if (state.lastBusyAt && !busy) state.lastBusyAt = undefined;
    const wait = GAP_MS - (Date.now() - began);
    if (wait > 0 && i < queue.length && Date.now() - t0 + wait < NEW_BATCH_CUTOFF_MS + (paused ? 8000 : 0))
      await new Promise(r => setTimeout(r, wait));
  }
  if (stop) state.stopped = stop;
  state.remaining = Math.max(0, queue.length - i);
  state.hops = (continuing ? prev!.hops || 0 : 0) + 1;
  state.finishedAt = new Date().toISOString();
  if (!stop && state.remaining > 0 && state.webCalls >= MAX_WEB_CALLS_PER_RUN)
    state.stopped = "Reached this search's limit; the rest roll to the next one.";
  await saveRun(c, state);
  return {
    state,
    chain: !stop && state.remaining > 0 && state.webCalls < MAX_WEB_CALLS_PER_RUN && opts.hop + 1 < MAX_HOPS,
  };
}

// Hand off to the next short run without waiting for it (each Vercel function run is capped at 60s).
export async function chainNext(origin: string, hop: number, trigger: "schedule" | "manual") {
  const secret = process.env.CRON_SECRET;
  if (!secret) return;
  const headers: Record<string, string> = { authorization: `Bearer ${secret}` };
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET)
    headers["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  try {
    await fetch(`${origin}/api/cron/draft-declarations?hop=${hop}&trigger=${trigger}`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
  } catch {} // the next run keeps going after we stop listening
}

// One-time: transfer-portal reports found in a manual look-back on Dec 15, 2026 (Hayes Fawcett / On3 and portal trackers).
// Queued for review as Returning (portal = stays in college). Runs once; skips anyone already decided or already queued.
const PORTAL_SEED_KEY = "draft_declarations_seed_portal_2026_12_15";
const PORTAL_SEED = [
  {
    name: "Jayce Brown",
    college: "LSU",
    date: "2026-12-09",
    outlet: "Tiger Rag (Hayes Fawcett, On3)",
    url: "https://www.tigerrag.com/senior-lsu-wide-receiver-expected-to-enter-the-transfer-portal/",
    quote: "LSU WR Jayce Brown plans to enter the NCAA transfer portal, @Hayesfawcett3 reports.",
  },
  {
    name: "Avery Johnson",
    college: "Kansas State",
    date: "2026-12-13",
    outlet: "Yahoo Sports (Hayes Fawcett, On3)",
    url: "https://sports.yahoo.com/college-football/live/college-football-transfer-portal-live-updates-qb-avery-johnson-enters-portal-after-4-seasons-at-kansas-state-023157790.html",
    quote:
      "Kansas State senior quarterback Avery Johnson plans to enter the Transfer Portal, On3's Hayes Fawcett reports.",
  },
  {
    name: "DJ Lagway",
    college: "Baylor",
    date: "2026-12-10",
    outlet: "Sports Illustrated QB tracker",
    url: "https://www.si.com/fannation/college/cfb-hq/transfer-portal/2027-college-football-qb-tracker-staying-leaving-undecided",
    quote: "DJ Lagway | Baylor | Transfer portal | Announced Dec. 10",
  },
  {
    name: "Drake Lindsey",
    college: "Minnesota",
    date: "2026-11-30",
    outlet: "Sports Illustrated QB tracker",
    url: "https://www.si.com/fannation/college/cfb-hq/transfer-portal/2027-college-football-qb-tracker-staying-leaving-undecided",
    quote: "Drake Lindsey | Minnesota | Transfer portal | Announced Nov. 30",
  },
  {
    name: "Marcus Stokes",
    college: "Memphis",
    date: "2026-12-02",
    outlet: "Sports Illustrated QB tracker (Pete Nakos, On3)",
    url: "https://www.si.com/fannation/college/cfb-hq/transfer-portal/2027-college-football-qb-tracker-staying-leaving-undecided",
    quote: "Marcus Stokes | Memphis | Transfer portal | On3's Pete Nakos, Dec. 2 (plans to enter)",
  },
  {
    name: "Sam Leavitt",
    college: "LSU",
    date: "2026-12-13",
    outlet: "SportsBrackets portal tracker",
    url: "https://sportsbrackets.net/2026/12/13/2027-college-football-transfer-portal-tracker/",
    quote: "LSU's Sam Leavitt … is reportedly headed back in [to the portal] after one season in Baton Rouge.",
  },
  {
    name: "Bryson Washington",
    college: "Auburn",
    date: "2026-12-03",
    outlet: "we-draft portal tracker",
    url: "https://we-draft.com/portal",
    quote: "Bryson Washington · RB · Entered from Auburn · Dec 3",
  },
];
async function seedPortalOnce(c: any, draftClass: number) {
  if (draftClass !== 2027) return;
  const done = rows(await c.execute({ sql: "select 1 from settings where key=?", args: [PORTAL_SEED_KEY] }));
  if (done.length) return;
  const now = new Date().toISOString();
  const players = rows(
    await c.execute({
      sql: "select id,name,college from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",
      args: [draftClass],
    }),
  ) as any[];
  const norm = (x: string) =>
    String(x || "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
  for (const sd of PORTAL_SEED) {
    const p = players.find(
      x => norm(x.name) === norm(sd.name) && norm(x.college).includes(norm(sd.college).slice(0, 5)),
    );
    if (!p) continue;
    const exists = rows(
      await c.execute({
        sql: "select 1 from draft_declaration_pending where player_id=? and draft_class=?",
        args: [Number(p.id), draftClass],
      }),
    );
    if (exists.length) continue;
    const evidence = [
      {
        outlet: sd.outlet,
        url: sd.url,
        headline: sd.quote.slice(0, 140),
        date: sd.date,
        claim: sd.quote,
        kind: "news",
        grounded: true,
      },
    ];
    await c.execute({
      sql: "insert into draft_declaration_pending(player_id,draft_class,decision,confidence,summary,evidence,via,found_at,status) values(?,?,?,?,?,?,?,?,'pending')",
      args: [
        Number(p.id),
        draftClass,
        "RETURNING",
        "Medium",
        `Transfer portal (counts as Returning) · ${sd.outlet}, ${sd.date}: "${sd.quote}"`,
        JSON.stringify(evidence),
        "lookback",
        now,
      ],
    });
  }
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do nothing",
    args: [PORTAL_SEED_KEY, now, now],
  });
}

export type PendingRow = {
  playerId: number;
  name: string;
  position: string;
  college: string;
  decision: "DECLARED" | "RETURNING";
  confidence: string;
  summary: string;
  evidence: any[];
  via: string;
  foundAt: string;
};
export async function loadPending(c: any, draftClass: number): Promise<PendingRow[]> {
  await ensureAutoTables(c);
  try {
    await seedPortalOnce(c, draftClass);
  } catch {}
  // Only players still in this class and still undecided; anything you've since decided drops off on its own.
  const r = rows(
    await c.execute({
      sql: "select d.player_id,d.decision,d.confidence,d.summary,d.evidence,d.via,d.found_at,p.name,p.position,p.college from draft_declaration_pending d join players p on p.id=d.player_id and p.draft_class=d.draft_class where d.draft_class=? and d.status='pending' and d.player_id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR')) order by d.found_at desc,p.position,p.name",
      args: [draftClass],
    }),
  ) as any[];
  return r.map(x => {
    let ev: any[] = [];
    try {
      ev = JSON.parse(String(x.evidence || "[]"));
    } catch {}
    return {
      playerId: Number(x.player_id),
      name: String(x.name),
      position: String(x.position),
      college: String(x.college || ""),
      decision: x.decision,
      confidence: String(x.confidence || ""),
      summary: String(x.summary || ""),
      evidence: Array.isArray(ev) ? ev : [],
      via: String(x.via || ""),
      foundAt: String(x.found_at),
    };
  });
}

// Decision Timeline: when Brian last looked, and how many decisions have landed since (any source: overnight, scans, manual, all-star).
export const feedSeenKey = (draftClass: number) => `draft_declarations_feed_seen_${draftClass}`;
export async function feedStatus(c: any, draftClass: number): Promise<{ seenAt: string | null; newSince: number }> {
  const r = rows(
    await c.execute({ sql: "select value from settings where key=?", args: [feedSeenKey(draftClass)] }),
  )[0] as any;
  const seenAt = r ? String(r.value) : null,
    since = seenAt || "1970-01-01";
  const sinceTs = Date.parse(since.includes("T") ? since : since + "T00:00:00Z");
  const a = { n: [...(await decisionDates(c, draftClass)).values()].filter(d => Date.parse(d) > sinceTs).length };
  let b: any = { n: 0 };
  try {
    b = rows(
      await c.execute({
        sql: "select count(*) as n from returning_player_reports where from_draft_class=? and replace(moved_at,' ','T')>?",
        args: [draftClass, since],
      }),
    )[0];
  } catch {}
  return { seenAt, newSince: Number(a?.n || 0) + Number(b?.n || 0) };
}
export async function markFeedSeen(c: any, draftClass: number) {
  const now = new Date().toISOString();
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [feedSeenKey(draftClass), now, now],
  });
  return now;
}

// Quick search (every ~3 hours, Dec–Jan): the master tracker, "check these sources first", and the last few days' declare /
// return headlines. That's a fixed 8 news searches however many players there are, to stay well clear of Google's limits.
const HEADLINE_DAYS = 2;
export const LIGHT_KEY = "draft_declarations_light_last_run";
export async function runLightPass() {
  const c = await ensureTursoSchema();
  await ensureAutoTables(c);
  const draftClass = await activeDraftClass(c);
  try {
    await repairPortalAutoDeclares(c, draftClass);
  } catch {}
  const ids = (
    rows(
      await c.execute({
        sql: "select id from players where draft_class=? and id not in (select player_id from workflow_tags where tag in ('DECLARES','ALL_STAR'))",
        args: [draftClass],
      }),
    ) as any[]
  ).map(r => Number(r.id));
  const state: AutoRunState = {
    night: nightKey(),
    draftClass,
    startedAt: new Date().toISOString(),
    hops: 1,
    trigger: "schedule",
    tracker: null,
    undecided: ids.length,
    newFindings: 0,
    autoDeclared: 0,
    autoDeclaredNames: [],
    webSearched: 0,
    webCalls: 0,
    remaining: 0,
    errors: [],
  };
  const applied = new Set<number>();
  try {
    const tm = await trackerMatches(draftClass, ids);
    state.tracker = {
      ok: tm.tracker.ok,
      url: tm.tracker.url,
      count: tm.tracker.count,
      matched: tm.tracker.matched || 0,
      error: tm.tracker.error,
    };
    for (const r of tm.results) await handleFinding(c, draftClass, r, "tracker", state, applied);
  } catch (e: any) {
    state.errors.push("Tracker: " + (e?.message || "failed"));
  }
  try {
    const pr = await priorityMatches(
      draftClass,
      ids.filter(id => !applied.has(id)),
    );
    for (const r of pr.results) await handleFinding(c, draftClass, r, "priority", state, applied);
    state.priority = {
      sources: pr.sources.length,
      read: pr.sources.filter(s => s.ok).length,
      found: pr.results.length,
      failed: pr.sources.filter(s => !s.ok).map(s => s.label),
    };
  } catch (e: any) {
    state.errors.push("Priority sources: " + (e?.message || "failed"));
  }
  try {
    const day = (back: number) => nightKey(new Date(Date.now() - back * 86400_000));
    const news = await searchHeadlines(draftClass, day(HEADLINE_DAYS), day(0));
    state.webCalls = news.searchesRun;
    // A player his tracker or sources already decided this run, or who is already waiting, keeps that finding.
    const waiting = new Set((await loadPending(c, draftClass)).map(p => p.playerId));
    for (const r of news.results)
      if (!applied.has(Number(r.playerId)) && (r.decision === "DECLARED" || !waiting.has(Number(r.playerId))))
        await handleFinding(c, draftClass, r, "web", state, applied);
  } catch (e: any) {
    state.errors.push("News search: " + String(e?.message || "failed").slice(0, 160));
  }
  state.finishedAt = new Date().toISOString();
  await c.execute({
    sql: "insert into settings(key,value,updated_at) values(?,?,?) on conflict(key) do update set value=excluded.value,updated_at=excluded.updated_at",
    args: [LIGHT_KEY, JSON.stringify(state), state.finishedAt],
  });
  return state;
}
export async function loadLightRun(c: any): Promise<AutoRunState | null> {
  try {
    const r = rows(await c.execute({ sql: "select value from settings where key=?", args: [LIGHT_KEY] }))[0] as any;
    return r ? JSON.parse(String(r.value)) : null;
  } catch {
    return null;
  }
}
