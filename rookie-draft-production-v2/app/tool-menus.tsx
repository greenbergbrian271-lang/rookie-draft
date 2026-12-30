"use client";
import { grade2 } from "@/lib/format-number";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Binoculars, Briefcase, Check, Home, Lock, RefreshCw, Table2, TriangleAlert, UserSearch } from "lucide-react";
import { openPlayerSearch } from "@/components/GlobalPlayerSearch";
import { schoolStyle } from "@/lib/school-colors";
import { MobileSections } from "./nav";
import AddPlayersModal from "@/components/AddPlayersModal";
import NewPlayerWatchedModal from "@/components/NewPlayerWatchedModal";
import BestUnwatchedPlayerModal from "@/components/BestUnwatchedPlayerModal";
import ReorderPlayersModal from "@/components/ReorderPlayersModal";
import MaybeScoutModal from "@/components/MaybeScoutModal";
import ArchivePlayerModal from "@/components/ArchivePlayerModal";
import CombineStatusModal from "@/components/CombineStatusModal";
import DraftDeclarationsModal from "@/components/DraftDeclarationsModal";
import MockDraftModal from "@/components/MockDraftModal";
import ComparePlayersModal from "@/components/ComparePlayersModal";
import { setDraftClass, useDraftClassState } from "@/lib/use-draft-class";
type Item = { label: string; id: string };
const groups = [
  {
    label: "GM Tools",
    items: [
      ["Draft Declarations", "declarations"],
      ["Combine Status", "combine-status"],
      ["Compare Players", "compare"],
      ["Mock Draft Simulator", "mock-draft"],
    ],
  },
  {
    label: "Scouting Tools",
    items: [
      ["Add Player", "add-player"],
      ["New Player Watched", "new-player-watched"],
      ["Best Unwatched Player", "best-unwatched-player"],
      ["Reorder Players", "reorder"],
      ["Maybe Scout Player", "maybe"],
      ["Archive Player", "archive"],
      ["Finished Scouting Player", "finished"],
    ],
  },
  {
    label: "Data Tools",
    items: [
      ["Refresh NCAA Stats", "ncaa-stats"],
      ["Refresh Combine Data", "combine-refresh"],
      ["Transition to Next Year", "transition-year"],
    ],
  },
].map(g => ({ ...g, items: g.items.map(([label, id]) => ({ label, id })) }));
const playerActions: Record<string, { status?: string; draftClass?: number }> = { finished: { status: "FINISHED" } };
// Tools that only look at a class, so they also work in a locked year. Everything else changes data (or is about the live season).
const VIEW_ONLY_TOOLS = new Set(["compare"]);
const HISTORICAL_SHEET_URLS: Record<number, string> = {
  2020: "https://docs.google.com/spreadsheets/d/144uriskf0hTwx41uiAGGQ_mxMgXVUXoBLUQEibh6HV0/edit",
  2021: "https://docs.google.com/spreadsheets/d/15miPJ14LrsSKAyejFFvyrN5HgNHGNcUPRm3zJSFh6CA/edit",
  2022: "https://docs.google.com/spreadsheets/d/1FHa7cCT-yY7ipgnrYHflBO2BALcn_WLaWPFbzRI-iCM/edit",
  2023: "https://docs.google.com/spreadsheets/d/1lGPbwC48QHW5X2trTrHFBybmqq37JbCGvfjMINUUweg/edit",
  2024: "https://docs.google.com/spreadsheets/d/1_EYqUgP8U6ySwPlwqIcciLr8zNmYO_W82ox6-_Uv7UA/edit",
  2025: "https://docs.google.com/spreadsheets/d/1rAcmv1PIlD2t_dGuUrTO5bZhQSnQWnF3nTN9W07F1X4/edit",
  2026: "https://docs.google.com/spreadsheets/d/1uAgs4mZD4XtFj5Lk_7FAG7sGEQ4ZWzlNt5v1qh6Fjm8/edit",
  2027: "https://docs.google.com/spreadsheets/d/1286W2j0GMTBBeRtww_dK7lsssnrEUIwSmdDveuivMYQ/edit",
};
export default function ToolMenus() {
  const { draftClass, activeDraftClass, isLocked } = useDraftClassState();
  // The menu that hovering just opened: the click that follows keeps it open instead of closing it.
  const hovered = useRef<string | null>(null);
  const [open, setOpen] = useState<string | null>(null),
    [tool, setTool] = useState<Item | null>(null),
    [addOpen, setAddOpen] = useState(false),
    [watchedOpen, setWatchedOpen] = useState(false),
    [bestUnwatchedOpen, setBestUnwatchedOpen] = useState(false),
    [players, setPlayers] = useState<any[]>([]),
    [playerId, setPlayerId] = useState(""),
    [msg, setMsg] = useState(""),
    [choice, setChoice] = useState(""),
    [playerId2, setPlayerId2] = useState(""),
    [gradeRows, setGradeRows] = useState<any[]>([]);
  const [reorderOpen, setReorderOpen] = useState(false),
    [maybeOpen, setMaybeOpen] = useState(false),
    [archiveOpen, setArchiveOpen] = useState(false),
    [declarationsOpen, setDeclarationsOpen] = useState(false),
    [combineOpen, setCombineOpen] = useState(false),
    [mockOpen, setMockOpen] = useState(false),
    [compareOpen, setCompareOpen] = useState(false),
    [combineStatus, setCombineStatus] = useState<any>(null);
  const [transitioning, setTransitioning] = useState(false);
  const pathname = usePathname(),
    router = useRouter();
  const [refreshing, setRefreshing] = useState(false),
    [report, setReport] = useState<any>(null),
    [reportOpen, setReportOpen] = useState(false);
  const [declPending, setDeclPending] = useState(0);
  // Automatic Search findings waiting for review -> badge on GM Tools / Draft Declarations.
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch(`/api/draft-declarations/overnight?draftClass=${activeDraftClass}`, { cache: "no-store" })
        .then(r => (r.ok ? r.json() : null))
        .then(j => {
          if (live && j && Array.isArray(j.pending)) setDeclPending(j.pending.length + Number(j.feed?.newSince || 0));
        })
        .catch(() => {});
    void load();
    window.addEventListener("rookie-draft:declarations-reviewed", load);
    return () => {
      live = false;
      window.removeEventListener("rookie-draft:declarations-reviewed", load);
    };
  }, [activeDraftClass, declarationsOpen]);
  useEffect(() => {
    const closeTools = () => setOpen(null);
    window.addEventListener("close-tool-menus", closeTools);
    return () => window.removeEventListener("close-tool-menus", closeTools);
  }, []);
  useEffect(() => {
    if (tool) {
      fetch(`/api/grades?draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => r.json())
        .then(x => Array.isArray(x) && setGradeRows(x))
        .catch(() => {});
      fetch("/api/players", { cache: "no-store" })
        .then(r => r.json())
        .then(x => Array.isArray(x) && setPlayers(x))
        .catch(() => {});
      if (tool.id === "combine-refresh")
        fetch("/api/combine-refresh", { cache: "no-store" })
          .then(r => r.json())
          .then(setCombineStatus)
          .catch(() => {});
    }
  }, [tool, draftClass]);
  async function refreshAll() {
    if (refreshing) return;
    setRefreshing(true);
    setOpen(null);
    try {
      const r = await fetch("/api/platform-status", { method: "POST", cache: "no-store" }),
        j = await r.json();
      if (!r.ok) throw new Error(j?.error || "HTTP " + r.status);
      setReport(j);
      router.refresh();
      window.dispatchEvent(new CustomEvent("platform-refresh", { detail: j }));
    } catch (e: any) {
      setReport({ checkedAt: new Date().toISOString(), error: e?.message || "Refresh failed", checks: [] });
    } finally {
      setRefreshing(false);
      setReportOpen(true);
    }
  }
  function close() {
    setTool(null);
    setMsg("");
    setPlayerId("");
    setChoice("");
    setPlayerId2("");
  }
  function menuId(label: string) {
    return "tool-menu-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  }
  function openMenuFromKeyboard(e: any, label: string) {
    if (!["ArrowDown", "Enter", " "].includes(e.key)) return;
    e.preventDefault();
    setOpen(label);
    setTimeout(
      () =>
        document
          .querySelector<HTMLButtonElement>(`[data-tool-menu="${label}"] [role="menuitem"]:not(:disabled)`)
          ?.focus(),
      0,
    );
  }
  function menuKeys(e: any, label: string) {
    const items = Array.from(
      e.currentTarget.querySelectorAll('[role="menuitem"]:not(:disabled)'),
    ) as HTMLButtonElement[];
    if (!items.length) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(null);
      document.getElementById(menuId(label) + "-trigger")?.focus();
      return;
    }
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      items[(current + delta + items.length) % items.length]?.focus();
    }
  }
  async function playerRun() {
    const p = players.find(x => String(x.id) === playerId);
    if (!p) return setMsg("Select a player.");
    const a = playerActions[tool!.id];
    const r = await fetch("/api/players", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: p.id, status: a.status, draftClass: a.draftClass }),
    });
    setMsg(r.ok ? `${p.name} updated successfully.` : "The player update failed.");
  }
  async function evalRun(category: string) {
    const p = players.find(x => String(x.id) === playerId);
    if (!p) return setMsg("Select a player.");
    if (!choice) return setMsg("Select a value.");
    const r = await fetch("/api/evaluations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ playerId: p.id, category, value: null, commentary: choice }),
    });
    if (r.ok && category === "Early Declare") {
      if (choice === "Yes")
        await fetch("/api/workflow-tags", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: p.id, tag: "DECLARES", detail: "Yes" }),
        });
      else
        await fetch("/api/workflow-tags", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: p.id, tag: "DECLARES" }),
        });
    }
    if (r.ok && category === "Combine Invite?")
      await fetch("/api/workflow-tags", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: p.id, tag: "COMBINE", detail: choice }),
      });
    if (r.ok && category === "All Star Game?") {
      if (choice !== "None")
        await fetch("/api/workflow-tags", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: p.id, tag: "ALL_STAR", detail: choice }),
        });
      else
        await fetch("/api/workflow-tags", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId: p.id, tag: "ALL_STAR" }),
        });
    }
    setMsg(r.ok ? `${p.name}: ${category} updated to ${choice}.` : "Update failed.");
  }
  async function transitionYear() {
    setTransitioning(true);
    setMsg(`Locking ${activeDraftClass} and preparing ${activeDraftClass + 1}…`);
    try {
      const r = await fetch("/api/draft-class", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ currentDraftClass: activeDraftClass }),
        }),
        j = await r.json();
      if (!r.ok) {
        setMsg(j.error || "Transition failed.");
        return;
      }
      localStorage.setItem("rookie-draft.active-default", String(j.activeDraftClass));
      setDraftClass(j.activeDraftClass);
      window.dispatchEvent(new CustomEvent("rookie-class-state", { detail: j }));
      setMsg(`${j.lockedDraftClass} is now locked. ${j.activeDraftClass} is the new default draft class.`);
    } catch {
      setMsg("Transition failed. No year settings were changed.");
    } finally {
      setTransitioning(false);
    }
  }
  async function collegeRun() {
    setMsg(
      tool?.id === "ncaa-stats"
        ? "Fetching current NCAA passing and rushing statistics…"
        : "Loading workbook college statistics…",
    );
    const endpoint = tool?.id === "ncaa-stats" ? "/api/college-stats/refresh" : "/api/college-stats/seed";
    const r = await fetch(endpoint, { method: "POST" });
    const j = await r.json();
    setMsg(
      r.ok
        ? tool?.id === "ncaa-stats"
          ? `Updated ${j.updated} FBS colleges from NCAA.com. ${j.unmatched?.length || 0} unmatched.`
          : `Loaded ${j.count} FBS/FCS college rows into the cloud stats table.`
        : j.error || "College stats refresh failed.",
    );
  }
  async function combineRefreshRun() {
    setMsg(`Refreshing ${draftClass} NFL Combine data…`);
    const r = await fetch("/api/combine-refresh", { method: "POST" }),
      j = await r.json();
    if (!r.ok) return setMsg(j.error || "Combine refresh failed.");
    setCombineStatus(j);
    if (!j.updated) return setMsg(j.message || `No ${draftClass} combine data is available yet.`);
    setMsg(
      `Updated combine data for ${j.updated} players. ${j.unmatchedCount ?? j.unmatched?.length ?? 0} source names were unmatched.`,
    );
  }
  async function auditRun() {
    setMsg("Checking player colleges against workbook school formatting…");
    const r = await fetch("/api/format-audit", { cache: "no-store" }),
      j = await r.json();
    setMsg(
      r.ok
        ? j.unknown?.length
          ? `${j.unknown.length} college name(s) need review: ${j.unknown.join(", ")}`
          : "All player colleges resolve to workbook school formatting."
        : j.error || "Formatting audit failed.",
    );
  }
  async function moveRun(direction: "up" | "down") {
    if (!playerId) return setMsg("Select a player.");
    const r = await fetch("/api/players/move", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: Number(playerId), direction }),
      }),
      j = await r.json();
    if (r.ok) {
      setMsg(`${j.player} moved ${direction}.`);
      fetch("/api/players", { cache: "no-store" })
        .then(x => x.json())
        .then(x => Array.isArray(x) && setPlayers(x));
    } else setMsg(j.error || "Move failed.");
  }
  async function simpleRun(endpoint: string, label: string) {
    setMsg(label + "…");
    const r = await fetch(endpoint, { method: "POST" }),
      j = await r.json();
    setMsg(r.ok ? `${label}: ${j.updated ?? j.count ?? "complete"}.` : j.error || `${label} failed.`);
  }
  const sourceUrl = HISTORICAL_SHEET_URLS[draftClass],
    badge = isLocked ? 0 : declPending;
  useEffect(() => {
    if (isLocked) {
      setTool(null);
      setOpen(null);
    }
  }, [isLocked]);
  return (
    <>
      <div className="tool-menubar" onMouseLeave={() => setOpen(null)}>
        <div className="tool-menubar-actions" role="group" aria-label="Site shortcuts">
          <Link
            href="/"
            className={`tool-icon-button${pathname === "/" ? " active" : ""}`}
            aria-label="Home"
            title="Home"
            aria-current={pathname === "/" ? "page" : undefined}
          >
            <Home size={17} strokeWidth={2.2} />
          </Link>
          <button
            type="button"
            className="tool-icon-button"
            aria-label="Search players"
            title="Search players (Ctrl/⌘ K)"
            onClick={openPlayerSearch}
          >
            <UserSearch size={17} strokeWidth={2.2} />
          </button>
          <div className="tool-refresh-wrap">
            <button
              type="button"
              className={`tool-icon-button${refreshing ? " spinning" : ""}`}
              aria-label="Refresh platform status"
              title="Refresh status of Sleeper, ESPN, NFL Draft Source and other connected platforms"
              aria-busy={refreshing}
              disabled={refreshing}
              onClick={refreshAll}
            >
              <RefreshCw size={17} strokeWidth={2.2} />
            </button>
            {reportOpen && report && (
              <div
                className="tool-dropdown tool-dropdown-panel tool-refresh-panel"
                role="status"
                onKeyDown={e => {
                  if (e.key === "Escape") setReportOpen(false);
                }}
              >
                <div className="tool-dropdown-heading">
                  <div className="ey">Platform status</div>
                  <span className="muted tool-dropdown-subtitle">
                    {report.error
                      ? "Refresh failed"
                      : `${report.draftSeason ? "Draft season · " : ""}Checked ${new Date(report.checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}
                  </span>
                </div>
                {report.error && <div className="notice">{report.error}</div>}
                <div className="tool-dropdown-list">
                  {(report.checks || []).map((c: any) => (
                    <div key={c.id} className={`tool-status-row${c.primary ? " primary" : ""}`}>
                      <span className={`tool-status-icon ${c.ok ? "ok" : "bad"}`} aria-hidden="true">
                        {c.ok ? <Check size={14} strokeWidth={3} /> : <TriangleAlert size={14} strokeWidth={2.5} />}
                      </span>
                      <span>
                        <strong>{c.label}</strong>
                        <small className="muted">
                          {c.ok ? "OK" : "Problem"} · {c.detail}
                        </small>
                      </span>
                    </div>
                  ))}
                </div>
                <button type="button" className="small ghost tool-spaced-top" onClick={() => setReportOpen(false)}>
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
        <MobileSections />
        <div className="tool-menubar-menus">
          {groups.map((g, groupIndex) => (
            <div className="tool-menu" key={g.label}>
              <button
                id={menuId(g.label) + "-trigger"}
                aria-expanded={open === g.label}
                aria-haspopup="menu"
                aria-label={g.label}
                aria-controls={menuId(g.label)}
                className={`tool-menu-button${open === g.label ? " open" : ""}${groupIndex === 1 ? " scouting-tools" : ""}`}
                onClick={() => {
                  window.dispatchEvent(new Event("close-section-menus"));
                  setOpen(open === g.label && hovered.current !== g.label ? null : g.label);
                  hovered.current = null;
                }}
                onKeyDown={e => openMenuFromKeyboard(e, g.label)}
                onMouseEnter={() => {
                  hovered.current = null;
                  if (!open || open === g.label) return;
                  hovered.current = g.label;
                  setOpen(g.label);
                }}
              >
                <span className="tool-menu-label-wrap">
                  <span aria-hidden="true" className="tool-menu-icon">
                    {groupIndex === 0 ? (
                      <Briefcase size={17} strokeWidth={2.2} />
                    ) : groupIndex === 1 ? (
                      <Binoculars size={17} strokeWidth={2.2} />
                    ) : (
                      <Table2 size={17} strokeWidth={2.2} />
                    )}
                  </span>
                  <strong className="tool-menu-label">
                    {g.label.replace(/ Tools$/, "")}
                    <span className="tool-menu-label-suffix"> Tools</span>
                    {groupIndex === 0 && badge > 0 && (
                      <span
                        className="tool-menu-badge"
                        aria-label={badge + " new draft decisions"}
                        style={{
                          marginLeft: 6,
                          minWidth: 18,
                          height: 18,
                          padding: "0 5px",
                          borderRadius: 9,
                          background: "var(--green)",
                          color: "#04210f",
                          fontSize: 11,
                          fontWeight: 800,
                          display: "inline-grid",
                          placeItems: "center",
                          verticalAlign: "middle",
                        }}
                      >
                        {badge}
                      </span>
                    )}
                  </strong>
                </span>
                <span className="tool-menu-caret">▾</span>
              </button>
              {open === g.label && (
                <div
                  id={menuId(g.label)}
                  data-tool-menu={g.label}
                  aria-labelledby={menuId(g.label) + "-trigger"}
                  className="tool-dropdown tool-dropdown-panel"
                  role="menu"
                  onKeyDown={e => menuKeys(e, g.label)}
                >
                  <div className="tool-dropdown-heading">
                    <div className="ey">{g.label}</div>
                    <span className="muted tool-dropdown-subtitle">
                      {isLocked ? `${draftClass} is locked · viewing only` : "Quick actions"}
                    </span>
                  </div>
                  <div className="tool-dropdown-list">
                    {g.items.map(i => {
                      const locked = isLocked && !VIEW_ONLY_TOOLS.has(i.id);
                      return (
                        <button
                          key={i.id}
                          role="menuitem"
                          className="tool-dropdown-action"
                          disabled={locked}
                          title={
                            locked
                              ? `Not available in ${draftClass}. Switch to ${activeDraftClass} to use this.`
                              : undefined
                          }
                          onClick={() => {
                            if (i.id === "add-player") {
                              setAddOpen(true);
                              setTool(null);
                            } else if (i.id === "new-player-watched") {
                              setWatchedOpen(true);
                              setTool(null);
                            } else if (i.id === "best-unwatched-player") {
                              setBestUnwatchedOpen(true);
                              setTool(null);
                            } else if (i.id === "reorder") {
                              setReorderOpen(true);
                              setTool(null);
                            } else if (i.id === "maybe") {
                              setMaybeOpen(true);
                              setTool(null);
                            } else if (i.id === "archive") {
                              setArchiveOpen(true);
                              setTool(null);
                            } else if (i.id === "declarations") {
                              setDeclarationsOpen(true);
                              setTool(null);
                            } else if (i.id === "combine-status") {
                              setCombineOpen(true);
                              setTool(null);
                            } else if (i.id === "compare") {
                              setCompareOpen(true);
                              setTool(null);
                            } else if (i.id === "mock-draft") {
                              setMockOpen(true);
                              setTool(null);
                            } else setTool(i);
                            setOpen(null);
                          }}
                        >
                          <span>
                            {i.label}
                            {i.id === "declarations" && badge > 0 && (
                              <span
                                style={{
                                  marginLeft: 8,
                                  padding: "1px 7px",
                                  borderRadius: 9,
                                  background: "var(--green)",
                                  color: "#04210f",
                                  fontSize: 11,
                                  fontWeight: 800,
                                }}
                              >
                                {badge} new
                              </span>
                            )}
                          </span>
                          <span aria-hidden="true" className="tool-dropdown-arrow">
                            {locked ? <Lock size={13} /> : "›"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {isLocked && (
        <div className="historical-source-bar">
          <div className="historical-source-control" role="group" aria-label={`Historical ${draftClass} source`}>
            <span className="historical-source-label">
              <Lock size={12} aria-hidden="true" />
              {draftClass} archive · view only
            </span>
            {sourceUrl && (
              <a className="historical-source-link" href={sourceUrl} target="_blank" rel="noreferrer">
                Original Google Sheet ↗
              </a>
            )}
          </div>
        </div>
      )}
      <AddPlayersModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onDone={() => {
          fetch("/api/players", { cache: "no-store" })
            .then(r => r.json())
            .then(x => {
              if (Array.isArray(x)) setPlayers(x);
            })
            .catch(() => {});
        }}
      />
      <NewPlayerWatchedModal
        open={watchedOpen}
        draftClass={draftClass}
        onClose={() => setWatchedOpen(false)}
        onDone={() => {
          fetch("/api/players", { cache: "no-store" })
            .then(r => r.json())
            .then(x => {
              if (Array.isArray(x)) setPlayers(x);
            })
            .catch(() => {});
        }}
      />
      <BestUnwatchedPlayerModal
        open={bestUnwatchedOpen}
        draftClass={draftClass}
        onClose={() => setBestUnwatchedOpen(false)}
      />
      <ReorderPlayersModal open={reorderOpen} onClose={() => setReorderOpen(false)} />
      <MaybeScoutModal
        open={maybeOpen}
        onClose={() => setMaybeOpen(false)}
        onDone={() => {
          fetch("/api/players", { cache: "no-store" })
            .then(r => r.json())
            .then(x => {
              if (Array.isArray(x)) setPlayers(x);
            })
            .catch(() => {});
        }}
      />
      <ArchivePlayerModal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onDone={() => {
          fetch("/api/players", { cache: "no-store" })
            .then(r => r.json())
            .then(x => {
              if (Array.isArray(x)) setPlayers(x);
            })
            .catch(() => {});
        }}
      />
      <DraftDeclarationsModal
        open={declarationsOpen}
        onClose={() => setDeclarationsOpen(false)}
        onDone={() => {
          fetch("/api/players", { cache: "no-store" })
            .then(r => r.json())
            .then(x => {
              if (Array.isArray(x)) setPlayers(x);
            })
            .catch(() => {});
        }}
      />
      <CombineStatusModal open={combineOpen} onClose={() => setCombineOpen(false)} />
      <ComparePlayersModal open={compareOpen} onClose={() => setCompareOpen(false)} />
      <MockDraftModal open={mockOpen} draftClass={draftClass} onClose={() => setMockOpen(false)} />
      {tool && (
        <div className="tool-modal-backdrop" onMouseDown={e => e.target === e.currentTarget && close()}>
          <div className="tool-modal">
            <div className="page-head">
              <div>
                <div className="ey">Rookie Draft Tool</div>
                <h2>{tool.label}</h2>
              </div>
              <button className="small ghost" onClick={close}>
                Close
              </button>
            </div>
            {tool.id === "transition-year" ? (
              <div>
                <div className="notice">
                  <strong>Year rollover</strong>
                  <br />
                  This is a one-way transition. It will preserve ${activeDraftClass} as a viewable archive, block edits
                  to its draft-class records, and make ${activeDraftClass + 1} the default working year.
                </div>
                <div className="card tool-transition-card">
                  <div className="ey">Current active class</div>
                  <div className="tool-transition-years">
                    <span>${activeDraftClass}</span>
                    <span aria-hidden="true" className="tool-transition-arrow">
                      →
                    </span>
                    <span>${activeDraftClass + 1}</span>
                  </div>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    Players, grades, scouting sessions, workflow tags, combine/all-star records, draft results, saved
                    games, and game notes tied to ${activeDraftClass} will become read-only.
                  </p>
                </div>
                {draftClass !== activeDraftClass && (
                  <div className="notice">Switch to the active ${activeDraftClass} class before running this tool.</div>
                )}
                <button
                  className="success"
                  disabled={transitioning || draftClass !== activeDraftClass}
                  onClick={transitionYear}
                >
                  {transitioning ? "Transitioning…" : `Lock ${activeDraftClass} + Switch to ${activeDraftClass + 1}`}
                </button>
              </div>
            ) : playerActions[tool.id] ? (
              <div>
                <select value={playerId} onChange={e => setPlayerId(e.target.value)}>
                  <option value="">Select player…</option>
                  {players
                    .filter(p => p.draft_class === draftClass)
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.position} · {p.name} · {p.college}
                      </option>
                    ))}
                </select>
                <button className="tool-spaced-top" onClick={playerRun}>
                  Apply
                </button>
              </div>
            ) : tool.id === "compare" ? (
              <div>
                <div className="grid">
                  <select value={playerId} onChange={e => setPlayerId(e.target.value)}>
                    <option value="">Player 1…</option>
                    {players
                      .filter(p => p.draft_class === draftClass)
                      .map(p => (
                        <option key={p.id} value={p.id}>
                          {p.position} · {p.name} · {p.college}
                        </option>
                      ))}
                  </select>
                  <select value={playerId2} onChange={e => setPlayerId2(e.target.value)}>
                    <option value="">Player 2…</option>
                    {players
                      .filter(p => p.draft_class === draftClass && String(p.id) !== playerId)
                      .map(p => (
                        <option key={p.id} value={p.id}>
                          {p.position} · {p.name} · {p.college}
                        </option>
                      ))}
                  </select>
                </div>
                {playerId && playerId2 && (
                  <table className="tool-compare-table">
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Pos</th>
                        <th>College</th>
                        <th>Scouting</th>
                        <th>Pre-Draft</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[playerId, playerId2].map(id => {
                        const p = players.find(x => String(x.id) === id),
                          g = gradeRows.find(x => String(x.id) === id);
                        return p ? (
                          <tr key={id}>
                            <td>
                              <span className="player-badge tool-compare-badge" style={schoolStyle(p.college)}>
                                {p.name}
                              </span>
                            </td>
                            <td>{p.position}</td>
                            <td>{p.college}</td>
                            <td>{g?.scoutingGrade == null ? "—" : grade2(Number(g.scoutingGrade))}</td>
                            <td>{g?.preDraftGrade == null ? "—" : grade2(Number(g.preDraftGrade))}</td>
                          </tr>
                        ) : null;
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            ) : tool.id === "reorder" ? (
              <div>
                <p className="muted">Move a player within the workbook-equivalent position / Maybe queue.</p>
                <select value={playerId} onChange={e => setPlayerId(e.target.value)}>
                  <option value="">Select player…</option>
                  {players
                    .filter(p => p.draft_class === draftClass && p.scouting_status !== "FINISHED")
                    .sort((a, b) => (a.watch_order || 0) - (b.watch_order || 0))
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.scouting_status === "MAYBE" ? "Maybe" : p.position} · {p.name}
                      </option>
                    ))}
                </select>
                <div className="row-actions tool-spaced-top">
                  <button onClick={() => moveRun("up")}>Move Up</button>
                  <button className="ghost" onClick={() => moveRun("down")}>
                    Move Down
                  </button>
                </div>
              </div>
            ) : tool.id === "combine-refresh" ? (
              <div>
                <p className="muted">
                  Refreshes {draftClass} NFL Combine measurements for QB, RB, WR and TE profiles. Run this manually
                  after combine testing is published; matching players update across every scouting Combine tab.
                </p>
                {combineStatus?.refreshedAt && (
                  <div className="notice">
                    Last refresh: {new Date(combineStatus.refreshedAt).toLocaleString()} · {combineStatus.updated || 0}{" "}
                    matched · {combineStatus.unmatched ?? combineStatus.unmatchedCount ?? 0} unmatched.
                  </div>
                )}
                <button onClick={combineRefreshRun}>Refresh Combine Data</button>
              </div>
            ) : ["fix-formatting", "transfer-portal"].includes(tool.id) ? (
              <div>
                <p className="muted">
                  The web app derives player colors from current college data, so this checks for college names that
                  cannot resolve to the workbook color map instead of rewriting cell formatting.
                </p>
                <button onClick={auditRun}>Run Check</button>
              </div>
            ) : tool.id === "sort-scouting" ? (
              <div>
                <p className="muted">
                  Sorts each position by the workbook grade order while preserving the player/commentary record as one
                  unit.
                </p>
                <button onClick={() => simpleRun("/api/scouting-sort", "Scouting sort")}>Run</button>
              </div>
            ) : ["declarations", "combine-status", "all-star"].includes(tool.id) ? (
              <div>
                <select value={playerId} onChange={e => setPlayerId(e.target.value)}>
                  <option value="">Select player…</option>
                  {players
                    .filter(p => p.draft_class === draftClass)
                    .map(p => (
                      <option key={p.id} value={p.id}>
                        {p.position} · {p.name} · {p.college}
                      </option>
                    ))}
                </select>
                <select className="tool-spaced-top" value={choice} onChange={e => setChoice(e.target.value)}>
                  <option value="">Select value…</option>
                  {(tool.id === "all-star"
                    ? ["None", "Senior Bowl", "Shrine Bowl", "Hula Bowl", "American Bowl"]
                    : ["Yes", "No"]
                  ).map(x => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <button
                  className="tool-spaced-top"
                  onClick={() =>
                    evalRun(
                      tool.id === "declarations"
                        ? "Early Declare"
                        : tool.id === "combine-status"
                          ? "Combine Invite?"
                          : "All Star Game?",
                    )
                  }
                >
                  Apply
                </button>
              </div>
            ) : tool.id === "ncaa-stats" ? (
              <div>
                <p className="muted">
                  Fetches the live NCAA.com FBS passing and rushing tables using the same pages, team-name normalization
                  and stat mapping as the Apps Script.
                </p>
                <button onClick={collegeRun}>Run</button>
              </div>
            ) : (
              <div className="notice">
                This command is being translated from its Apps Script workflow. It is intentionally not redirected to
                another page; the final version will execute here as a popup or automated task.
              </div>
            )}
            {msg && <div className="notice">{msg}</div>}
          </div>
        </div>
      )}
    </>
  );
}
