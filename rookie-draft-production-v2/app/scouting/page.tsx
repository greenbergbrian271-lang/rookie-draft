"use client";
import { grade2 } from "@/lib/format-number";
import { Fragment, useEffect, useMemo, useState } from "react";
import NewPlayerWatchedModal from "@/components/NewPlayerWatchedModal";
import { schoolStyle } from "@/lib/school-colors";
import { preDraftGrade, workbookScoutingGrade } from "@/lib/scouting-formulas";
import PlayerName from "@/components/PlayerName";
import QBScoutingWorkspace from "./QBScoutingWorkspace";
import RBScoutingWorkspace from "./RBScoutingWorkspace";
import TEScoutingWorkspace from "./TEScoutingWorkspace";
import WRScoutingWorkspace from "./WRScoutingWorkspace";
import { useDraftClass } from "@/lib/use-draft-class";
import { loadColleges, prefetchSessions, resetScoutingCache } from "./scouting-cache";
import { ScrollToTopButton, CompactPositionTabs } from "./ScoutingShared";
import HistoricalScoutingWorkspace from "./HistoricalScoutingWorkspace";
type Pos = "QB" | "RB" | "WR" | "TE";
type Player = {
  id: string | number;
  name: string;
  position: Pos;
  college?: string;
  draft_class: number;
  scouting_status: string;
  watch_order?: number;
};
const norm = (s: any) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];
const HEAD: Record<Pos, string[]> = {
  QB: [
    "Position Rank",
    "Player, College",
    "Player",
    "College",
    "Age",
    "Class",
    "Games watched",
    "Expected Role",
    "Draft Projection",
    "Draft Adjusted Final Grade",
    "Draft Result",
    "Team Score (10)",
    "Draft Capital Score (10)",
    "Pre-Draft Grade",
    "Scouting Grade",
    "Arm Strength",
    "Arm Velocity",
    "Accuracy",
    "Decision Making",
    "Poise + OOS",
    "Mechanics",
    "Mobility",
    "Leadership",
    "Size",
    "Career Starts",
    "Career Attempts",
    "Career Max YPG",
    "Injury Concerns",
    "Off-Field?",
    "All Star Game?",
    "Combine Invite?",
    "Games",
    "Completions",
    "Attempts",
    "Completion %",
    "Yards",
    "Yards/Attempt",
    "Touchdowns",
    "Interceptions",
    "Rushes",
    "Yards",
    "Yards/Attempt",
    "Touchdowns",
    "Analytical Grade",
    "ADOT",
    "QBR",
    "Adjusted Y/A",
    "Screen %",
    "ADJ Comp %",
    "Clean Comp %",
    "Big Time Throws",
    "BTT %",
    "TO Worthy Plays",
    "TWP %",
    "Time to Throw",
    "Allowed Press. %",
    "20+ Comp %",
    "PA BTT %",
    "Pressure-to-Sack %",
    "Pressured ADJ%",
    "Pressured BTT%",
    "Pressured TWP%",
    "Scrambles",
    "Scramble Yards",
    "Yards/Scramble",
    "Rush Yard %",
    "Press. Scrambles",
    "Clean Scramble %",
    "Combine/Pro Day Grade",
    "Height",
    "Weight",
    "BMI",
    "40 Yard Dash",
    "Speed Score",
    "Broad Jump",
  ],
  RB: [
    "Position Rank",
    "Player, College",
    "Player",
    "College",
    "Age",
    "Class",
    "Early Declare",
    "Games watched",
    "Expected Role",
    "Draft Projection",
    "Draft Adjusted Final Grade",
    "Draft Result",
    "Team Score (10)",
    "Draft Capital Score (10)",
    "Pre-Draft Grade",
    "Scouting Grade",
    "Ball Carrier Vision",
    "Carrying",
    "Elusiveness",
    "Big Play Speed",
    "Patience",
    "Contact Balance",
    "Effort",
    "Receiving Skills",
    "Pass Blocking",
    "Special Teams?",
    "Injury Concerns",
    "Off-Field?",
    "All Star Game?",
    "Combine Invite?",
    "Production Grade",
    "Games",
    "Carries",
    "Rush Yards",
    "Yards/Carry",
    "Touchdowns",
    "Receptions",
    "Rec Yards",
    "Yards/Reception",
    "Touchdowns",
    "Yards/Touch",
    "Rush Yards",
    "Rush TDs",
    "Rec Yards",
    "Rec TDs",
    "YPTP",
    "Rec Share %",
    "Dom Rtg",
    "FR + Soph Rush Yd",
    "Single Season Rec",
    "Career Rec",
    "Analytical Grade",
    "Fumble Grade",
    "Elusive Rating",
    "MTFs",
    "Breakaway Runs",
    "Breakaway Yards",
    "Breakaway %",
    "Rush 1st Downs",
    "1st Downs/ATT",
    "YAC/ATT",
    "MTF/Att",
    "YPRR",
    "YAC/Rec",
    "ADOT",
    "Rec 1st Downs",
    "1st Downs/Tgt",
    "Pass Block Grade",
    "Combine/Pro Day Score",
    "Height",
    "Weight",
    "BMI",
    "40 Yard Dash",
    "Speed Score",
    "Broad Jump",
  ],
  WR: [
    "Position Rank",
    "Player, College",
    "Player",
    "College",
    "Age",
    "Class",
    "Early Declare?",
    "Games Watched",
    "Expected Role",
    "Draft Projection",
    "Draft Adjusted Final Grade",
    "Draft Result",
    "Team Score (10)",
    "Draft Capital Score (10)",
    "Pre-Draft Grade",
    "Scouting Grade",
    "Catching",
    "Route Running",
    "Elusiveness",
    "Game Speed",
    "Competitiveness",
    "Size",
    "Blocking",
    "Special Teams",
    "Injury Concerns",
    "Off-Field?",
    "All Star Game?",
    "Combine Invite?",
    "Production Grade",
    "Games",
    "Receptions",
    "Targets",
    "Yards",
    "Yards/Rec",
    "Yards/Tgt",
    "Touchdowns",
    "Target %",
    "Catch %",
    "Pass Attempts",
    "Pass Yards",
    "Pass TDs",
    "YPTPA",
    "Weightd Dom Rtg",
    "Dom Rtg",
    "Max FR / SO Yds",
    "Max FR / SO TDs",
    "Analytical Grade",
    "Drop %",
    "Catch in Traffic %",
    "1st Downs",
    "1st Downs / Tgt",
    "Targets/Route",
    "1st Downs/Route",
    "Y/RR",
    "Y/RR vs Man",
    "Y/RR vs Zone",
    "Contested Target %",
    "Air Yards %",
    "YAC/Rec",
    "MTFs",
    "Yards/Rec",
    "ADOT",
    "Screen %",
    "Catches in Traffic",
    "Run Block Grade",
    "Combine/Pro Day Grade",
    "Height",
    "Weight",
    "BMI",
    "Hand Size",
    "40 Yard Dash",
    "Speed Score",
    "Vertical",
  ],
  TE: [
    "Position Rank",
    "Player, College",
    "Player",
    "College",
    "Age",
    "Class",
    "Early Declare",
    "Games watched",
    "Expected Role",
    "Draft Projection",
    "Draft Adjusted Final Grade",
    "Draft Result",
    "Team Score (10)",
    "Draft Capital Score (10)",
    "Pre-Draft Grade",
    "Scouting Grade",
    "Catching",
    "Route Running",
    "Blocking",
    "Athleticism",
    "Competitiveness",
    "Size",
    "Versatility",
    "Special Teams",
    "Injury Concerns",
    "Off-Field?",
    "All Star Game?",
    "Combine Invite?",
    "Production Grade",
    "Games",
    "Receptions",
    "Targets",
    "Yards",
    "Yards/Rec",
    "Yards/Tgt",
    "Touchdowns",
    "Target %",
    "Catch %",
    "Pass Attempts",
    "Pass Yards",
    "Pass TDs",
    "YPTPA",
    "Weighted Dom Rtg",
    "Dom Rtg",
    "Max Yds/Rec",
    "Analytical Grade",
    "Drop %",
    "Catch in Traffic %",
    "1st Downs",
    "1st Downs / Tgt",
    "Y/RR",
    "Y/RR vs Man",
    "Y/RR vs Zone",
    "Air Yard %",
    "YAC/Rec",
    "MTFs",
    "Yards/Rec",
    "ADOT",
    "Catches in Traffic",
    "Inline Snap %",
    "Slot Snap %",
    "Wide Snap %",
    "Run Block Grade",
    "Pass Block Grade",
    "Combine/Pro Day Grade",
    "Height",
    "Weight",
    "BMI",
    "Hand Size",
    "40 Yard Dash",
    "Speed Score",
    "Bench Reps",
  ],
};
const FILM: Record<Pos, string[]> = {
  QB: [
    "Arm Strength",
    "Arm Velocity",
    "Accuracy",
    "Decision Making",
    "Poise + OOS",
    "Mechanics",
    "Mobility",
    "Leadership",
    "Size",
  ],
  RB: [
    "Ball Carrier Vision",
    "Carrying",
    "Elusiveness",
    "Big Play Speed",
    "Patience",
    "Contact Balance",
    "Effort",
    "Receiving Skills",
    "Pass Blocking",
  ],
  WR: ["Catching", "Route Running", "Elusiveness", "Game Speed", "Competitiveness", "Size", "Blocking"],
  TE: ["Catching", "Route Running", "Blocking", "Athleticism", "Competitiveness", "Size", "Versatility"],
};
const MANUAL = new Set([
  "Games watched",
  "Games Watched",
  "Expected Role",
  "Archetype",
  "Draft Projection",
  "Career Starts",
  "Career Attempts",
  "Career Max YPG",
  "Injury Concerns",
  "Off-Field?",
  "All Star Game?",
  "Combine Invite?",
  "Special Teams?",
  "Special Teams",
]);
const OPT: Record<string, string[]> = {
  "Injury Concerns": ["No", "Short Term", "Long Term"],
  "Off-Field?": ["No", "Character", "Arrest"],
  "All Star Game?": ["None", "Senior Bowl", "Shrine Bowl", "Hula Bowl", "American Bowl"],
  "Combine Invite?": ["None", "Yes", "No"],
  "Early Declare": ["No", "Yes"],
  "Early Declare?": ["No", "Yes"],
  "Special Teams?": ["No", "Yes"],
  "Special Teams": ["No", "Yes"],
};
type HeaderGroup = { label: string; start: number; count: number; key: string };
const GROUPS: Record<Pos, HeaderGroup[]> = {
  QB: [
    { label: "QB", start: 0, count: 3, key: "group-info" },
    { label: "Player Information", start: 3, count: 6, key: "group-info" },
    { label: "Draft Adjusted Final Grade", start: 9, count: 1, key: "group-final" },
    { label: "Post Draft Adjustments", start: 10, count: 3, key: "group-final" },
    { label: "Pre-Draft Grade", start: 13, count: 1, key: "group-pre" },
    { label: "Scouting Grade", start: 14, count: 1, key: "group-scout" },
    { label: "Scouting", start: 15, count: 16, key: "group-scout" },
    { label: "2025 Stats", start: 31, count: 12, key: "group-stats" },
    { label: "Analytical Grade", start: 43, count: 1, key: "group-analytical" },
    { label: "Analytical Stats", start: 44, count: 24, key: "group-analytical" },
    { label: "Combine/Pro Day Grade", start: 68, count: 1, key: "group-combine" },
    { label: "Combine/Pro Day Results", start: 69, count: 6, key: "group-combine" },
  ],
  RB: [
    { label: "RB", start: 0, count: 2, key: "group-info" },
    { label: "Player Information", start: 2, count: 8, key: "group-info" },
    { label: "Draft Adjusted Final Grade", start: 10, count: 1, key: "group-final" },
    { label: "Post Draft Adjustments", start: 11, count: 3, key: "group-final" },
    { label: "Pre-Draft Grade", start: 14, count: 1, key: "group-pre" },
    { label: "Scouting Grade", start: 15, count: 1, key: "group-scout" },
    { label: "Scouting", start: 16, count: 14, key: "group-scout" },
    { label: "Production Grade", start: 30, count: 1, key: "group-production" },
    { label: "2025 Stats", start: 31, count: 10, key: "group-stats" },
    { label: "Team Stats", start: 41, count: 4, key: "group-stats" },
    { label: "Production", start: 45, count: 3, key: "group-production" },
    { label: "Career Production", start: 48, count: 3, key: "group-production" },
    { label: "Analytical Grade", start: 51, count: 1, key: "group-analytical" },
    { label: "Analytical Stats", start: 52, count: 16, key: "group-analytical" },
    { label: "Combine/Pro Day Score", start: 68, count: 1, key: "group-combine" },
    { label: "Combine/Pro Day Results", start: 69, count: 6, key: "group-combine" },
  ],
  WR: [
    { label: "WR", start: 0, count: 2, key: "group-info" },
    { label: "Player Information", start: 2, count: 8, key: "group-info" },
    { label: "Draft Adjusted Final Grade", start: 10, count: 1, key: "group-final" },
    { label: "Post Draft Adjustments", start: 11, count: 3, key: "group-final" },
    { label: "Pre-Draft Grade", start: 14, count: 1, key: "group-pre" },
    { label: "Scouting Grade", start: 15, count: 1, key: "group-scout" },
    { label: "Scouting", start: 16, count: 12, key: "group-scout" },
    { label: "Production Grade", start: 28, count: 1, key: "group-production" },
    { label: "2025 Stats", start: 29, count: 9, key: "group-stats" },
    { label: "Team Stats", start: 38, count: 3, key: "group-stats" },
    { label: "Production", start: 41, count: 5, key: "group-production" },
    { label: "Analytical Grade", start: 46, count: 1, key: "group-analytical" },
    { label: "Analytical Stats", start: 47, count: 18, key: "group-analytical" },
    { label: "Combine/Pro Day Grade", start: 65, count: 1, key: "group-combine" },
    { label: "Combine/Pro Day Results", start: 66, count: 7, key: "group-combine" },
  ],
  TE: [
    { label: "TE", start: 0, count: 2, key: "group-info" },
    { label: "Player Information", start: 2, count: 8, key: "group-info" },
    { label: "Draft Adjusted Final Grade", start: 10, count: 1, key: "group-final" },
    { label: "Post Draft Adjustments", start: 11, count: 3, key: "group-final" },
    { label: "Pre-Draft Grade", start: 14, count: 1, key: "group-pre" },
    { label: "Scouting Grade", start: 15, count: 1, key: "group-scout" },
    { label: "Scouting", start: 16, count: 12, key: "group-scout" },
    { label: "Production Grade", start: 28, count: 1, key: "group-production" },
    { label: "2025 Stats", start: 29, count: 9, key: "group-stats" },
    { label: "Team Stats", start: 38, count: 3, key: "group-stats" },
    { label: "Production", start: 41, count: 4, key: "group-production" },
    { label: "Analytical Grade", start: 45, count: 1, key: "group-analytical" },
    { label: "Analytical Stats", start: 46, count: 18, key: "group-analytical" },
    { label: "Combine/Pro Day Grade", start: 64, count: 1, key: "group-combine" },
    { label: "Combine/Pro Day Results", start: 65, count: 7, key: "group-combine" },
  ],
};
function clsAt(pos: Pos, i: number) {
  return GROUPS[pos].find(g => i >= g.start && i < g.start + g.count)?.key || "group-info";
}
export default function Page() {
  const draftClass = useDraftClass();
  const [pos, setPos] = useState<Pos>("QB"),
    [rows, setRows] = useState<Player[]>([]),
    [vals, setVals] = useState<Record<string, any>>({}),
    [imports, setImports] = useState<Record<string, any[]>>({}),
    [glossary, setGlossary] = useState<any[][]>([]),
    [watchedOpen, setWatchedOpen] = useState(false),
    [priorReports, setPriorReports] = useState<Record<string, any>>({}),
    [dataLoading, setDataLoading] = useState(true),
    [targetPlayerId, setTargetPlayerId] = useState("");
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search),
      q = qs.get("pos") as Pos | null,
      target = qs.get("playerId") || "";
    if (q && POSITIONS.includes(q)) setPos(q);
    if (target) setTargetPlayerId(target);
  }, []);
  useEffect(() => {
    fetch("/api/scouting-glossary", { cache: "no-store" })
      .then(r => r.json())
      .then(j => setGlossary(Array.isArray(j?.rows) ? j.rows : []))
      .catch(() => {});
    Promise.all(
      POSITIONS.map(async p => [
        p,
        (
          await fetch("/api/player-data?position=" + p + "&draftClass=" + encodeURIComponent(String(draftClass)), {
            cache: "no-store",
          })
            .then(r => r.json())
            .catch(() => ({ rows: [] }))
        ).rows || [],
      ]),
    ).then(x => setImports(Object.fromEntries(x)));
  }, [draftClass]);
  useEffect(() => {
    setVals({});
    setPriorReports({});
    setDataLoading(true);
    Promise.all([
      fetch("/api/players", { cache: "no-store" }).then(r => r.json()),
      fetch(`/api/evaluations?draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => r.json())
        .catch(() => []),
      fetch(`/api/returning-player?draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => r.json())
        .catch(() => ({ reports: [] })),
    ])
      .then(([ps, es, history]) => {
        if (!Array.isArray(ps)) return;
        setRows(ps);
        const n: any = {};
        if (Array.isArray(es))
          for (const e of es)
            n[e.player_id + "|" + e.category] =
              e.category === "__COMMENTARY__" ? e.commentary || "" : (e.value ?? e.commentary ?? "");
        setVals(n);
        const reports = Array.isArray(history?.reports) ? history.reports : [],
          sheetReports = Array.isArray(history?.sheetReports) ? history.sheetReports : [];
        const grouped: Record<string, any[]> = {};
        for (const x of [...reports, ...sheetReports]) {
          const k = String(x.playerId);
          const list = (grouped[k] ||= []);
          if (!list.some((y: any) => Number(y.fromDraftClass) === Number(x.fromDraftClass))) list.push(x);
        }
        for (const k in grouped)
          grouped[k].sort((a: any, b: any) => Number(b.fromDraftClass) - Number(a.fromDraftClass));
        setPriorReports(grouped);
      })
      .finally(() => setDataLoading(false));
  }, [draftClass]);
  useEffect(() => {
    void prefetchSessions(draftClass);
    void loadColleges();
    return () => resetScoutingCache();
  }, [draftClass]);
  useEffect(() => {
    const refresh = () => {
      fetch("/api/players", { cache: "no-store" })
        .then(r => r.json())
        .then(ps => Array.isArray(ps) && setRows(ps))
        .catch(() => {});
    };
    window.addEventListener("rookie-draft:players-changed", refresh);
    return () => window.removeEventListener("rookie-draft:players-changed", refresh);
  }, []);
  const watchedPlayers = useMemo(
    () =>
      rows
        .filter(x => x.draft_class === draftClass && x.position === pos && x.scouting_status === "WATCHED")
        .sort((a, b) => (a.watch_order || 0) - (b.watch_order || 0)),
    [rows, pos, draftClass],
  );
  const players = watchedPlayers;
  useEffect(() => {
    if (dataLoading || !targetPlayerId) return;
    let cancelled = false;
    const jump = () => {
      if (cancelled) return false;
      const el = document.getElementById(pos.toLowerCase() + "-eval-" + targetPlayerId);
      if (!el) return false;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("data-health-target");
      window.setTimeout(() => el.classList.remove("data-health-target"), 2200);
      return true;
    };
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts++;
      if (jump() || attempts > 12) window.clearInterval(timer);
    }, 100);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [dataLoading, pos, targetPlayerId, players.length]);
  useEffect(() => {
    const ids = rows
      .filter(x => x.draft_class === draftClass && ["WATCHED", "FINISHED", "MAYBE"].includes(x.scouting_status))
      .map(x => String(x.id));
    try {
      sessionStorage.setItem("rookie-draft:scouting-sheet-player-ids", JSON.stringify(Array.from(new Set(ids))));
    } catch {}
  }, [rows, draftClass]);

  async function save(p: Player, cat: string, value: any) {
    setVals(v => ({ ...v, [p.id + "|" + cat]: value }));
    const r = await fetch("/api/evaluations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        playerId: p.id,
        category: cat,
        value: typeof value === "number" ? value : null,
        commentary: typeof value === "number" ? null : String(value),
      }),
    });
    if (!r.ok) throw new Error("Could not save evaluation");
    return r.json();
  }
  function grade(p: Player) {
    const fields: any = {};
    for (const h of HEAD[pos]) fields[h] = vals[p.id + "|" + h];
    return workbookScoutingGrade(
      pos,
      FILM[pos].map(h => Number(vals[p.id + "|" + h])),
      fields,
      glossary.length ? glossary : undefined,
    );
  }
  function cell(p: Player, h: string, i: number) {
    const imp =
        (imports[pos] || []).find(
          (x: any) =>
            norm(x.Player) === norm(p.name) || norm(x["Player, College"]) === norm(p.name + ", " + (p.college || "")),
        ) || {},
      k = p.id + "|" + h,
      v = vals[k] ?? "";
    const imported = imp[h] ?? imp[h.replace("Watched", "watched")] ?? imp[h.replace("Weightd", "Weighted")];
    if (i === 0)
      return (
        <b>
          {pos} {players.indexOf(p) + 1}
        </b>
      );
    if (i === 1)
      return (
        <div className="college-cell" style={schoolStyle(p.college)}>
          <b>
            {p.name}, {p.college}
          </b>
        </div>
      );
    if (i === 2) return <PlayerName id={p.id}>{p.name}</PlayerName>;
    if (i === 3) return p.college || "";
    if (h === "Age" || h === "Class" || h === "Early Declare" || h === "Early Declare?")
      return imported ?? vals[k] ?? "—";
    if (h === "Scouting Grade") {
      const g = grade(p);
      return g == null ? "—" : grade2(g);
    }
    if (h === "Pre-Draft Grade") {
      const g = grade(p);
      return g == null
        ? "—"
        : preDraftGrade(
            pos,
            g,
            null,
            null,
            vals[p.id + "|Early Declare"] ?? vals[p.id + "|Early Declare?"] ?? false,
            glossary.length ? glossary : undefined,
          ).toFixed(2);
    }
    if (FILM[pos].includes(h))
      return (
        <input
          type="number"
          step=".1"
          value={v}
          onChange={e => setVals(x => ({ ...x, [k]: e.target.value }))}
          onBlur={e => save(p, h, Number(e.target.value))}
        />
      );
    if (MANUAL.has(h)) {
      if (OPT[h])
        return (
          <select value={v} onChange={e => save(p, h, e.target.value)}>
            {OPT[h].map(o => (
              <option key={o}>{o}</option>
            ))}
          </select>
        );
      return (
        <input
          value={v}
          onChange={e => setVals(x => ({ ...x, [k]: e.target.value }))}
          onBlur={e => save(p, h, e.target.value)}
        />
      );
    }
    return imported ?? vals[k] ?? "—";
  }
  if (draftClass < 2027) return <HistoricalScoutingWorkspace draftClass={draftClass} />;
  if (dataLoading)
    return (
      <>
        <div className="page-head">
          <div>
            <span className="ey">{draftClass} Scouting Workspace</span>
            <h1>Scouting</h1>
            <p className="muted">Loading players, grades and analysis data…</p>
          </div>
          <span className="status">Connecting…</span>
        </div>
        <div className="loading-card-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <div className="loading-card wide" key={i}>
              <i />
              <span />
              <span />
            </div>
          ))}
        </div>
      </>
    );
  const groups = GROUPS[pos];
  if (pos === "QB")
    return (
      <>
        <div className="page-head">
          <div>
            <span className="ey">{draftClass} Scouting Workspace</span>
            <h1>QB Scouting</h1>
            <p className="muted">
              Film-first quarterback evaluation with weighted film grades, direct data joins and an audit-friendly
              analytics view.
            </p>
          </div>
          <span className="status cloud">● Editable + cloud saved</span>
        </div>
        <NewPlayerWatchedModal
          open={watchedOpen}
          draftClass={draftClass}
          onClose={() => setWatchedOpen(false)}
          onDone={() => location.reload()}
        />
        <div className="tabs scouting-position-tabs">
          {POSITIONS.map(x => (
            <button
              key={x}
              className={`scouting-position-tab pos-${x.toLowerCase()} ${x === pos ? "active" : "ghost"}`}
              onClick={() => setPos(x)}
            >
              {x} Scouting
            </button>
          ))}
        </div>
        <QBScoutingWorkspace
          players={players}
          vals={vals}
          setVals={setVals}
          imports={imports.QB || []}
          glossary={glossary}
          draftClass={draftClass}
          priorReports={priorReports}
          onSave={save}
          onAdd={() => setWatchedOpen(true)}
        />
        <ScrollToTopButton />
        <CompactPositionTabs positions={POSITIONS} pos={pos} onChange={setPos} />
      </>
    );
  if (pos === "RB")
    return (
      <>
        <div className="page-head">
          <div>
            <span className="ey">{draftClass} Scouting Workspace</span>
            <h1>RB Scouting</h1>
            <p className="muted">
              Film-first running back evaluation with scouting, production, analytical and combine grades in one
              workspace.
            </p>
          </div>
          <span className="status cloud">● Editable + cloud saved</span>
        </div>
        <NewPlayerWatchedModal
          open={watchedOpen}
          draftClass={draftClass}
          onClose={() => setWatchedOpen(false)}
          onDone={() => location.reload()}
        />
        <div className="tabs scouting-position-tabs">
          {POSITIONS.map(x => (
            <button
              key={x}
              className={`scouting-position-tab pos-${x.toLowerCase()} ${x === pos ? "active" : "ghost"}`}
              onClick={() => setPos(x)}
            >
              {x} Scouting
            </button>
          ))}
        </div>
        <RBScoutingWorkspace
          players={players}
          vals={vals}
          setVals={setVals}
          imports={imports.RB || []}
          glossary={glossary}
          draftClass={draftClass}
          priorReports={priorReports}
          onSave={save}
          onAdd={() => setWatchedOpen(true)}
        />
        <ScrollToTopButton />
        <CompactPositionTabs positions={POSITIONS} pos={pos} onChange={setPos} />
      </>
    );
  if (pos === "WR")
    return (
      <>
        <div className="page-head">
          <div>
            <span className="ey">{draftClass} Scouting Workspace</span>
            <h1>WR Scouting</h1>
            <p className="muted">
              Film-first wide receiver evaluation with scouting, production, analytical and combine grades in one
              workspace.
            </p>
          </div>
          <span className="status cloud">● Editable + cloud saved</span>
        </div>
        <NewPlayerWatchedModal
          open={watchedOpen}
          draftClass={draftClass}
          onClose={() => setWatchedOpen(false)}
          onDone={() => location.reload()}
        />
        <div className="tabs scouting-position-tabs">
          {POSITIONS.map(x => (
            <button
              key={x}
              className={`scouting-position-tab pos-${x.toLowerCase()} ${x === pos ? "active" : "ghost"}`}
              onClick={() => setPos(x)}
            >
              {x} Scouting
            </button>
          ))}
        </div>
        <WRScoutingWorkspace
          players={players}
          vals={vals}
          setVals={setVals}
          imports={imports.WR || []}
          glossary={glossary}
          draftClass={draftClass}
          priorReports={priorReports}
          onSave={save}
          onAdd={() => setWatchedOpen(true)}
        />
        <ScrollToTopButton />
        <CompactPositionTabs positions={POSITIONS} pos={pos} onChange={setPos} />
      </>
    );
  if (pos === "TE")
    return (
      <>
        <div className="page-head">
          <div>
            <span className="ey">{draftClass} Scouting Workspace</span>
            <h1>TE Scouting</h1>
            <p className="muted">
              Film-first tight end evaluation with scouting, production, analytical and combine grades in one workspace.
            </p>
          </div>
          <span className="status cloud">● Editable + cloud saved</span>
        </div>
        <NewPlayerWatchedModal
          open={watchedOpen}
          draftClass={draftClass}
          onClose={() => setWatchedOpen(false)}
          onDone={() => location.reload()}
        />
        <div className="tabs scouting-position-tabs">
          {POSITIONS.map(x => (
            <button
              key={x}
              className={`scouting-position-tab pos-${x.toLowerCase()} ${x === pos ? "active" : "ghost"}`}
              onClick={() => setPos(x)}
            >
              {x} Scouting
            </button>
          ))}
        </div>
        <TEScoutingWorkspace
          players={players}
          vals={vals}
          setVals={setVals}
          imports={imports.TE || []}
          glossary={glossary}
          draftClass={draftClass}
          priorReports={priorReports}
          onSave={save}
          onAdd={() => setWatchedOpen(true)}
        />
        <ScrollToTopButton />
        <CompactPositionTabs positions={POSITIONS} pos={pos} onChange={setPos} />
      </>
    );
  return null;
}
