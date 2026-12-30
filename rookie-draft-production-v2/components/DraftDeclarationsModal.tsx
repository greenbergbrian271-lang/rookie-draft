"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  ClipboardList,
  Users,
  ArrowLeft,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Plus,
  X,
  Settings,
  UserCheck,
  Undo2,
  SearchCheck,
  RefreshCw,
  CalendarClock,
  UserSearch,
  Eye,
} from "lucide-react";
import { WATCH_TAG } from "@/lib/returning-watch-rules";
import StillWatchingList, { useStillWatching } from "@/components/StillWatchingList";
import styles from "./DraftDeclarationsModal.module.css";
import { useDraftClass, setDraftClass } from "@/lib/use-draft-class";
import { useScrollLock } from "@/lib/use-scroll-lock";
import { schoolStyle } from "@/lib/school-colors";
import PlayerImage from "@/components/PlayerImage";

type Player = {
  id: string | number;
  name: string;
  position: string;
  college?: string;
  draft_class: number;
  scouting_status: string;
  watch_order?: number | null;
  headshot_url?: string | null;
};
type Mode = "home" | "scan" | "manual" | "watching" | "undecided" | "decided" | "timeline";
type DecidedSource = { outlet: string; url: string; headline?: string };
type Decided = {
  playerId: number;
  name: string;
  position: string;
  college: string;
  headshotUrl?: string;
  jersey?: string;
  note?: string;
  toDraftClass?: number;
  sources?: DecidedSource[];
};
type Call = "DECLARED" | "RETURNING" | "WATCHING" | "SKIP";
type Evidence = {
  outlet: string;
  url: string;
  headline: string;
  date: string;
  claim: string;
  kind: string;
  grounded: boolean;
};
type Row = {
  playerId: number;
  name: string;
  position: string;
  college: string;
  assessment: "DECLARED" | "RETURNING" | "UNDECIDED";
  confidence: string;
  summary: string;
  evidence: Evidence[];
  call: Call;
  source?: string;
  state?: "ok" | "error";
  message?: string;
};
const LABEL: Record<string, string> = {
  DECLARED: "Declared",
  RETURNING: "Returning",
  UNDECIDED: "No decision found",
  SKIP: "Skip",
};
const COLOR: Record<string, string> = {
  DECLARED: "var(--green)",
  RETURNING: "var(--yellow)",
  UNDECIDED: "var(--muted)",
  SKIP: "var(--muted)",
};
const BATCH = 8,
  CONCURRENCY = 1,
  MIN_GAP_MS = 2500,
  RATE_WAIT_MS = 25000,
  POSITIONS = ["QB", "RB", "WR", "TE"];
const isUrl = (s: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s.trim());
// Same order as the Players to Scout page: QB, RB, WR, TE columns, each by watch order, with Maybe and finished players after the active queue.
const queueRank = (p: Player) => (p.scouting_status === "FINISHED" ? 2 : p.scouting_status === "MAYBE" ? 1 : 0);
const byScoutOrder = (a: Player, b: Player) =>
  POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position) ||
  queueRank(a) - queueRank(b) ||
  (a.watch_order || 0) - (b.watch_order || 0) ||
  a.name.localeCompare(b.name);
const norm = (s: string) => (s || "").toLowerCase();

function PlayerPicker({
  options,
  value,
  onChange,
}: {
  options: Player[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState(""),
    [open, setOpen] = useState(false);
  const chosen = options.find(p => String(p.id) === value);
  const label = chosen ? chosen.name + " · " + chosen.position + " · " + (chosen.college || "College TBD") : "";
  const list = options
    .filter(p => !q.trim() || norm(p.name + " " + p.position + " " + (p.college || "")).includes(norm(q)))
    .slice(0, 60);
  return (
    <div className={styles.picker}>
      <input
        value={open ? q : label}
        placeholder="Search player, position, or college…"
        onFocus={() => {
          setQ("");
          setOpen(true);
        }}
        onChange={e => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={e => {
          if (e.key === "Enter" && list[0]) {
            e.preventDefault();
            onChange(String(list[0].id));
            setOpen(false);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === "Escape") {
            setOpen(false);
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {open && (
        <div className={styles.pickerMenu}>
          {list.map(p => (
            <div
              key={p.id}
              onMouseDown={e => {
                e.preventDefault();
                onChange(String(p.id));
                setOpen(false);
              }}
              className={styles.pickerOption}
            >
              <strong>{p.name}</strong>
              <span className={"muted " + styles.meta}>
                {" "}
                · {p.position} · {p.college || "College TBD"}
              </span>
            </div>
          ))}
          {!list.length && <div className={"muted " + styles.pad}>No matching undecided players.</div>}
        </div>
      )}
    </div>
  );
}
export type DeclarationsStart = "home" | "timeline" | "review" | "decided" | "returning" | "undecided";
export default function DraftDeclarationsModal({
  open,
  onClose,
  onDone,
  startAt = "home",
}: {
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
  startAt?: DeclarationsStart;
}) {
  const draftClass = useDraftClass();
  useScrollLock(open);
  const [mode, setMode] = useState<Mode>("home"),
    [players, setPlayers] = useState<Player[]>([]),
    [declared, setDeclared] = useState<Set<string>>(new Set()),
    [watching, setWatching] = useState<Set<string>>(new Set()),
    [search, setSearch] = useState(""),
    [undecidedPos, setUndecidedPos] = useState("ALL"),
    [undecidedSort, setUndecidedSort] = useState<"SCOUT" | "AZ">("SCOUT"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [scope, setScope] = useState("ALL"),
    [phase, setPhase] = useState<"intro" | "running" | "review">("intro"),
    [progress, setProgress] = useState({ done: 0, total: 0 }),
    [scanNotes, setScanNotes] = useState<string[]>([]),
    [stage, setStage] = useState<"tracker" | "search">("tracker");
  const [rows, setRows] = useState<Row[]>([]),
    [showUndecided, setShowUndecided] = useState(false),
    [applying, setApplying] = useState(false),
    [reviewKind, setReviewKind] = useState<"scan" | "manual">("scan");
  const [overnight, setOvernight] = useState<{
      pending: any[];
      lastRun: any;
      inWindow: boolean;
      feed?: { seenAt: string | null; newSince: number };
      light?: any;
    } | null>(null),
    [timelineSeen, setTimelineSeen] = useState<string | null>(null),
    [timelineFilter, setTimelineFilter] = useState<"ALL" | "DECLARED" | "RETURNING" | "AUTO">("ALL"),
    [fromOvernight, setFromOvernight] = useState(false),
    [runningNow, setRunningNow] = useState(false),
    [overnightMsg, setOvernightMsg] = useState("");
  const [entries, setEntries] = useState<
    { playerId: string; decision: "DECLARED" | "RETURNING" | "WATCHING"; source: string }[]
  >([{ playerId: "", decision: "DECLARED", source: "" }]);
  const [recheck, setRecheck] = useState(false),
    [applied, setApplied] = useState<{ done: string[]; failed: string[]; movedTo: number | null } | null>(null); // applied: what the last Apply did, for the popup // re-checking Returning players: only "is he declaring now?" matters
  const runId = useRef(0),
    cancel = useRef(false),
    [startedAt, setStartedAt] = useState(0);
  const [decided, setDecided] = useState<{ declared: Decided[]; returning: Decided[] }>({
      declared: [],
      returning: [],
    }),
    [decidedTab, setDecidedTab] = useState<"DECLARED" | "RETURNING">("DECLARED"),
    [decidedSearch, setDecidedSearch] = useState(""),
    [decidedBusy, setDecidedBusy] = useState(false),
    [otOpen, setOtOpen] = useState(false),
    [otSel, setOtSel] = useState<number[]>([]),
    [otSearch, setOtSearch] = useState(""),
    [otSource, setOtSource] = useState(""),
    [otBusy, setOtBusy] = useState(false),
    [otResults, setOtResults] = useState<Record<number, { ok: boolean; text: string }>>({}),
    [decidedMsg, setDecidedMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null),
    [rateWait, setRateWait] = useState(false);
  const [backFrom, setBackFrom] = useState(""),
    [backProg, setBackProg] = useState<{ id: string; text: string } | null>(null);
  const [prio, setPrio] = useState<any[]>([]),
    [prioInput, setPrioInput] = useState(""),
    [prioBusy, setPrioBusy] = useState(""),
    [prioMsg, setPrioMsg] = useState<{ id: string; text: string } | null>(null);
  const [tracker, setTracker] = useState(""),
    [trackerEdit, setTrackerEdit] = useState(false),
    [trackerDraft, setTrackerDraft] = useState(""),
    [trackerSaving, setTrackerSaving] = useState(false),
    [trackerErr, setTrackerErr] = useState("");

  async function loadTracker() {
    try {
      const j = await fetch(`/api/draft-declarations/tracker?draftClass=${draftClass}`, { cache: "no-store" }).then(r =>
        r.json(),
      );
      setTracker(typeof j?.url === "string" ? j.url : "");
    } catch {}
  }

  async function loadDecided() {
    setDecidedBusy(true);
    try {
      const j = await fetch(`/api/draft-declarations/decided?draftClass=${draftClass}`, { cache: "no-store" }).then(r =>
        r.json(),
      );
      if (j?.error) throw new Error(j.error);
      setDecided({
        declared: Array.isArray(j.declared) ? j.declared : [],
        returning: Array.isArray(j.returning) ? j.returning : [],
      });
    } catch (e: any) {
      setDecidedMsg({ type: "err", text: e?.message || "Could not load decided players." });
    } finally {
      setDecidedBusy(false);
    }
  }
  function openOverturn() {
    setOtSel([]);
    setOtSearch("");
    setOtSource("");
    setOtResults({});
    setDecidedMsg(null);
    setOtOpen(true);
  }
  async function runOverturn() {
    if (!otSel.length || otBusy) return;
    const to = decidedTab === "DECLARED" ? "RETURNING" : "DECLARED",
      list = (decidedTab === "DECLARED" ? decided.declared : decided.returning).filter(p => otSel.includes(p.playerId));
    setOtBusy(true);
    setOtResults({});
    let changed = 0,
      failed = 0;
    for (const p of list) {
      try {
        const r = await fetch("/api/draft-declarations/overturn", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ playerId: p.playerId, draftClass, to, sourceUrl: otSource.trim() || undefined }),
          }),
          j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Could not overturn the decision.");
        changed++;
        setOtResults(m => ({
          ...m,
          [p.playerId]: {
            ok: true,
            text:
              to === "RETURNING"
                ? `Now Returning (moved to ${draftClass + 1})`
                : `Now Declared (back in ${draftClass})`,
          },
        }));
      } catch (e: any) {
        failed++;
        setOtResults(m => ({ ...m, [p.playerId]: { ok: false, text: e?.message || "Failed" } }));
      }
    }
    setOtBusy(false);
    if (changed) {
      window.dispatchEvent(new Event("rookie-draft:players-changed"));
      onDone?.();
      await Promise.all([loadDecided(), load()]);
    }
    if (!failed) {
      setOtOpen(false);
      setDecidedMsg({
        type: "ok",
        text: `${changed} player${changed === 1 ? "" : "s"} overturned to ${to === "RETURNING" ? "Returning" : "Declared"}.`,
      });
    }
  }
  async function loadPrio() {
    try {
      const j = await fetch("/api/draft-declarations/priority-sources", { cache: "no-store" }).then(r => r.json());
      if (Array.isArray(j?.sources)) setPrio(j.sources);
    } catch {}
  }
  async function prioAction(body: any, busyKey: string) {
    setPrioBusy(busyKey);
    setPrioMsg(null);
    try {
      const r = await fetch("/api/draft-declarations/priority-sources", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...body, draftClass }),
        }),
        j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Request failed");
      if (Array.isArray(j.sources)) setPrio(j.sources);
      if (body.action === "add") setPrioInput("");
      if (body.action === "test") {
        const rep = j.report || {};
        setPrioMsg({
          id: body.id,
          text: !rep.ok
            ? "Couldn't read it: " + (rep.error || "unknown error")
            : `Read ${rep.posts} recent post${rep.posts === 1 ? "" : "s"}${rep.reader ? " via " + rep.reader : ""}. ` +
              (j.found?.length
                ? "Found: " +
                  j.found
                    .map(
                      (f: any) =>
                        f.name +
                        " → " +
                        (f.decision === "RETURNING" ? "Returning" : "Declared") +
                        (f.confidence === "Low" ? " (unsure)" : ""),
                    )
                    .join("; ")
                : "No declare/return news about your undecided players right now."),
        });
      }
    } catch (e: any) {
      setPrioMsg({ id: body.id || "add", text: e?.message || "Request failed" });
    } finally {
      setPrioBusy("");
    }
  }
  // Search back: walk one week at a time from today back to the chosen date, collecting decisions for the review table.
  async function searchBack(src: any) {
    const start = backFrom || `${draftClass - 1}-11-01`,
      startTs = Date.parse(start + "T00:00:00Z");
    if (!Number.isFinite(startTs)) return;
    const windows: { from: string; to: string }[] = [];
    for (let end = Date.now(); end > startTs; end -= 7 * 86400000) {
      const from = Math.max(startTs, end - 7 * 86400000);
      windows.push({ from: new Date(from).toISOString().slice(0, 10), to: new Date(end).toISOString().slice(0, 10) });
    }
    setPrioBusy("back:" + src.id);
    setPrioMsg(null);
    const found = new Map<number, any>(),
      notOnList = new Set<string>();
    let posts = 0,
      err = "";
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      setBackProg({ id: src.id, text: `Searching ${w.from} → ${w.to} (${i + 1} of ${windows.length})…` });
      try {
        const r = await fetch("/api/draft-declarations/priority-sources", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "searchback", id: src.id, draftClass, ...w }),
          }),
          j = await r.json().catch(() => ({}));
        if (!r.ok) {
          err =
            r.status === 429
              ? "The search service refused (quota or rate limit): " + (j.error || "")
              : j.error || "Search failed";
          break;
        }
        posts += Number(j.found || 0);
        for (const n of j.notOnList || []) notOnList.add(n);
        for (const x of j.results || []) if (!found.has(Number(x.playerId))) found.set(Number(x.playerId), x);
      } catch (e: any) {
        err = e?.message || "Network error";
        break;
      }
      if (i + 1 < windows.length) await new Promise(r => setTimeout(r, 2500));
    }
    setBackProg(null);
    setPrioBusy("");
    const list = [...found.values()];
    if (!list.length) {
      setPrioMsg({
        id: src.id,
        text:
          (err ? err + " " : "") +
          (posts
            ? `Found ${posts} announcement${posts === 1 ? "" : "s"}, none about your undecided players.`
            : err
              ? ""
              : "No declare/return announcements found in that range.") +
          (notOnList.size ? " Not on your list: " + [...notOnList].slice(0, 8).join("; ") + "." : ""),
      });
      return;
    }
    setRows(
      list.map((x: any) => ({
        playerId: Number(x.playerId),
        name: x.name,
        position: x.position,
        college: x.college || "",
        assessment: x.decision,
        confidence: x.confidence,
        summary: x.summary,
        evidence: x.evidence || [],
        call: x.confidence === "High" || x.confidence === "Medium" ? x.decision : "SKIP",
      })),
    );
    setScanNotes([
      `Search back on ${src.label} from ${start}: ${posts} announcement${posts === 1 ? "" : "s"} found, ${list.length} about your undecided players.` +
        (err ? " Stopped early: " + err : "") +
        (notOnList.size ? " Not on your list: " + [...notOnList].slice(0, 10).join("; ") + "." : ""),
    ]);
    setShowUndecided(false);
    setReviewKind("scan");
    setFromOvernight(false);
    setMode("scan");
    setPhase("review");
    setError("");
  }
  async function saveTracker() {
    setTrackerSaving(true);
    setTrackerErr("");
    try {
      const r = await fetch("/api/draft-declarations/tracker", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ draftClass, url: trackerDraft }),
        }),
        j = await r.json();
      if (!r.ok) throw new Error(j.error || "Could not save the link.");
      setTracker(j.url || "");
      setTrackerEdit(false);
    } catch (e: any) {
      setTrackerErr(e?.message || "Could not save the link.");
    } finally {
      setTrackerSaving(false);
    }
  }

  // Overnight check (Dec 1 – Jan 31): findings wait here until reviewed; nothing is applied automatically.
  async function loadOvernight() {
    try {
      const j = await fetch(`/api/draft-declarations/overnight?draftClass=${draftClass}`, { cache: "no-store" }).then(
        r => r.json(),
      );
      if (Array.isArray(j?.pending)) {
        const o = {
          pending: j.pending,
          lastRun: j.lastRun || null,
          inWindow: !!j.inWindow,
          feed: j.feed || undefined,
          light: j.light || null,
        };
        setOvernight(o);
        return o;
      }
    } catch {}
    return null;
  }
  async function runOvernightNow() {
    setRunningNow(true);
    setOvernightMsg("");
    try {
      const r = await fetch("/api/draft-declarations/overnight", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "run" }),
        }),
        j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || j.detail || "Check failed");
      const st = j.state || {};
      setOvernightMsg(
        "Check finished: " +
          (st.newFindings || 0) +
          " new finding" +
          (st.newFindings === 1 ? "" : "s") +
          (j.chained ? ". More players are being searched in the background; reopen in a few minutes." : "."),
      );
      await loadOvernight();
    } catch (e: any) {
      setOvernightMsg(e?.message || "Check failed");
    } finally {
      setRunningNow(false);
    }
  }
  // Decision Timeline: every decision by date, newest first, with everything since the last visit marked New.
  async function openTimeline(seenAt: string | null = overnight?.feed?.seenAt || null) {
    setTimelineSeen(seenAt);
    setTimelineFilter("ALL");
    setMode("timeline");
    setDecidedMsg(null);
    await loadDecided();
    await fetch("/api/draft-declarations/overnight", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "seen", draftClass }),
    }).catch(() => {});
    window.dispatchEvent(new Event("rookie-draft:declarations-reviewed"));
    void loadOvernight();
  }
  function reviewOvernight(src: typeof overnight = overnight) {
    const list = src?.pending || [];
    if (!list.length) return;
    cancel.current = true;
    setRows(
      list.map((p: any) => ({
        playerId: Number(p.playerId),
        name: p.name,
        position: p.position,
        college: p.college || "",
        assessment: p.decision,
        confidence: p.confidence || "None",
        summary: p.summary || "",
        evidence: Array.isArray(p.evidence) ? p.evidence : [],
        call: p.confidence === "High" || p.confidence === "Medium" ? p.decision : "SKIP",
      })),
    );
    setScanNotes([
      "Found by the Automatic Search" +
        (src?.lastRun?.finishedAt
          ? " (last run " +
            new Date(src.lastRun.finishedAt).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            }) +
            ")"
          : "") +
        ". Apply the ones you agree with; when you're done, everything here is cleared from this list, and the same call won't come back.",
    ]);
    setShowUndecided(false);
    setReviewKind("scan");
    setFromOvernight(true);
    setMode("scan");
    setPhase("review");
    setError("");
  }
  async function markOvernightReviewed(ids: number[]) {
    if (!ids.length) return;
    await fetch("/api/draft-declarations/overnight", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "reviewed", draftClass, playerIds: ids }),
    }).catch(() => {});
    window.dispatchEvent(new Event("rookie-draft:declarations-reviewed"));
    await loadOvernight();
  }

  async function load() {
    setBusy(true);
    setError("");
    try {
      const [p, t, a, w] = await Promise.all([
        fetch("/api/players", { cache: "no-store" }).then(r => r.json()),
        fetch("/api/workflow-tags?tag=DECLARES", { cache: "no-store" }).then(r => r.json()),
        fetch("/api/workflow-tags?tag=ALL_STAR", { cache: "no-store" })
          .then(r => r.json())
          .catch(() => []),
        fetch("/api/workflow-tags?tag=" + WATCH_TAG, { cache: "no-store" })
          .then(r => r.json())
          .catch(() => []),
      ]);
      setWatching(new Set((Array.isArray(w) ? w : []).map((x: any) => String(x.playerId))));
      setPlayers(Array.isArray(p) ? p : []);
      /* an accepted all-star invite counts as declared */ setDeclared(
        new Set([...(Array.isArray(t) ? t : []), ...(Array.isArray(a) ? a : [])].map((x: any) => String(x.playerId))),
      );
    } catch {
      setError("Could not load players from the cloud database.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (open) {
      cancel.current = true;
      setMode("home");
      setSearch("");
      setUndecidedPos("ALL");
      setUndecidedSort("SCOUT");
      setScope("ALL");
      setPhase("intro");
      setRows([]);
      setScanNotes([]);
      setShowUndecided(false);
      setEntries([{ playerId: "", decision: "DECLARED", source: "" }]);
      setError("");
      setTrackerEdit(false);
      setTrackerErr("");
      setDecidedSearch("");
      setDecidedTab("DECLARED");
      setOtOpen(false);
      setDecidedMsg(null);
      setFromOvernight(false);
      setRecheck(false);
      setApplied(null);
      setOvernightMsg("");
      void load();
      void loadTracker();
      void loadPrio();
      // Opened from the Command Center: jump straight to the section that was clicked.
      void loadOvernight().then(o => {
        if (startAt === "timeline") void openTimeline(o?.feed?.seenAt || null);
        else if (startAt === "review" && o?.pending?.length) reviewOvernight(o);
        else if (startAt === "decided" || startAt === "returning") {
          setDecidedTab(startAt === "returning" ? "RETURNING" : "DECLARED");
          setMode("decided");
          void loadDecided();
        } else if (startAt === "undecided") setMode("undecided");
      });
    } else cancel.current = true;
  }, [open, draftClass]);

  const current = useMemo(() => players.filter(p => p.draft_class === draftClass), [players, draftClass]);
  const stillWatching = useStillWatching(draftClass, open);
  // Anyone without a final decision: undecided, plus Returning, still watching (who can still be declared or moved).
  const openPlayers = useMemo(() => current.filter(p => !declared.has(String(p.id))), [current, declared]);
  const watchingCount = stillWatching.players.length;
  // "Move now" and "Undo Returning" change who is undecided.
  useEffect(() => {
    if (!open || mode !== "watching") return;
    const h = () => void load();
    window.addEventListener("rookie-draft:players-changed", h);
    return () => window.removeEventListener("rookie-draft:players-changed", h);
  }, [open, mode]);
  const undecidedAll = useMemo(
    () =>
      current
        .filter(p => !declared.has(String(p.id)) && !watching.has(String(p.id)))
        .sort((a, b) => a.position.localeCompare(b.position) || a.name.localeCompare(b.name)),
    [current, declared, watching],
  );
  const undecided = useMemo(
    () =>
      undecidedAll
        .filter(
          p =>
            (undecidedPos === "ALL" || p.position === undecidedPos) &&
            (!search.trim() || norm(p.name + " " + (p.college || "") + " " + p.position).includes(norm(search))),
        )
        .sort(undecidedSort === "AZ" ? (a, b) => a.name.localeCompare(b.name) : byScoutOrder),
    [undecidedAll, search, undecidedPos, undecidedSort],
  );
  const positions = useMemo(() => Array.from(new Set(undecidedAll.map(p => p.position))).sort(), [undecidedAll]);
  const scanTargets = useMemo(
    () => undecidedAll.filter(p => scope === "ALL" || p.position === scope),
    [undecidedAll, scope],
  );

  function toRow(p: Player, extra: Partial<Row>): Row {
    return {
      playerId: Number(p.id),
      name: p.name,
      position: p.position,
      college: p.college || "",
      assessment: "UNDECIDED",
      confidence: "None",
      summary: "",
      evidence: [],
      call: "SKIP",
      ...extra,
    };
  }

  async function runScan() {
    const targets = scanTargets;
    if (!targets.length) return;
    cancel.current = false;
    setError("");
    setScanNotes([]);
    setRows([]);
    setPhase("running");
    setStartedAt(Date.now());
    setStage("tracker");
    setProgress({ done: 0, total: targets.length });
    const run = ++runId.current,
      stopped = () => cancel.current || runId.current !== run;
    const out = new Map<number, any>(),
      notes: string[] = [],
      failures = new Map<string, string[]>();
    // Step 1: the master underclassmen tracker, read directly (no AI, fast).
    try {
      const r = await fetch("/api/draft-declarations/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phase: "tracker", draftClass, playerIds: targets.map(p => p.id) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok)
        notes.push(
          "Underclassmen tracker check failed (" +
            (j.error || "HTTP " + r.status) +
            "), so every player was searched on the web instead.",
        );
      else {
        const t = j.tracker || {};
        for (const x of j.results || []) out.set(Number(x.playerId), x); // tracker + "check these sources first" findings
        const pr = j.priority;
        if (pr?.sources?.length)
          notes.push(
            "Your priority sources: read " +
              pr.sources.filter((x: any) => x.ok).length +
              " of " +
              pr.sources.length +
              ", " +
              (pr.matched || 0) +
              " decision" +
              (pr.matched === 1 ? "" : "s") +
              " found." +
              (pr.sources.some((x: any) => !x.ok)
                ? " Couldn't read: " +
                  pr.sources
                    .filter((x: any) => !x.ok)
                    .map((x: any) => x.label)
                    .join(", ") +
                  "."
                : ""),
          );
        if (!t.ok)
          notes.push(
            "Underclassmen tracker could not be read (" +
              (t.error || "unknown reason") +
              "), so every player was searched on the web instead.",
          );
        else {
          notes.push(
            "Tracker read: " +
              t.count +
              " players listed, " +
              (t.matched || 0) +
              " matched your undecided " +
              draftClass +
              " players." +
              ((t.unmatched || []).length
                ? " Not in your list: " +
                  t.unmatched.slice(0, 8).join("; ") +
                  (t.unmatched.length > 8 ? " and " + (t.unmatched.length - 8) + " more" : "") +
                  "."
                : ""),
          );
        }
      }
    } catch {
      notes.push("Underclassmen tracker check hit a network error, so every player was searched on the web instead.");
    }
    if (stopped()) return;
    // Step 2: only players the tracker did not cover get a free news search (headlines from the trusted outlets).
    const rest = targets.filter(p => !out.has(Number(p.id)));
    setStage("search");
    setProgress({ done: 0, total: rest.length });
    setStartedAt(Date.now());
    const batches: Player[][] = [];
    for (let i = 0; i < rest.length; i += BATCH) batches.push(rest.slice(i, i + BATCH));
    let next = 0,
      fatal = "";
    async function worker() {
      while (!stopped() && !fatal) {
        const mine = next++;
        if (mine >= batches.length) return;
        const b = batches[mine],
          began = Date.now();
        try {
          let r = await fetch("/api/draft-declarations/scan", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ playerIds: b.map(p => p.id) }),
          });
          if (r.status === 429 && !stopped()) {
            setRateWait(true);
            await new Promise(res => setTimeout(res, RATE_WAIT_MS));
            setRateWait(false);
            if (stopped()) return;
            r = await fetch("/api/draft-declarations/scan", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ playerIds: b.map(p => p.id) }),
            });
          }
          const j = await r.json().catch(() => null);
          if (r.status === 503) {
            fatal = (j && j.error) || "Scanning is not configured.";
            return;
          }
          if (!r.ok || !j) {
            const why =
              r.status === 429
                ? "the search service is rate limiting requests"
                : (j && j.error) || (r.status === 504 ? "the search timed out" : "HTTP " + r.status);
            failures.set(why, [...(failures.get(why) || []), ...b.map(p => p.name)]);
          } else for (const x of j.results || []) out.set(Number(x.playerId), x);
        } catch {
          const why = "network error";
          failures.set(why, [...(failures.get(why) || []), ...b.map(p => p.name)]);
        }
        setProgress(pr => ({ ...pr, done: Math.min(pr.total, pr.done + b.length) }));
        // Stay under the search service's per-minute limit: one request at a time, spaced out.
        const wait = MIN_GAP_MS - (Date.now() - began);
        if (wait > 0 && next < batches.length && !stopped()) await new Promise(res => setTimeout(res, wait));
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (stopped()) return;
    if (fatal && !out.size) {
      setError(fatal);
      setPhase("intro");
      return;
    }
    if (fatal) notes.push("Web search was skipped: " + fatal);
    for (const [why, names] of failures)
      notes.push(
        names.length +
          " player" +
          (names.length === 1 ? "" : "s") +
          " not searched (" +
          why +
          "): " +
          names.slice(0, 6).join(", ") +
          (names.length > 6 ? " and " + (names.length - 6) + " more" : "") +
          ". Run the scan again to retry just the undecided players.",
      );
    const built: Row[] = targets
      .filter(p => out.has(Number(p.id)))
      .map(p => {
        const x = out.get(Number(p.id));
        const sure = x.decision !== "UNDECIDED" && (x.confidence === "High" || x.confidence === "Medium");
        return toRow(p, {
          assessment: x.decision,
          confidence: x.confidence,
          summary: x.summary || "",
          evidence: x.evidence || [],
          call: sure ? x.decision : "SKIP",
        });
      });
    setScanNotes(notes);
    setRows(built);
    setReviewKind("scan");
    setPhase("review");
  }

  // Re-check everyone marked Returning: has anyone since declared? Same sources as a scan, same review table, nothing saved until approved.
  async function runRecheck() {
    const run = ++runId.current,
      stopped = () => cancel.current || runId.current !== run;
    cancel.current = false;
    setRecheck(true);
    setFromOvernight(false);
    setMode("scan");
    setError("");
    setScanNotes([]);
    setRows([]);
    setShowUndecided(false);
    setDecidedMsg(null);
    setPhase("running");
    setStage("tracker");
    setProgress({ done: 0, total: 0 });
    setStartedAt(Date.now());
    const get = async (qs: string) => {
      const r = await fetch(`/api/draft-declarations/recheck?draftClass=${draftClass}${qs}`, { cache: "no-store" }),
        j = await r.json().catch(() => null);
      if (!r.ok || !j)
        throw Object.assign(new Error(j?.error || (r.status === 504 ? "the search timed out" : "HTTP " + r.status)), {
          status: r.status,
        });
      return j;
    };
    const notes: string[] = [],
      out = new Map<number, any>(),
      failures = new Map<string, string[]>();
    let list: { id: number; name: string; position: string; college: string }[] = [];
    try {
      list = (await get("")).players || [];
    } catch (e: any) {
      if (!stopped()) {
        setError("Could not load the returning players: " + (e?.message || "failed"));
        setPhase("review");
      }
      return;
    }
    if (stopped()) return;
    if (list.length) {
      try {
        const j = await get("&step=sources"),
          bad = (j.priority?.sources || []).filter((x: any) => !x.ok);
        for (const x of j.results || []) out.set(Number(x.playerId), x);
        if (!j.tracker?.ok)
          notes.push("The underclassmen tracker could not be read (" + (j.tracker?.error || "unknown reason") + ").");
        if (bad.length) notes.push("Couldn't read: " + bad.map((x: any) => x.label).join(", ") + ".");
      } catch (e: any) {
        notes.push(
          "The tracker and your priority sources could not be checked (" +
            (e?.message || "failed") +
            "), so this is news only.",
        );
      }
      if (stopped()) return;
      const rest = list.filter(p => !out.has(p.id));
      setStage("search");
      setProgress({ done: 0, total: rest.length });
      setStartedAt(Date.now());
      for (let i = 0; i < rest.length; i += BATCH) {
        const b = rest.slice(i, i + BATCH),
          began = Date.now(),
          qs = "&step=news&ids=" + b.map(p => p.id).join(",");
        try {
          let j: any;
          try {
            j = await get(qs);
          } catch (e: any) {
            if (e?.status !== 429 || stopped()) throw e;
            setRateWait(true);
            await new Promise(r => setTimeout(r, RATE_WAIT_MS));
            setRateWait(false);
            if (stopped()) return;
            j = await get(qs);
          }
          for (const x of j.results || []) out.set(Number(x.playerId), x);
        } catch (e: any) {
          const why =
            e?.status === 429 ? "the search service is rate limiting requests" : e?.message || "network error";
          failures.set(why, [...(failures.get(why) || []), ...b.map(p => p.name)]);
        }
        if (stopped()) return;
        setProgress(pr => ({ ...pr, done: Math.min(pr.total, pr.done + b.length) }));
        const wait = MIN_GAP_MS - (Date.now() - began);
        if (wait > 0 && i + BATCH < rest.length) await new Promise(r => setTimeout(r, wait));
        if (stopped()) return;
      }
    }
    for (const [why, names] of failures)
      notes.push(
        names.length +
          " player" +
          (names.length === 1 ? "" : "s") +
          " not searched (" +
          why +
          "): " +
          names.slice(0, 6).join(", ") +
          (names.length > 6 ? " and " + (names.length - 6) + " more" : "") +
          ". Run the re-check again to retry.",
      );
    setRows(
      list
        .filter(p => out.has(p.id))
        .map(p => {
          const x = out.get(p.id),
            sure = x.decision === "DECLARED" && (x.confidence === "High" || x.confidence === "Medium");
          return {
            playerId: p.id,
            name: p.name,
            position: p.position,
            college: p.college || "",
            assessment: x.decision,
            confidence: x.confidence,
            summary: x.summary || "",
            evidence: x.evidence || [],
            call: sure ? "DECLARED" : "SKIP",
          } as Row;
        }),
    );
    if (list.length && !out.size)
      setError(
        "None of the " +
          list.length +
          " returning players could be checked, so this is not a result. Try again in a few minutes.",
      );
    setScanNotes(notes);
    setReviewKind("scan");
    setPhase("review");
  }
  function backToReturning() {
    cancel.current = true;
    setRecheck(false);
    setPhase("intro");
    setRows([]);
    setError("");
    setDecidedSearch("");
    setDecidedTab("RETURNING");
    setMode("decided");
    void loadDecided();
  }

  function buildManualReview() {
    const list: Row[] = [];
    for (const e of entries) {
      const p = current.find(x => String(x.id) === e.playerId);
      if (!p || list.some(r => r.playerId === Number(p.id))) continue;
      const s = e.source.trim();
      list.push(
        toRow(p, {
          assessment: e.decision === "WATCHING" ? "RETURNING" : e.decision,
          confidence: "Manual",
          summary: "Entered by you.",
          call: e.decision,
          source: s,
          evidence: s
            ? [
                {
                  outlet: isUrl(s) ? "Your source" : "Your note",
                  url: isUrl(s) ? (/^https?:/i.test(s) ? s : "https://" + s) : "",
                  headline: isUrl(s) ? "" : s,
                  date: "",
                  claim: "",
                  kind: "manual",
                  grounded: true,
                },
              ]
            : [],
        }),
      );
    }
    if (!list.length) {
      setError("Choose at least one player.");
      return;
    }
    setError("");
    setRows(list);
    setReviewKind("manual");
    setMode("manual");
    setPhase("review");
  }

  function setCall(id: number, call: Call) {
    setRows(rs => rs.map(r => (r.playerId === id ? { ...r, call, state: undefined, message: undefined } : r)));
  }
  const pending = rows.filter(r => r.call !== "SKIP" && r.state !== "ok");
  const nDecl = pending.filter(r => r.call === "DECLARED").length,
    nRet = pending.filter(r => r.call === "RETURNING").length,
    nWatch = pending.filter(r => r.call === "WATCHING").length;

  function saveSources(r: Row, decision: "DECLARED" | "RETURNING") {
    const sources = r.evidence
      .filter(e => e.url)
      .map(e => ({ outlet: e.outlet, url: e.url, headline: e.headline || "" }));
    if (!sources.length) return Promise.resolve();
    return fetch("/api/draft-declarations/decision-sources", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: r.playerId, draftClass, decision, sources }),
    }).catch(() => {});
  }

  async function applyAll() {
    setApplying(true);
    setError("");
    let any = false,
      movedTo: number | null = null;
    const done: string[] = [],
      failed: string[] = [];
    const failedIds = new Set<number>();
    for (const r of rows) {
      if (r.call === "SKIP" || r.state === "ok") continue;
      try {
        if (recheck) {
          // Returning -> Declared: back into this class with his scouting report, and the sources saved with the decision.
          const res = await fetch("/api/draft-declarations/overturn", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              playerId: r.playerId,
              draftClass,
              to: "DECLARED",
              sources: r.evidence
                .filter(e => e.url)
                .map(e => ({ outlet: e.outlet, url: e.url, headline: e.headline || "" })),
            }),
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(j.error || "Could not change the decision");
          setRows(rs =>
            rs.map(x =>
              x.playerId === r.playerId ? { ...x, state: "ok", message: `Declared · back in ${draftClass}` } : x,
            ),
          );
        } else if (r.call === "DECLARED") {
          const src =
            r.evidence
              .map(e => e.outlet)
              .filter((v, i, a) => a.indexOf(v) === i)
              .join(", ") ||
            r.source ||
            "";
          const res = await fetch("/api/workflow-tags", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              playerId: r.playerId,
              tag: "DECLARES",
              detail: ("Yes" + (src ? " · " + src : "") + " · " + new Date().toISOString().slice(0, 10)).slice(0, 300),
            }),
          });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not save status");
          void saveSources(r, "DECLARED");
          setRows(rs =>
            rs.map(x => (x.playerId === r.playerId ? { ...x, state: "ok", message: "Saved as Declared" } : x)),
          );
        } else if (r.call === "WATCHING") {
          const src = [...new Set(r.evidence.map(e => e.outlet))].join(", ") || r.source || "";
          const res = await fetch("/api/workflow-tags", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              playerId: r.playerId,
              tag: WATCH_TAG,
              detail: ((src ? src + " · " : "") + new Date().toISOString().slice(0, 10)).slice(0, 300),
            }),
          });
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Could not save status");
          void saveSources(r, "RETURNING");
          setRows(rs =>
            rs.map(x =>
              x.playerId === r.playerId
                ? { ...x, state: "ok", message: `Returning, still watching · moves to ${draftClass + 1} on February 1` }
                : x,
            ),
          );
        } else {
          const res = await fetch("/api/returning-player", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ playerId: r.playerId, fromDraftClass: draftClass }),
          });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error || j.detail || "Returning-player move failed");
          void saveSources(r, "RETURNING");
          movedTo = Number(j.toDraftClass) || draftClass + 1;
          setRows(rs =>
            rs.map(x =>
              x.playerId === r.playerId
                ? {
                    ...x,
                    state: "ok",
                    message: `Moved to ${j.toDraftClass} · ${j.hiddenFilmGrades || 0} film grade${j.hiddenFilmGrades === 1 ? "" : "s"} archived behind the prior-year toggle · ${j.preservedScoutingNotes || 0} scouting note${j.preservedScoutingNotes === 1 ? "" : "s"} kept`,
                  }
                : x,
            ),
          );
        }
        any = true;
        done.push(
          `${r.name} ` +
            (recheck
              ? `marked declared, back in ${draftClass}`
              : r.call === "DECLARED"
                ? "marked declared"
                : r.call === "WATCHING"
                  ? "marked returning, still watching"
                  : `moved to ${movedTo}`),
        );
      } catch (e: any) {
        failed.push(`${r.name}: ${e?.message || "couldn't be saved"}`);
        failedIds.add(r.playerId);
        setRows(rs =>
          rs.map(x => (x.playerId === r.playerId ? { ...x, state: "error", message: e?.message || "Failed" } : x)),
        );
      }
    }
    // Teach the scanner: remember hosts of sources you supplied manually.
    const urls = rows
      .filter(r => r.state !== "error" && r.call !== "SKIP")
      .flatMap(r => r.evidence.filter(e => e.kind === "manual" && e.url).map(e => e.url));
    if (urls.length)
      fetch("/api/draft-declarations/sources", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls }),
      }).catch(() => {});
    if (any) {
      window.dispatchEvent(new Event("rookie-draft:players-changed"));
      onDone?.();
      void load();
    }
    // Everything is saved by now; the lists behind the popup catch up on their own.
    if (fromOvernight) void markOvernightReviewed(rows.map(r => r.playerId).filter(id => !failedIds.has(id)));
    setApplying(false);
    setApplied({ done, failed, movedTo });
  }

  function home() {
    setFromOvernight(false);
    setRecheck(false);
    setMode("home");
    setPhase("intro");
    setRows([]);
    setError("");
    cancel.current = true;
  }
  if (!open) return null;
  const visibleRows = rows.filter(r => showUndecided || r.assessment !== "UNDECIDED" || r.state || r.call !== "SKIP");
  const hiddenCount = rows.length - visibleRows.length;
  const closeAll = () => {
    if (!applying) {
      cancel.current = true;
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="declarations-title"
      onMouseDown={e => e.target === e.currentTarget && closeAll()}
      className="dialog-backdrop"
    >
      <div onMouseDown={e => e.stopPropagation()} className={"dialog-panel wide " + styles.root}>
        <div className="page-head">
          <div>
            <div className="ey">GM Tools · {draftClass} class</div>
            <h2 id="declarations-title">Draft Declarations</h2>
          </div>
          <button className="small ghost" disabled={applying} onClick={closeAll}>
            Close
          </button>
        </div>
        {mode !== "home" && !applying && (
          <button className={"small ghost " + styles.gapBottom} onClick={home}>
            <ArrowLeft size={14} /> Back to options
          </button>
        )}

        {mode === "home" && (
          <>
            <div className={styles.toolbar}>
              {tracker ? (
                <a className={"button small " + styles.inline} href={tracker} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} /> {draftClass} Underclassmen Tracker
                </a>
              ) : (
                <span className="muted">No underclassmen tracker link set for the {draftClass} class.</span>
              )}
              <button
                className="small ghost"
                aria-label="Underclassmen tracker settings"
                title="Underclassmen tracker link settings"
                onClick={() => {
                  setTrackerDraft(tracker);
                  setTrackerErr("");
                  setTrackerEdit(v => !v);
                }}
              >
                <Settings size={16} />
              </button>
            </div>
            {trackerEdit && (
              <div className={"card " + styles.panel}>
                <label className={styles.field}>
                  Master underclassmen tracker link ({draftClass} class)
                  <input
                    value={trackerDraft}
                    onChange={e => setTrackerDraft(e.target.value)}
                    placeholder="https://…"
                    onKeyDown={e => {
                      if (e.key === "Enter" && !trackerSaving) void saveTracker();
                    }}
                  />
                </label>
                <p className={"muted " + styles.note}>
                  Saved per draft class, so next year you can paste a new link. Scans use this page as a starting point.
                  Leave it blank to clear.
                </p>
                {trackerErr && (
                  <div className="notice" role="alert">
                    {trackerErr}
                  </div>
                )}
                <div className={styles.row}>
                  <button className="small" disabled={trackerSaving} onClick={saveTracker}>
                    {trackerSaving ? "Saving…" : "Save link"}
                  </button>
                  <button className="small ghost" disabled={trackerSaving} onClick={() => setTrackerEdit(false)}>
                    Cancel
                  </button>
                </div>
                <div className={styles.section}>
                  <strong className={styles.cardTitle}>Check these sources first</strong>
                  <p className={"muted " + styles.note}>
                    X accounts or pages read directly in every Automatic Search (and at the start of every scan), right
                    after the tracker and before the general web search. Good for reporters who break return-to-school
                    news. Returning calls still wait for your review.
                  </p>
                  {prio.map((s: any) => (
                    <div key={s.id} className={styles.field}>
                      <div className={styles.rowWrapCenter}>
                        <a href={s.url} target="_blank" rel="noreferrer" className={styles.sourceLink}>
                          <ExternalLink size={12} />
                          {s.label}
                        </a>
                        <span className={"muted " + styles.meta}>{s.kind === "x" ? "X account" : "Web page"}</span>
                        <span className={styles.rowEnd}>
                          <button
                            className="small ghost"
                            disabled={!!prioBusy}
                            onClick={() => prioAction({ action: "test", id: s.id }, "test:" + s.id)}
                          >
                            {prioBusy === "test:" + s.id ? "Checking…" : "Test"}
                          </button>
                          <button
                            className="small ghost"
                            disabled={!!prioBusy}
                            onClick={() => {
                              void searchBack(s);
                            }}
                            title="Search older news for decisions (free)"
                          >
                            {prioBusy === "back:" + s.id ? "Searching…" : "Search back"}
                          </button>
                          <button
                            className="small ghost"
                            disabled={!!prioBusy}
                            onClick={() => prioAction({ action: "remove", id: s.id }, "rm:" + s.id)}
                          >
                            Remove
                          </button>
                        </span>
                      </div>
                      {backProg?.id === s.id && (
                        <span className={"muted " + styles.meta} role="status">
                          {backProg?.text}
                        </span>
                      )}
                      {prioMsg?.id === s.id && (
                        <span className={"muted " + styles.meta} role="status">
                          {prioMsg?.text}
                        </span>
                      )}
                    </div>
                  ))}
                  {!prio.length && <span className={"muted " + styles.meta}>None yet.</span>}
                  {!!prio.length && (
                    <label className={"muted " + styles.option}>
                      Search back to{" "}
                      <input
                        type="date"
                        value={backFrom || `${draftClass - 1}-11-01`}
                        max={new Date().toISOString().slice(0, 10)}
                        onChange={e => setBackFrom(e.target.value)}
                        className={styles.auto}
                      />{" "}
                      <span>
                        Search back checks older news headlines one week at a time (free, no Gemini quota). X posts
                        themselves can't be searched, so X accounts are covered through news coverage. Results go to the
                        review table.
                      </span>
                    </label>
                  )}
                  <div className={styles.row}>
                    <input
                      value={prioInput}
                      onChange={e => setPrioInput(e.target.value)}
                      placeholder="@handle or https://link"
                      onKeyDown={e => {
                        if (e.key === "Enter" && !prioBusy && prioInput.trim())
                          void prioAction({ action: "add", input: prioInput }, "add");
                      }}
                      className={styles.grow}
                    />
                    <button
                      className="small"
                      disabled={!!prioBusy || !prioInput.trim()}
                      onClick={() => prioAction({ action: "add", input: prioInput }, "add")}
                    >
                      {prioBusy === "add" ? "Adding…" : "Add"}
                    </button>
                  </div>
                  {prioMsg?.id === "add" && (
                    <div className="notice" role="alert">
                      {prioMsg?.text}
                    </div>
                  )}
                </div>
              </div>
            )}
            <div className={"card " + styles.panel + (overnight?.pending?.length ? " " + styles.highlight : "")}>
              <div className={styles.panelHead}>
                <strong className={styles.inline}>
                  <SearchCheck size={15} />
                  {overnight?.pending?.length
                    ? `Automatic Search: ${overnight.pending.length} finding${overnight.pending.length === 1 ? "" : "s"} need${overnight.pending.length === 1 ? "s" : ""} your review`
                    : "Automatic Search"}
                </strong>
                <div className={styles.row}>
                  {!!overnight?.pending?.length && (
                    <button className="small success" onClick={() => reviewOvernight()}>
                      Review
                    </button>
                  )}
                  <button
                    className="small ghost"
                    disabled={runningNow}
                    onClick={runOvernightNow}
                    title="Search now instead of waiting for the next one"
                  >
                    <RefreshCw size={14} /> {runningNow ? "Checking…" : "Run now"}
                  </button>
                </div>
              </div>
              <span className={"muted " + styles.meta}>
                Dec 1 – Jan 31: every ~3 hours it reads the underclassmen tracker, your priority sources and the latest
                declare / return headlines; around 3 AM it also searches the news for every undecided player. Declared
                players are saved automatically and show up in the Decision Timeline; Returning or uncertain findings
                wait here for your review.
                {overnight?.lastRun?.finishedAt
                  ? ` Last run ${new Date(overnight.lastRun.finishedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}: tracker ${overnight.lastRun.tracker?.ok ? `matched ${overnight.lastRun.tracker.matched} of ${overnight.lastRun.tracker.count}` : "unreadable"} · ${overnight.lastRun.webSearched || 0} searched ${overnight.lastRun.priority?.sources ? ` · your sources ${overnight.lastRun.priority.found} found` : ""} · ${overnight.lastRun.autoDeclared || 0} auto-declared · ${overnight.lastRun.newFindings || 0} for review.`
                  : " No run yet."}
                {overnight?.lastRun?.stopped ? " " + overnight.lastRun.stopped : ""}
                {overnight?.light?.finishedAt
                  ? ` Last quick search ${new Date(overnight.light.finishedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}: your sources ${overnight.light.priority?.found ?? 0} found${overnight.light.priority?.failed?.length ? " (couldn't read " + overnight.light.priority.failed.join(", ") + ")" : ""}.`
                  : ""}
              </span>
              {!!overnight?.lastRun?.errors?.length && (
                <span className={"muted " + styles.meta}>
                  <AlertTriangle size={12} /> {overnight.lastRun.errors.slice(0, 3).join(" · ")}
                </span>
              )}
              {overnightMsg && (
                <span className={"muted " + styles.meta} role="status">
                  {overnightMsg}
                </span>
              )}
            </div>
            <div className={"grid " + styles.tiles}>
              <button
                className={"card " + styles.tile + (overnight?.feed?.newSince ? " " + styles.highlight : "")}
                onClick={() => {
                  void openTimeline();
                }}
              >
                <CalendarClock size={18} />
                <h3>Decision Timeline</h3>
                <p className="muted">
                  {overnight?.feed?.newSince ? (
                    <strong className={styles.good}>{overnight.feed.newSince} new since your last check</strong>
                  ) : (
                    "Every decision by date, newest first."
                  )}
                </p>
              </button>
              <button className={"card " + styles.tile} onClick={() => setMode("scan")}>
                <Search size={18} />
                <h3>Scan for draft decisions</h3>
                <p className="muted">Search trusted sources now and review what it finds.</p>
              </button>
              <button className={"card " + styles.tile} onClick={() => setMode("manual")}>
                <ClipboardList size={18} />
                <h3>Manual Draft Declaration</h3>
                <p className="muted">
                  Mark players Declared or Returning (moves him to {draftClass + 1}); sources teach future scans.
                </p>
              </button>
              <button
                className={"card " + styles.tile}
                onClick={() => {
                  setSearch("");
                  setMode("undecided");
                }}
              >
                <Users size={18} />
                <h3>View Undecided Players</h3>
                <p className="muted">
                  {busy
                    ? "Loading…"
                    : `${undecidedAll.length} undecided · ${declared.size ? current.length - openPlayers.length : 0} declared`}
                </p>
              </button>
              <button
                className={"card " + styles.tile}
                onClick={() => {
                  setDecidedSearch("");
                  setDecidedTab("DECLARED");
                  setOtOpen(false);
                  setDecidedMsg(null);
                  setMode("decided");
                  void loadDecided();
                }}
              >
                <UserCheck size={18} />
                <h3>View Decided Players</h3>
                <p className="muted">Everyone declared or returning; overturn a call.</p>
              </button>
              <button className={"card " + styles.tile} onClick={() => setMode("watching")}>
                <Eye size={18} />
                <h3>Returning, still watching</h3>
                <p className="muted">
                  {watchingCount} in {draftClass}, moving to {draftClass + 1} on February 1.
                </p>
              </button>
              <button
                className={"card " + styles.tile}
                onClick={() => {
                  void runRecheck();
                }}
              >
                <UserSearch size={18} />
                <h3>Re-check Returning Players</h3>
                <p className="muted">See if anyone changed his mind and is now declaring.</p>
              </button>
            </div>
            <p className={"muted " + styles.noteBelow}>
              Declared saves the status only. Returning moves the player and his scouting report to {draftClass + 1}, so
              it always waits for your approval.
            </p>
          </>
        )}

        {mode === "timeline" &&
          (() => {
            const items = [
              ...decided.declared.map((d: any) => ({
                ...d,
                decision: "DECLARED",
                at: String(d.decidedAt || d.updatedAt || ""),
                allStar:
                  Array.isArray(d.notes) &&
                  d.notes.length > 0 &&
                  d.notes.every((n: string) => /^All-Star invite/.test(n)),
                auto: /overnight check|automatic search/i.test(d.note || ""),
              })),
              ...decided.returning.map((r: any) => ({
                ...r,
                decision: "RETURNING",
                at: String(r.movedAt || ""),
                allStar: false,
                auto: false,
              })),
            ]
              .filter(x => x.at)
              .map(x => ({ ...x, ts: Date.parse(x.at.includes("T") ? x.at : x.at.replace(" ", "T") + "Z") }))
              .filter(
                x =>
                  timelineFilter === "ALL" ||
                  (timelineFilter === "AUTO" ? x.auto || x.allStar : x.decision === timelineFilter),
              )
              .sort((a, b) => b.ts - a.ts);
            const seenTs = timelineSeen ? Date.parse(timelineSeen) : 0,
              newCount = items.filter(x => x.ts > seenTs).length;
            const days: { label: string; list: any[] }[] = [];
            for (const x of items) {
              const label = new Date(x.ts).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
              const last = days[days.length - 1];
              if (last && last.label === label) last.list.push(x);
              else days.push({ label, list: [x] });
            }
            let dividerShown = false;
            return (
              <>
                <h3>
                  Decision Timeline{" "}
                  <span className="muted">
                    · {draftClass} class
                    {timelineSeen
                      ? ` · ${newCount} new since ${new Date(timelineSeen).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                      : ""}
                  </span>
                </h3>
                <div className={styles.filters}>
                  {(
                    [
                      ["ALL", "All"],
                      ["DECLARED", "Declared"],
                      ["RETURNING", "Returning"],
                      ["AUTO", "Found automatically"],
                    ] as const
                  ).map(([k, l]) => (
                    <button
                      key={k}
                      className={"small" + (timelineFilter === k ? "" : " ghost")}
                      onClick={() => setTimelineFilter(k)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {decidedBusy && <p className="muted">Loading…</p>}
                {!decidedBusy && !items.length && <p className="muted">No decisions recorded yet.</p>}
                <div className={styles.timeline}>
                  {days.map(d => (
                    <div key={d.label} className={styles.day}>
                      <div className={"ey " + styles.dayHead}>{d.label}</div>
                      {d.list.map((x: any) => {
                        const isNew = x.ts > seenTs;
                        const divider = !isNew && !dividerShown && timelineSeen && newCount > 0;
                        if (divider) dividerShown = true;
                        return (
                          <div key={x.decision + x.playerId}>
                            {divider && (
                              <div className={"muted " + styles.lastVisit}>
                                Your last check · everything above is new
                              </div>
                            )}
                            <div
                              className={"card " + styles.entry + (isNew && timelineSeen ? " " + styles.highlight : "")}
                            >
                              {x.headshotUrl ? (
                                <img
                                  src={x.headshotUrl}
                                  alt=""
                                  width={36}
                                  height={36}
                                  onError={e => {
                                    (e.currentTarget as HTMLImageElement).style.visibility = "hidden";
                                  }}
                                  className={styles.photo}
                                />
                              ) : (
                                <div className={styles.photoBlank} />
                              )}
                              <div className={styles.body}>
                                <div className={styles.entryHead}>
                                  <strong>{x.name}</strong>
                                  <span className="muted">
                                    {x.position} · {x.college}
                                  </span>
                                  <span
                                    className={
                                      styles.tag +
                                      " " +
                                      (x.decision === "DECLARED" ? styles.tagDeclared : styles.tagReturning)
                                    }
                                  >
                                    {x.allStar ? "All-Star invite" : LABEL[x.decision]}
                                  </span>
                                  {x.auto && (
                                    <span title="Saved by the Automatic Search" className={styles.tag}>
                                      <SearchCheck size={10} /> Automatic
                                    </span>
                                  )}
                                  {isNew && timelineSeen && <span className={styles.newTag}>NEW</span>}
                                  <span className={"muted " + styles.metaEnd}>
                                    {new Date(x.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                                  </span>
                                </div>
                                {x.note && <div className={"muted " + styles.metaClose}>{x.note}</div>}
                                {!!x.sources?.length && (
                                  <div className={styles.sources}>
                                    {x.sources.slice(0, 4).map((src: any, i: number) => (
                                      <a
                                        key={i}
                                        href={src.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className={styles.link}
                                      >
                                        <ExternalLink size={11} />
                                        {src.outlet || "Source"}
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <p className={"muted " + styles.meta}>Wrong call? Use View Decided Players to overturn it.</p>
              </>
            );
          })()}

        {mode === "watching" && (
          <>
            <h3>
              Returning, still watching <span className="muted">· {stillWatching.players.length}</span>
            </h3>
            <p className="muted">
              Going back to school, but still in your {draftClass} class. Each one moves to {draftClass + 1} on February
              1, or once his team&apos;s games are out of In Progress and Need to Grade.
            </p>
            {stillWatching.failed ? (
              <div className="notice" role="alert">
                Couldn&apos;t load this list. Close and reopen to try again.
              </div>
            ) : stillWatching.players.length ? (
              <StillWatchingList players={stillWatching.players} />
            ) : (
              stillWatching.loaded && <p className="muted">Nobody is on this list.</p>
            )}
          </>
        )}

        {mode === "undecided" && (
          <>
            <h3>
              Undecided players <span className="muted">· {undecided.length}</span>
            </h3>
            <p className="muted">{draftClass} players with no recorded decision.</p>
            <div className={styles.sortRow} role="group" aria-label="Sort players">
              <span className={"muted " + styles.meta}>Sort</span>
              {(
                [
                  ["SCOUT", "Players to Scout order"],
                  ["AZ", "A–Z"],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={undecidedSort === k}
                  className={"small" + (undecidedSort === k ? "" : " ghost")}
                  onClick={() => setUndecidedSort(k)}
                >
                  {l}
                </button>
              ))}
            </div>
            <div className={styles.undecidedControls}>
              <div className={styles.posFilter} role="group" aria-label="Filter by position">
                {["ALL", ...POSITIONS].map(pos => (
                  <button
                    key={pos}
                    type="button"
                    aria-pressed={undecidedPos === pos}
                    data-pos={pos}
                    className={"small" + (undecidedPos === pos ? "" : " ghost")}
                    onClick={() => setUndecidedPos(pos)}
                  >
                    {pos === "ALL" ? "All" : pos}{" "}
                    <span className={styles.posCount}>
                      {pos === "ALL" ? undecidedAll.length : undecidedAll.filter(p => p.position === pos).length}
                    </span>
                  </button>
                ))}
              </div>
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search player, position, or college…"
              />
            </div>
            <div className={styles.undecidedList}>
              {undecided.map(p => (
                <div key={p.id} className={"card " + styles.undecided} style={schoolStyle(p.college)}>
                  <PlayerImage player={p} className={styles.undecidedPhoto} initialsClassName={styles.undecidedPhoto} />
                  <div className={styles.undecidedWho}>
                    <strong>{p.name}</strong>
                    <div className={styles.meta}>
                      {p.position} · {p.college || "College not set"}
                    </div>
                  </div>
                  <button
                    className={"small " + styles.recordButton}
                    onClick={() => {
                      setEntries([{ playerId: String(p.id), decision: "DECLARED", source: "" }]);
                      setMode("manual");
                      setPhase("intro");
                    }}
                  >
                    Record decision
                  </button>
                </div>
              ))}
              {!busy && !undecided.length && <p className="muted">No undecided players match.</p>}
            </div>
          </>
        )}

        {mode === "decided" &&
          (() => {
            const full = decidedTab === "DECLARED" ? decided.declared : decided.returning;
            const list = full.filter(
              p =>
                !decidedSearch.trim() ||
                norm(p.name + " " + p.position + " " + (p.college || "")).includes(norm(decidedSearch)),
            );
            const otList = full.filter(
              p =>
                !otSearch.trim() || norm(p.name + " " + p.position + " " + (p.college || "")).includes(norm(otSearch)),
            );
            const toLabel = decidedTab === "DECLARED" ? "Returning" : "Declared";
            return (
              <div>
                <div className={styles.listHead}>
                  <h3 className={styles.flush}>
                    Decided players <span className="muted">· {draftClass} class</span>
                  </h3>
                  <span className={styles.actions}>
                    {decidedTab === "RETURNING" && (
                      <button
                        className={"small " + styles.inline}
                        onClick={() => {
                          void runRecheck();
                        }}
                        disabled={decidedBusy || !decided.returning.length}
                      >
                        <UserSearch size={14} /> Check for changed minds
                      </button>
                    )}
                    <button
                      className={"small ghost " + styles.inline}
                      onClick={openOverturn}
                      disabled={!decided.declared.length && !decided.returning.length}
                    >
                      <Undo2 size={14} /> Overturn Decision
                    </button>
                  </span>
                </div>
                <div className={styles.tabs}>
                  <button
                    className={(decidedTab === "DECLARED" ? "small" : "small ghost") + " " + styles.count}
                    onClick={() => setDecidedTab("DECLARED")}
                  >
                    Declared <b className={styles.countValue}>{decided.declared.length}</b>
                  </button>
                  <button
                    className={(decidedTab === "RETURNING" ? "small" : "small ghost") + " " + styles.count}
                    onClick={() => setDecidedTab("RETURNING")}
                  >
                    Returning <b className={styles.countValue}>{decided.returning.length}</b>
                  </button>
                  <input
                    value={decidedSearch}
                    onChange={e => setDecidedSearch(e.target.value)}
                    placeholder="Search player or college…"
                    className={styles.search}
                  />
                </div>
                <p className={"muted " + styles.meta}>
                  {decidedTab === "DECLARED"
                    ? "Players marked as declared, including accepted all-star invites. Click a source to see what the decision was based on."
                    : "Players who returned to school and moved to the " +
                      (draftClass + 1) +
                      " class. Click a source to see what the decision was based on."}
                </p>
                {decidedMsg && (
                  <div
                    role={decidedMsg.type === "err" ? "alert" : "status"}
                    className={
                      "notice " + styles.gapBottomSmall + (decidedMsg.type === "ok" ? " " + styles.highlight : "")
                    }
                  >
                    {decidedMsg.text}
                  </div>
                )}
                <div className="columns scout-queue-columns">
                  {POSITIONS.map(pos => {
                    const col = list.filter(p => p.position === pos);
                    return (
                      <div className={"col scout-col scout-col-" + pos.toLowerCase()} key={pos}>
                        <h3>
                          {pos}
                          <span>{col.length}</span>
                        </h3>
                        <div className="list">
                          {col.map(p => (
                            <div
                              key={p.playerId}
                              className="pros college-card scouting-player-card"
                              style={{ ...schoolStyle(p.college), marginBottom: 8 }}
                            >
                              {p.headshotUrl ? (
                                <img
                                  className="player-headshot"
                                  src={p.headshotUrl}
                                  alt=""
                                  onError={e => {
                                    (e.currentTarget as HTMLImageElement).style.display = "none";
                                  }}
                                />
                              ) : (
                                <div className="player-headshot player-headshot-fallback">
                                  {p.name
                                    .split(" ")
                                    .map(x => x[0])
                                    .slice(0, 2)
                                    .join("")}
                                </div>
                              )}
                              <div className="player-card-copy">
                                <span className="name">{p.name}</span>
                                <div className="college-card-school">
                                  {p.college || "College not set"}
                                  {p.jersey ? ` · #${p.jersey}` : ""}
                                </div>
                                <div className={"college-card-school " + styles.school}>
                                  {p.sources && p.sources.length ? (
                                    p.sources.slice(0, 4).map(s => (
                                      <a
                                        key={s.url}
                                        href={s.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        title={s.headline || s.url}
                                        className={styles.inheritLink}
                                      >
                                        {s.outlet} ↗
                                      </a>
                                    ))
                                  ) : (
                                    <span className={styles.soft}>{p.note || "No source saved"}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                          {!col.length && <div className="empty">{decidedBusy ? "Loading…" : "No players."}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {otOpen && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Overturn decision"
                    onClick={e => {
                      if (e.target === e.currentTarget && !otBusy) setOtOpen(false);
                    }}
                    className={styles.confirmBackdrop}
                  >
                    <div className={"card " + styles.confirm}>
                      <div className={styles.spread}>
                        <h3 className={styles.flush}>Overturn decision</h3>
                        <button
                          className="small ghost"
                          aria-label="Close"
                          disabled={otBusy}
                          onClick={() => setOtOpen(false)}
                        >
                          <X size={16} />
                        </button>
                      </div>
                      <p className={"muted " + styles.confirmText}>
                        Pick the players who changed their mind. They will be switched from{" "}
                        <b>{decidedTab === "DECLARED" ? "Declared" : "Returning"}</b> to <b>{toLabel}</b>
                        {decidedTab === "DECLARED"
                          ? `, moving them and their scouting reports to the ${draftClass + 1} class.`
                          : `, moving them back to the ${draftClass} class with their scouting reports restored.`}{" "}
                        To switch the other direction, change the tab first.
                      </p>
                      <div className={styles.row}>
                        <button
                          className={decidedTab === "DECLARED" ? "small" : "small ghost"}
                          disabled={otBusy}
                          onClick={() => {
                            setDecidedTab("DECLARED");
                            setOtSel([]);
                            setOtResults({});
                          }}
                        >
                          Declared → Returning
                        </button>
                        <button
                          className={decidedTab === "RETURNING" ? "small" : "small ghost"}
                          disabled={otBusy}
                          onClick={() => {
                            setDecidedTab("RETURNING");
                            setOtSel([]);
                            setOtResults({});
                          }}
                        >
                          Returning → Declared
                        </button>
                      </div>
                      <input
                        value={otSearch}
                        onChange={e => setOtSearch(e.target.value)}
                        placeholder="Search player or college…"
                      />
                      <div className={styles.confirmList}>
                        {otList.map(p => {
                          const on = otSel.includes(p.playerId),
                            res = otResults[p.playerId];
                          return (
                            <label key={p.playerId} className={styles.choice + (on ? " " + styles.choiceOn : "")}>
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={otBusy}
                                onChange={() =>
                                  setOtSel(sel => (on ? sel.filter(id => id !== p.playerId) : [...sel, p.playerId]))
                                }
                                className={styles.checkbox}
                              />
                              <span className={styles.confirmName}>
                                <b className={styles.nowrap}>{p.name}</b>
                                <span className={"muted " + styles.text}>
                                  {p.position} · {p.college || "College not set"}
                                </span>
                              </span>
                              {res && (
                                <span className={styles.result + " " + (res.ok ? styles.good : styles.bad)}>
                                  {res.text}
                                </span>
                              )}
                            </label>
                          );
                        })}
                        {!otList.length && <div className="empty">No players.</div>}
                      </div>
                      <label className={styles.confirmField}>
                        Source for the new decision (optional)
                        <input
                          value={otSource}
                          onChange={e => setOtSource(e.target.value)}
                          placeholder="https://… link to the report or the player's announcement"
                        />
                      </label>
                      <div className={styles.confirmActions}>
                        <button className="small ghost" disabled={otBusy} onClick={() => setOtOpen(false)}>
                          Cancel
                        </button>
                        <button className="small" disabled={!otSel.length || otBusy} onClick={runOverturn}>
                          {otBusy
                            ? "Working…"
                            : otSel.length
                              ? `Overturn ${otSel.length} player${otSel.length === 1 ? "" : "s"} to ${toLabel}`
                              : `Overturn to ${toLabel}`}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

        {mode === "scan" && phase === "intro" && (
          <div>
            <p className="muted">
              Step 1 reads your master underclassmen tracker link (gear icon on the previous screen) and marks anyone
              listed there. Step 2 searches the news for each player and reads headlines from NFL.com, ESPN, CBS Sports,
              On3, 247Sports and the other trusted outlets, but only for players the tracker did not list. Speculation
              and mock drafts don't count. Nothing is saved until you approve it.
            </p>
            <div className={styles.scanControls}>
              <label className={styles.rowCenter}>
                Position
                <select value={scope} onChange={e => setScope(e.target.value)}>
                  <option value="ALL">All ({undecidedAll.length})</option>
                  {positions.map(p => (
                    <option key={p} value={p}>
                      {p} ({undecidedAll.filter(x => x.position === p).length})
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={busy || !scanTargets.length} onClick={runScan}>
                Scan {scanTargets.length} player{scanTargets.length === 1 ? "" : "s"}
              </button>
            </div>
            <p className={"muted " + styles.meta}>
              The tracker step takes seconds. The search step, for players the tracker does not list, takes about{" "}
              {Math.max(1, Math.ceil((scanTargets.length / BATCH / CONCURRENCY) * 0.05))}–
              {Math.max(2, Math.ceil((scanTargets.length / BATCH / CONCURRENCY) * 0.1))} minutes if nobody is on the
              tracker. Keep this window open.
            </p>
          </div>
        )}

        {mode === "scan" && phase === "running" && (
          <div>
            <h3>
              {stage === "tracker"
                ? recheck
                  ? "Checking the tracker and your priority sources…"
                  : "Checking the underclassmen tracker…"
                : "Searching news from NFL.com, ESPN, CBS and other trusted outlets…"}
            </h3>
            <div className={styles.progress}>
              <div
                style={{
                  height: "100%",
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                  background: "var(--cyan)",
                  transition: "width .3s",
                }}
              />
            </div>
            <p className="muted">
              {rateWait
                ? "The search service asked us to slow down. Pausing about 25 seconds, then continuing."
                : stage === "tracker"
                  ? recheck
                    ? "Looking for returning players who are now listed as declaring."
                    : "Reading the master tracker first."
                  : progress.done +
                    " of " +
                    progress.total +
                    (recheck
                      ? " returning players searched"
                      : " remaining players searched (players found on the tracker are already done)")}
              {stage === "search" && progress.done >= BATCH && startedAt
                ? ` · about ${Math.max(1, Math.ceil((((Date.now() - startedAt) / progress.done) * (progress.total - progress.done)) / 60000))} min left`
                : ""}
            </p>
            <p className={"muted " + styles.meta}>
              Keep this popup open; closing it cancels the {recheck ? "check" : "scan"}. You can use other browser tabs
              meanwhile.
            </p>
            <button
              className="ghost small"
              onClick={() => {
                if (recheck) return backToReturning();
                cancel.current = true;
                setPhase("intro");
              }}
            >
              Cancel
            </button>
          </div>
        )}

        {mode === "manual" && phase !== "review" && (
          <div className={styles.manualList}>
            <p className="muted">
              Add each player and his status. Source is optional; a link's site is remembered so future scans check it
              too.
            </p>
            {entries.some(e => e.decision === "RETURNING") && (
              <div className={"notice " + styles.gapBottomSmall}>
                <b>Returning moves the player to {draftClass + 1}:</b> same player profile, ESPN/headshot overrides,
                scouting commentary, game notes and identity. Prior film grades are snapshotted, removed from the active
                grading inputs, and kept behind a read-only prior-year toggle. Players with a scouting report stay
                Watched; anyone not yet scouted goes into the {draftClass + 1} scouting pool. Combine and all-star tags
                are cleared.
              </div>
            )}
            {entries.map((e, i) => (
              <div key={i} className={styles.manualRow}>
                <PlayerPicker
                  value={e.playerId}
                  onChange={id => setEntries(es => es.map((x, j) => (j === i ? { ...x, playerId: id } : x)))}
                  options={openPlayers.filter(
                    p => String(p.id) === e.playerId || !entries.some((x, j) => j !== i && x.playerId === String(p.id)),
                  )}
                />
                <select
                  value={e.decision}
                  onChange={ev =>
                    setEntries(es => es.map((x, j) => (j === i ? { ...x, decision: ev.target.value as any } : x)))
                  }
                >
                  <option value="DECLARED">Declared</option>
                  <option value="RETURNING">Returning</option>
                  <option value="WATCHING">Returning, still watching</option>
                </select>
                <input
                  value={e.source}
                  onChange={ev => setEntries(es => es.map((x, j) => (j === i ? { ...x, source: ev.target.value } : x)))}
                  placeholder="Source URL or note (optional)"
                />
                <button
                  className="small ghost"
                  aria-label="Remove row"
                  disabled={entries.length === 1}
                  onClick={() => setEntries(es => es.filter((_, j) => j !== i))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <div className={styles.rowWrap}>
              <button
                className="ghost small"
                onClick={() => setEntries(es => [...es, { playerId: "", decision: "DECLARED", source: "" }])}
              >
                <Plus size={14} /> Add another player
              </button>
              <button onClick={buildManualReview}>Review before applying</button>
            </div>
          </div>
        )}

        {phase === "review" && mode !== "home" && mode !== "undecided" && mode !== "watching" && (
          <div>
            {recheck ? (
              <>
                <h3>
                  {rows.some(r => r.assessment === "DECLARED") ? (
                    <>
                      {rows.filter(r => r.assessment === "DECLARED").length} returning player
                      {rows.filter(r => r.assessment === "DECLARED").length === 1 ? "" : "s"} may be declaring
                    </>
                  ) : error ? (
                    "Re-check didn't finish"
                  ) : (
                    "No changed minds found"
                  )}{" "}
                  <span className="muted">· {rows.length} checked</span>
                </h3>
                <p className="muted">
                  {rows.some(r => r.assessment === "DECLARED")
                    ? `Check each source, then apply. Approved players move back to the ${draftClass} class as Declared with their scouting reports restored. Everyone else stays Returning.`
                    : rows.length
                      ? "No trusted source says any of them is declaring now. Nothing was changed."
                      : error
                        ? ""
                        : `No players are marked Returning for the ${draftClass} class.`}
                </p>
              </>
            ) : (
              <>
                <h3>
                  Review{" "}
                  {fromOvernight
                    ? "Automatic Search findings"
                    : reviewKind === "scan"
                      ? "scan results"
                      : "your entries"}{" "}
                  <span className="muted">
                    · {rows.filter(r => r.assessment !== "UNDECIDED").length} with a decision
                    {reviewKind === "scan" && !fromOvernight ? ` of ${rows.length} scanned` : ""}
                  </span>
                </h3>
                <p className="muted">
                  Check each player and source, change the final call if you disagree, then apply. Rows set to Skip are
                  left untouched.
                </p>
              </>
            )}
            {scanNotes.map((n, i) => (
              <div key={i} className={"notice " + styles.gapBottomSmall}>
                <AlertTriangle size={14} /> {n}
              </div>
            ))}
            {(!recheck || !!visibleRows.length) && (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr className={styles.left}>
                      <th className={styles.cell}>Player</th>
                      <th className={styles.cell}>Assessment</th>
                      <th className={styles.cellSources}>Sources</th>
                      <th className={styles.cell}>Your call</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map(r => (
                      <tr
                        key={r.playerId}
                        className={styles.reviewRow + (r.state === "ok" ? " " + styles.handled : "")}
                      >
                        <td className={styles.cell}>
                          <span className="player-badge" style={schoolStyle(r.college)}>
                            {r.name}
                          </span>
                          <div className={"muted " + styles.metaBelow}>
                            {r.position} · {r.college || "College TBD"}
                          </div>
                        </td>
                        <td className={styles.cell}>
                          <strong style={{ color: COLOR[r.assessment] }}>
                            {recheck
                              ? r.assessment === "DECLARED"
                                ? "Now declaring"
                                : "No change found"
                              : LABEL[r.assessment]}
                          </strong>
                          {r.confidence !== "None" && (
                            <div className={"muted " + styles.meta}>
                              {r.confidence === "Manual" ? "Entered by you" : r.confidence + " confidence"}
                            </div>
                          )}
                          {r.summary && r.assessment !== "UNDECIDED" && reviewKind === "scan" && (
                            <div className={"muted " + styles.metaBelow}>{r.summary}</div>
                          )}
                        </td>
                        <td className={styles.cell} data-label="Sources">
                          {r.evidence.length ? (
                            r.evidence.map((e, i) => (
                              <div key={i} className={styles.source}>
                                {e.url ? (
                                  <a href={e.url} target="_blank" rel="noreferrer" className={styles.link}>
                                    <strong>{e.outlet}</strong>
                                    <ExternalLink size={12} />
                                  </a>
                                ) : (
                                  <strong>{e.outlet}</strong>
                                )}
                                {e.date && <span className="muted"> · {e.date}</span>}
                                {e.kind === "social" && <span className="muted"> · confirm it's his own account</span>}
                                {e.kind !== "manual" && !e.grounded && (
                                  <span className={styles.warn}> · not confirmed by search</span>
                                )}
                                {(e.headline || e.claim) && (
                                  <div className={"muted " + styles.meta}>{e.headline || e.claim}</div>
                                )}
                              </div>
                            ))
                          ) : (
                            <span className="muted">
                              {reviewKind === "scan" ? "No qualifying source" : "No source given"}
                            </span>
                          )}
                        </td>
                        <td className={styles.cellDecision} data-label="Your call">
                          <select
                            aria-label={`Your call for ${r.name}`}
                            value={r.call}
                            disabled={applying || r.state === "ok"}
                            onChange={e => setCall(r.playerId, e.target.value as Call)}
                          >
                            {recheck ? (
                              <>
                                <option value="DECLARED">Declared → back to {draftClass}</option>
                                <option value="SKIP">Keep Returning</option>
                              </>
                            ) : (
                              <>
                                <option value="DECLARED">Declared</option>
                                <option value="RETURNING">Returning → {draftClass + 1}</option>
                                <option value="WATCHING">Returning, still watching</option>
                                <option value="SKIP">Skip</option>
                              </>
                            )}
                          </select>
                          {r.state === "ok" && (
                            <div className={styles.goodNote}>
                              <CheckCircle2 size={12} /> {r.message}
                            </div>
                          )}
                          {r.state === "error" && <div className={styles.badNote}>{r.message}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!recheck && !visibleRows.length && (
              <p className={"muted " + styles.gapTop}>
                {reviewKind === "scan" ? "No decisions were found in trusted sources for this group yet." : ""}
              </p>
            )}
            {hiddenCount > 0 && (
              <button className={"small ghost " + styles.gapTopSmall} onClick={() => setShowUndecided(true)}>
                Show {hiddenCount} player{hiddenCount === 1 ? "" : "s"}{" "}
                {recheck ? "still returning" : "with no decision found"}
              </button>
            )}
            {showUndecided && rows.some(r => r.assessment === "UNDECIDED") && (
              <button className={"small ghost " + styles.gapTopSmall} onClick={() => setShowUndecided(false)}>
                Hide players {recheck ? "still returning" : "with no decision"}
              </button>
            )}
            {nWatch > 0 && (
              <div className={"notice " + styles.gapTopLarge}>
                {nWatch} player{nWatch === 1 ? "" : "s"} will stay in {draftClass} with a Returning tag, then move to{" "}
                {draftClass + 1} on February 1, or once his team&apos;s games are out of In Progress and Need to Grade.
              </div>
            )}
            {nRet > 0 && (
              <div className={"notice " + styles.gapTopLarge}>
                <AlertTriangle size={14} /> {nRet} player{nRet === 1 ? "" : "s"} will move to the {draftClass + 1} class
                with scouting report and notes. Prior film grades are archived behind the prior-year toggle.
              </div>
            )}
            <div className={styles.footer}>
              <span className="muted">
                {recheck
                  ? `${nDecl} to move back to ${draftClass} as Declared`
                  : `${nDecl} to mark Declared · ${nRet} to move to ${draftClass + 1}${nWatch ? ` · ${nWatch} to keep watching` : ""}`}
              </span>
              <span className={styles.actions}>
                {fromOvernight && (
                  <button
                    className="ghost"
                    disabled={applying}
                    onClick={async () => {
                      await markOvernightReviewed(rows.filter(r => r.state !== "error").map(r => r.playerId));
                      home();
                    }}
                    title="Clear these from the review list without applying anything"
                  >
                    Mark reviewed, apply nothing
                  </button>
                )}
                {recheck && (
                  <button className="ghost" disabled={applying} onClick={backToReturning}>
                    View returning players
                  </button>
                )}
                <button disabled={applying || !pending.length} onClick={applyAll}>
                  {applying
                    ? "Applying…"
                    : pending.length
                      ? `Apply ${pending.length} decision${pending.length === 1 ? "" : "s"}`
                      : "Nothing to apply"}
                </button>
              </span>
            </div>
          </div>
        )}

        {busy && mode !== "scan" && <p className="muted">Loading…</p>}
        {error && (
          <div className={"notice " + styles.gapTop} role="alert">
            {error}
          </div>
        )}
        {applied && (
          <div className={styles.confirmBackdrop}>
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="declarations-applied"
              className={"card " + styles.confirm + " " + styles.applied}
            >
              <h3 id="declarations-applied" className={styles.flush}>
                {!applied.failed.length ? "Saved" : applied.done.length ? "Some didn't save" : "Nothing was saved"}
              </h3>
              <ul className={styles.appliedList}>
                {applied.done.map(x => (
                  <li key={x}>
                    <CheckCircle2 size={16} className={styles.good} /> <span>{x}</span>
                  </li>
                ))}
                {applied.failed.map(x => (
                  <li key={x}>
                    <AlertTriangle size={16} className={styles.bad} /> <span>{x}</span>
                  </li>
                ))}
              </ul>
              <div className={styles.appliedActions}>
                <button autoFocus onClick={closeAll}>
                  Close
                </button>
                {applied.movedTo && (
                  <button
                    className="ghost"
                    onClick={() => {
                      setDraftClass(applied.movedTo!);
                      closeAll();
                    }}
                  >
                    Switch to {applied.movedTo}
                  </button>
                )}
                <button
                  className="ghost"
                  onClick={() => {
                    if (!applied.failed.length) home();
                    setApplied(null);
                  }}
                >
                  {applied.failed.length ? "Back to review" : "More decisions"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
