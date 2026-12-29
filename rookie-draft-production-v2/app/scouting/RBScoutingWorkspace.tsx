"use client";
import { num2, capDecimals, grade2 } from "@/lib/format-number";
import { GameNoteField, NewGameForm } from "./GameNoteField";
import { cachedColleges, loadColleges, loadSessions, rememberSessions, seedSessions } from "./scouting-cache";

import { useEffect, useMemo, useState } from "react";
import { schoolStyle } from "@/lib/school-colors";
import { combineGrade, percentRankInc } from "@/lib/combine-formulas";
import {
  draftAdjustedFinalGrade,
  glossaryNumber,
  preDraftGrade,
  workbookScoutingGrade,
  type GlossaryRows,
} from "@/lib/scouting-formulas";
import { rbAnalyticalGrade } from "@/lib/analytical-grades";
import { rbProductionGrade } from "@/lib/rb-grades";
import { usePlayerProfile } from "@/components/PlayerProfile";
import PriorFilmReport from "@/components/PriorFilmReport";
import {
  ConstrainedField,
  keepOwnProjection,
  useNflse,
  scoutInput,
  DRAFT_PROJECTION_OPTIONS,
  DraftAdjustmentPanel,
  EarlyDeclareField,
  CombineTestingSection,
  ScoutingPlayerHero,
  MultiSelectField,
  PercentileMetricCard,
  earlyDeclareStatus,
  resolveDraftContext,
  useDraftFeed,
  GradeSlider,
  useGradeMemo,
  useRankLock,
  RankLockBar,
} from "./ScoutingShared";
import PlayerComps from "@/components/PlayerComps";

type Player = {
  id: string | number;
  name: string;
  position: "QB" | "RB" | "WR" | "TE";
  college?: string;
  draft_class: number;
  scouting_status: string;
  watch_order?: number;
  headshot_url?: string;
  jersey_number?: string;
};
type Session = {
  id: string | number;
  opponent?: string | null;
  raw_notes?: string | null;
  game_date?: string | null;
  overall_writeup?: string | null;
  legacy?: boolean;
};
type Mode = "Evaluate" | "Compare";
type Tab = "Film" | "Production" | "Analytics" | "Combine" | "Draft" | "Comps";
type Props = {
  players: Player[];
  vals: Record<string, any>;
  setVals: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  imports: any[];
  glossary: any[][];
  onSave: (p: Player, category: string, value: any) => Promise<any>;
  onAdd: () => void;
  demoMode?: boolean;
  draftClass?: number;
  priorReports?: Record<string, any>;
  archiveMode?: boolean;
  gradeOverrides?: Record<string, any>;
};

const FILM = [
  "Ball Carrier Vision",
  "Carrying",
  "Elusiveness",
  "Big Play Speed",
  "Patience",
  "Contact Balance",
  "Effort",
  "Receiving Skills",
  "Pass Blocking",
] as const;
const ROLE_OPTIONS = [
  "RB1",
  "RB2",
  "Rotation Back",
  "Thumper Back",
  "Receiving Back",
  "Change-of-Pace",
  "Developmental",
  "Special Teams / Depth",
] as const;
const PROJECTION_OPTIONS = DRAFT_PROJECTION_OPTIONS;
const ARCHETYPE_OPTIONS = ["Elusive Back", "Power Back", "Speed Back", "Receiving Back"] as const;
const ADJUSTMENTS = [
  ["Special Teams?", ["No", "Yes"]],
  ["Injury Concerns", ["No", "Short Term", "Long Term"]],
  ["Off-Field?", ["No", "Character", "Arrest"]],
  ["All Star Game?", ["None", "Senior Bowl", "Shrine Bowl", "Hula Bowl", "American Bowl"]],
  ["Combine Invite?", ["None", "Yes", "No"]],
] as const;
const ANALYTICS = [
  { label: "Fumble Grade", sheet: "BA", pct: false },
  { label: "Elusive Rating", sheet: "BB", pct: false },
  { label: "MTFs", sheet: "BC", pct: false },
  { label: "Breakaway Runs", sheet: "BD", pct: false },
  { label: "Breakaway Yards", sheet: "BE", pct: false },
  { label: "Breakaway %", sheet: "BF", pct: true },
  { label: "Rush 1st Downs", sheet: "BG", pct: false },
  { label: "1st Downs/ATT", sheet: "BH", pct: true },
  { label: "YAC/ATT", sheet: "BI", pct: false },
  { label: "MTF/Att", sheet: "BJ", pct: true },
  { label: "Y/RR", sheet: "BK", pct: false },
  { label: "YAC/Rec", sheet: "BL", pct: false },
  { label: "ADOT", sheet: "BM", pct: false },
  { label: "Rec First Downs", sheet: "BN", pct: false },
  { label: "1st Downs/Tgt", sheet: "BO", pct: true },
  { label: "Pass Block Grade", sheet: "BP", pct: false },
] as const;
const STATS = [
  ["Games", "Games", false],
  ["Carries", "Carries", false],
  ["Rush Yards", "Rush Yards", false],
  ["Yards / Carry", "Yards/Carry", false],
  ["Rush TD", "Rush Touchdowns", false],
  ["Receptions", "Receptions", false],
  ["Rec Yards", "Rec Yards", false],
  ["Yards / Reception", "Yards/Reception", false],
  ["Rec TD", "Rec Touchdowns", false],
  ["Yards / Touch", "Yards/Touch", false],
] as const;

const norm = (v: any) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
function num(v: any, pct = false) {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim(),
    n = Number(s.replace(/[%,$]/g, "").replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return pct || s.includes("%") ? n / 100 : n;
}
function show(v: any, pct = false, digits = 2) {
  const n = num(v, pct);
  if (n == null) return "—";
  return pct ? num2(n * 100, digits) + "%" : n.toLocaleString(undefined, { maximumFractionDigits: digits });
}
function fmt(v: number | null) {
  return v == null ? "—" : grade2(v);
}
function heatColor(ratio: number) {
  const r = Math.max(0, Math.min(1, ratio));
  return `hsl(${Math.round(r * 120)} 72% 48%)`;
}
function conditionalStyle(value: any, values: number[]) {
  const n = typeof value === "number" ? value : null;
  if (n == null || !Number.isFinite(n) || !values.length) return undefined;
  const min = Math.min(...values),
    max = Math.max(...values),
    ratio = max === min ? 0.5 : (n - min) / (max - min),
    h = Math.round(ratio * 120);
  return { background: `hsl(${h} 72% 42% / .18)`, boxShadow: `inset 0 -2px 0 hsl(${h} 72% 48% / .75)` };
}
function scoreLabel(n: number | null) {
  if (n == null) return "Not graded";
  if (n >= 90) return "Elite";
  if (n >= 80) return "Plus";
  if (n >= 70) return "Solid";
  if (n >= 60) return "Fringe";
  return "Concern";
}

export default function RBScoutingWorkspace({
  players,
  vals,
  setVals,
  imports,
  glossary,
  onSave,
  onAdd,
  demoMode = false,
  draftClass = 2027,
  priorReports = {},
  archiveMode = false,
  gradeOverrides = {},
}: Props) {
  const { openPlayer } = usePlayerProfile();
  const [mode, setMode] = useState<Mode>("Evaluate"),
    [tab, setTab] = useState<Tab>("Film"),
    [search, setSearch] = useState(""),
    [selectedId, setSelectedId] = useState("");
  const [zeroGamesOnly, setZeroGamesOnly] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]),
    [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [sessions, setSessions] = useState<Record<string, Session[]>>(() =>
      demoMode || archiveMode ? {} : seedSessions(players),
    ),
    [newGameOpen, setNewGameOpen] = useState<Record<string, boolean>>({}),
    [newGame, setNewGame] = useState<Record<string, { opponent: string; notes: string }>>({});
  const [colleges, setColleges] = useState<any[]>(() => cachedColleges() || []);
  const { picks: draftPicks, updatedAt: draftUpdatedAt } = useDraftFeed(draftClass, glossary);
  const nflse = useNflse(draftClass),
    nflseInput = (p: Player, cat: "Archetype" | "Draft Projection") =>
      scoutInput(
        evalFor(p, cat),
        archiveMode || demoMode ? undefined : nflse[String(p.id)],
        cat === "Archetype" ? "archetype" : "projection",
      );
  const gradeOverrideSignature = JSON.stringify(gradeOverrides),
    priorReportSignature = archiveMode ? JSON.stringify(priorReports) : "";
  const gradeContext = useMemo(
    () => ({
      players,
      imports,
      colleges,
      glossary,
      draftPicks,
      gradeOverrideSignature,
      priorReportSignature,
      archiveMode,
      demoMode,
    }),
    [
      players,
      imports,
      colleges,
      glossary,
      draftPicks,
      gradeOverrideSignature,
      priorReportSignature,
      archiveMode,
      demoMode,
    ],
  );
  const memoGrade = useGradeMemo(gradeContext, vals, sessions, gradeOverrides);

  const sessionCounts = Object.keys(sessions)
    .sort()
    .map(k => k + ":" + sessions[k].length)
    .join("|");
  useEffect(() => {
    if (demoMode || archiveMode) return;
    for (const id of Object.keys(sessions)) rememberSessions(id, sessions[id]);
  }, [sessions, demoMode, archiveMode]);

  useEffect(() => {
    loadColleges().then(j => setColleges(cur => (cur === j ? cur : j)));
  }, []);
  useEffect(() => {
    if (!players.length) {
      setSelectedId("");
      return;
    }
    if (!players.some(p => String(p.id) === selectedId)) setSelectedId(String(players[0].id));
    setCompareIds(cur => {
      const valid = cur.filter(id => players.some(p => String(p.id) === id));
      return valid.length ? valid : players.map(p => String(p.id));
    });
  }, [players, selectedId]);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, []);

  const percentileImports = useMemo(
    () => imports.filter((r: any) => String(r?.Eligibility || "") !== "Scouting Override"),
    [imports],
  );
  const importMap = useMemo(() => {
    const m = new Map<string, any>();
    for (const row of imports || []) {
      if (row?.Player) m.set(norm(row.Player), row);
    }
    return m;
  }, [imports]);
  const collegeMap = useMemo(
    () => new Map<string, any>(colleges.map(x => [norm(x.team), x] as [string, any])),
    [colleges],
  );
  const importedFor = (p: Player) => importMap.get(norm(p.name)) || {};
  const collegeFor = (p: Player) =>
    archiveMode
      ? importedFor(p)?.["Team Context"] || {}
      : importedFor(p)?.["Team Context"] || collegeMap.get(norm(p.college)) || {};
  const evalFor = (p: Player, cat: string) => vals[p.id + "|" + cat];
  const archivedGrade = (p: Player, key: string) =>
    archiveMode
      ? Object.prototype.hasOwnProperty.call(gradeOverrides[String(p.id)] || {}, key)
        ? (gradeOverrides[String(p.id)]?.[key] ?? null)
        : null
      : undefined;

  function earlyDeclareFor(p: Player) {
    return earlyDeclareStatus(importedFor(p).Class || importedFor(p)["Draft Class"], evalFor(p, "Early Declare"));
  }

  useEffect(() => {
    for (const p of players) {
      const id = String(p.id);
      if (sessions[id]) continue;
      const legacy = String(evalFor(p, "__COMMENTARY__") || "").trim(),
        label = String(evalFor(p, "__GAME_LABEL__") || "").trim(),
        historical = evalFor(p, "__HISTORICAL_SESSIONS__");
      if (archiveMode) {
        const archived = Array.isArray(historical) ? historical : [];
        setSessions(x =>
          x[id]
            ? x
            : {
                ...x,
                [id]: archived.length
                  ? archived
                  : legacy
                    ? [
                        {
                          id: "legacy-" + id,
                          opponent: label || "Legacy scouting note",
                          raw_notes: legacy,
                          legacy: true,
                        },
                      ]
                    : [],
              },
        );
        continue;
      }
      if (demoMode) {
        setSessions(x =>
          x[id]
            ? x
            : {
                ...x,
                [id]: legacy
                  ? [{ id: "legacy-" + id, opponent: label || "Legacy scouting note", raw_notes: legacy, legacy: true }]
                  : [],
              },
        );
        continue;
      }
      loadSessions(id, draftClass)
        .then((rows: any[]) => {
          const live = Array.isArray(rows) ? rows : [],
            fallback =
              !live.length && legacy
                ? [{ id: "legacy-" + id, opponent: label || "Legacy scouting note", raw_notes: legacy, legacy: true }]
                : [];
          setSessions(x => (x[id] ? x : { ...x, [id]: live.length ? live : fallback }));
        })
        .catch(() => {});
    }
  }, [players, vals, demoMode, archiveMode]);

  function gameCountFor(p: Player) {
    if (archiveMode) {
      const n = Number(evalFor(p, "Games watched") ?? evalFor(p, "Games Watched"));
      if (Number.isFinite(n)) return n;
    }
    return (sessions[String(p.id)] || []).length;
  }
  function fieldsFor(p: Player) {
    const out: any = { ...importedFor(p) };
    for (const cat of [
      ...FILM,
      "Games watched",
      "Expected Role",
      "Archetype",
      "Draft Projection",
      "Early Declare",
      "Special Teams?",
      "Injury Concerns",
      "Off-Field?",
      "All Star Game?",
      "Combine Invite?",
      "Draft Result",
      "Team Score (10)",
      "Draft Capital Score (10)",
    ]) {
      const v = evalFor(p, cat);
      if (v !== undefined && v !== null && v !== "") out[cat] = v;
    }
    out["Games watched"] = gameCountFor(p);
    return out;
  }
  function manualScoutingFor(p: Player) {
    return memoGrade("manualScoutingFor", p, () => {
      return workbookScoutingGrade(
        "RB",
        FILM.map(x => num(evalFor(p, x)) ?? NaN),
        fieldsFor(p),
        (glossary.length ? glossary : undefined) as GlossaryRows | undefined,
      );
    });
  }
  function scoutingFor(p: Player) {
    return memoGrade("scoutingFor", p, () => {
      if (archiveMode) return archivedGrade(p, "scouting") as number | null;
      const manual = manualScoutingFor(p);
      if (gameCountFor(p) >= 1) return manual;
      const production = productionFor(p),
        analytical = analyticalFor(p);
      return production != null && analytical != null ? (production + analytical) / 2 : null;
    });
  }
  const combinePopulation = useMemo(
    () => ({
      forty: players.map(p => num(importMap.get(norm(p.name))?.["40 Yard Dash"])).filter((x): x is number => x != null),
      speedScore: players
        .map(p => num(importMap.get(norm(p.name))?.["Speed Score"]))
        .filter((x): x is number => x != null),
      broadJump: players
        .map(p => num(importMap.get(norm(p.name))?.["Broad Jump"]))
        .filter((x): x is number => x != null),
      handSize: [],
      vertical: [],
      benchReps: [],
    }),
    [players, importMap],
  );
  function combineFor(p: Player) {
    return memoGrade("combineFor", p, () => {
      if (archiveMode) return archivedGrade(p, "combine") as number | null;
      const r = importedFor(p),
        x = {
          bmi: num(r.BMI) ?? undefined,
          forty: num(r["40 Yard Dash"]) ?? undefined,
          speedScore: num(r["Speed Score"]) ?? undefined,
          broadJump: num(r["Broad Jump"]) ?? undefined,
        };
      return Object.values(x).some(v => v != null)
        ? combineGrade("RB", x, combinePopulation, (glossary.length ? glossary : undefined) as GlossaryRows | undefined)
        : null;
    });
  }
  function prodMetrics(p: Player) {
    const r = importedFor(p),
      c = collegeFor(p),
      rushY = num(r["Rush Yards"]) || 0,
      recY = num(r["Rec Yards"]) || 0,
      rushTd = num(r["Rush Touchdowns"]) || 0,
      recTd = num(r["Rec Touchdowns"]) || 0,
      recs = num(r.Receptions) || 0;
    const teamY = (num(c.rushYards) || 0) + (num(c.passYards) || 0),
      teamTd = (num(c.rushTDs) || 0) + (num(c.passTDs) || 0);
    return {
      yptp: num(c.totalPlays) ? (rushY + recY) / (num(c.totalPlays) || 1) : num(r.YPTP),
      recShare: num(c.completions) ? recs / (num(c.completions) || 1) : num(r["Rec Share %"], true),
      domRtg: teamY && teamTd ? ((rushY + recY) / teamY + (rushTd + recTd) / teamTd) / 2 : num(r["Dom Rtg"], true),
    };
  }
  function rawProductionMetricDataFor(p: Player) {
    const r = importedFor(p);
    return STATS.map(([label, key, pct]) => {
      const raw = num(r[key], pct),
        population = percentileImports.map(x => num(x[key], pct)).filter((v): v is number => v != null);
      return { label, raw, pct, percentile: raw == null ? null : percentRankInc(population, raw) };
    });
  }
  const productionPopulation = useMemo(
    () => ({
      yardsPerCarry: percentileImports
        .map(r => num(r["Yards/Carry"] ?? r["Yards/Attempt"]))
        .filter((x): x is number => x != null),
      yardsPerReception: percentileImports.map(r => num(r["Yards/Reception"])).filter((x): x is number => x != null),
      yardsPerTouch: percentileImports.map(r => num(r["Yards/Touch"])).filter((x): x is number => x != null),
      yptp: percentileImports.map(r => num(r.YPTP)).filter((x): x is number => x != null),
      recShare: percentileImports.map(r => num(r["Rec Share %"], true)).filter((x): x is number => x != null),
      domRtg: percentileImports.map(r => num(r["Dom Rtg"], true)).filter((x): x is number => x != null),
      speedScore: players
        .map(p => num(importMap.get(norm(p.name))?.["Speed Score"]))
        .filter((x): x is number => x != null),
    }),
    [imports, players, importMap],
  );
  function productionMetricDataFor(p: Player) {
    const r = importedFor(p),
      m = prodMetrics(p),
      carries = num(r.Carries ?? r["Rush Attempts"]),
      rushYards = num(r["Rush Yards"]),
      receptions = num(r.Receptions),
      recYards = num(r["Rec Yards"]),
      totalTouches = (carries || 0) + (receptions || 0);
    const ypc = carries && rushYards != null ? rushYards / carries : null,
      ypr = receptions && recYards != null ? recYards / receptions : null,
      ypt = totalTouches && rushYards != null && recYards != null ? (rushYards + recYards) / totalTouches : null;
    const specs = [
      ["Yards / Carry", ypc, productionPopulation.yardsPerCarry, false],
      ["Yards / Reception", ypr, productionPopulation.yardsPerReception, false],
      ["Yards / Touch", ypt, productionPopulation.yardsPerTouch, false],
      ["YPTP", m.yptp, productionPopulation.yptp, false],
      ["Receiving Share", m.recShare, productionPopulation.recShare, true],
      ["Dominator Rating", m.domRtg, productionPopulation.domRtg, true],
      ["Speed Score", num(r["Speed Score"]), productionPopulation.speedScore, false],
    ] as const;
    return specs.map(([label, raw, pop, pct]) => ({
      label,
      raw,
      pct,
      percentile: raw == null ? null : percentRankInc(pop as number[], raw as number),
    }));
  }
  function productionFor(p: Player) {
    return memoGrade("productionFor", p, () => {
      if (archiveMode) return archivedGrade(p, "production") as number | null;
      const scouting = manualScoutingFor(p) ?? Number.NaN;
      const r = importedFor(p),
        m = prodMetrics(p),
        college = collegeFor(p),
        carries = num(r.Carries ?? r["Rush Attempts"]),
        rushYards = num(r["Rush Yards"]),
        receptions = num(r.Receptions),
        recYards = num(r["Rec Yards"]);
      const yardsPerCarry = carries && rushYards != null ? rushYards / carries : null,
        yardsPerReception = receptions && recYards != null ? recYards / receptions : null,
        totalTouches = (carries || 0) + (receptions || 0),
        yardsPerTouch =
          totalTouches && rushYards != null && recYards != null ? (rushYards + recYards) / totalTouches : null;
      const grade = rbProductionGrade(
        {
          scouting,
          yardsPerCarry,
          yardsPerReception,
          yardsPerTouch,
          yptp: m.yptp,
          recShare: m.recShare,
          domRtg: m.domRtg,
          speedScore: num(r["Speed Score"]),
          receptions,
          carries,
          combineScore: combineFor(p),
          frSophRushYd: num(r["FR + Soph Rush Yd"]),
          singleSeasonRec: num(r["Single Season Rec"]),
          careerRec: num(r["Career Rec"]),
          isNonFbs: college?.subdivision === "FCS",
        },
        productionPopulation,
        (glossary.length ? glossary : undefined) as GlossaryRows | undefined,
      );
      return Number.isFinite(grade) ? grade : null;
    });
  }
  function metricDataFor(p: Player) {
    const r = importedFor(p);
    return ANALYTICS.map(m => {
      const population = percentileImports.map(x => num(x[m.label], m.pct)).filter((v): v is number => v != null),
        raw = num(r[m.label], m.pct),
        percentile = raw == null ? null : percentRankInc(population, raw);
      return { ...m, raw, percentile };
    });
  }
  function analyticalFor(p: Player) {
    return memoGrade("analyticalFor", p, () => {
      if (archiveMode) return archivedGrade(p, "analytical") as number | null;
      const scouting = manualScoutingFor(p) ?? Number.NaN,
        rec = Object.fromEntries(metricDataFor(p).map(m => [m.sheet, m.percentile])) as Record<string, number | null>,
        grade = rbAnalyticalGrade(scouting, rec, (glossary.length ? glossary : undefined) as GlossaryRows | undefined);
      return Number.isFinite(grade) ? grade : null;
    });
  }
  function preDraftFor(p: Player) {
    return memoGrade("preDraftFor", p, () => {
      if (archiveMode) return archivedGrade(p, "pre") as number | null;
      const s = scoutingFor(p);
      if (s == null) return null;
      return preDraftGrade(
        "RB",
        s,
        productionFor(p),
        analyticalFor(p),
        earlyDeclareFor(p).yes,
        (glossary.length ? glossary : undefined) as GlossaryRows | undefined,
      );
    });
  }
  function draftContextFor(p: Player) {
    const fields = fieldsFor(p);
    return resolveDraftContext("RB", p.name, draftPicks, {
      result: fields["Draft Result"],
      teamScore: fields["Team Score (10)"],
      draftCapitalScore: fields["Draft Capital Score (10)"],
    });
  }
  function finalGradeFor(p: Player) {
    return memoGrade("finalGradeFor", p, () => {
      if (archiveMode) return archivedGrade(p, "final") as number | null;
      const pre = preDraftFor(p);
      if (pre == null) return null;
      const d = draftContextFor(p);
      return d.finalized
        ? draftAdjustedFinalGrade(
            "RB",
            pre,
            d.teamScore,
            d.draftCapitalScore,
            (glossary.length ? glossary : undefined) as GlossaryRows | undefined,
          )
        : pre;
    });
  }
  function rankingGradeFor(p: Player) {
    return memoGrade("rankingGradeFor", p, () => {
      return finalGradeFor(p);
    });
  }
  const liveRanked = useMemo(
    () =>
      [...players].sort((a, b) => {
        const ga = rankingGradeFor(a),
          gb = rankingGradeFor(b);
        if (ga == null && gb == null) return (a.watch_order || 9999) - (b.watch_order || 9999);
        if (ga == null) return 1;
        if (gb == null) return -1;
        return gb - ga || (a.watch_order || 9999) - (b.watch_order || 9999);
      }),
    [players, vals, imports, colleges, glossary, sessionCounts, draftPicks, gradeOverrides, archiveMode],
  );
  const rankLock = useRankLock(liveRanked);
  const rankedPlayers = rankLock.ordered;
  const visiblePlayers = useMemo(
    () => (zeroGamesOnly ? rankedPlayers.filter(p => gameCountFor(p) < 1) : rankedPlayers),
    [rankedPlayers, zeroGamesOnly, sessionCounts],
  );
  const filtered = useMemo(() => {
    const q = norm(search);
    return visiblePlayers.filter(p => !q || norm(p.name + " " + (p.college || "")).includes(q));
  }, [visiblePlayers, search]);

  async function persist(p: Player, cat: string, value: any) {
    if (archiveMode) return null;
    setSaveState("saving");
    setVals(v => ({ ...v, [p.id + "|" + cat]: value }));
    if (demoMode) {
      setTimeout(() => setSaveState("saved"), 120);
      return;
    }
    try {
      await onSave(p, cat, value);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }
  function local(p: Player, cat: string, value: any) {
    if (archiveMode) return;
    setVals(v => ({ ...v, [p.id + "|" + cat]: value }));
  }
  async function saveSession(p: Player, s: Session, patch: Partial<Session>) {
    if (archiveMode) return;
    const id = String(p.id),
      next = { ...s, ...patch };
    setSessions(x => ({ ...x, [id]: (x[id] || []).map(y => (String(y.id) === String(s.id) ? next : y)) }));
    if (s.legacy || demoMode) {
      if (patch.raw_notes !== undefined) await persist(p, "__COMMENTARY__", patch.raw_notes || "");
      if (patch.opponent !== undefined) await persist(p, "__GAME_LABEL__", patch.opponent || "");
      return;
    }
    await fetch("/api/scouting-sessions", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: s.id, opponent: next.opponent, rawNotes: next.raw_notes }),
    });
  }
  async function addSession(p: Player, override?: { opponent: string; notes: string }) {
    if (archiveMode) return;
    const id = String(p.id),
      d = override || newGame[id] || { opponent: "", notes: "" };
    if (!d.opponent.trim() && !d.notes.trim()) return;
    if (demoMode) {
      setSessions(x => ({
        ...x,
        [id]: [
          { id: "demo-" + Date.now(), opponent: d.opponent || "New game", raw_notes: d.notes, legacy: true },
          ...(x[id] || []),
        ],
      }));
    } else {
      const r = await fetch("/api/scouting-sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playerId: p.id, opponent: d.opponent, rawNotes: d.notes }),
      });
      if (r.ok) {
        const s = await r.json();
        setSessions(x => ({ ...x, [id]: [s, ...(x[id] || [])] }));
      }
    }
    setNewGame(x => ({ ...x, [id]: { opponent: "", notes: "" } }));
    setNewGameOpen(x => ({ ...x, [id]: false }));
  }

  useEffect(() => {
    if (mode !== "Evaluate") return;
    const nodes = visiblePlayers.map(p => document.getElementById("rb-eval-" + p.id)).filter(Boolean) as HTMLElement[];
    if (!nodes.length) return;
    const obs = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(e => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setSelectedId(String((visible[0].target as HTMLElement).dataset.playerId || ""));
      },
      { rootMargin: "-150px 0px -65% 0px", threshold: [0, 0.01] },
    );
    nodes.forEach(n => obs.observe(n));
    return () => obs.disconnect();
  }, [mode, visiblePlayers]);
  function jump(p: Player) {
    setMode("Evaluate");
    setSelectedId(String(p.id));
    requestAnimationFrame(() =>
      document.getElementById("rb-eval-" + p.id)?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  function renderPlayer(p: Player) {
    const id = String(p.id),
      r = importedFor(p),
      c = collegeFor(p),
      metrics = metricDataFor(p),
      rawProductionMetrics = rawProductionMetricDataFor(p),
      productionMetrics = productionMetricDataFor(p),
      scouting = scoutingFor(p),
      production = productionFor(p),
      analytical = analyticalFor(p),
      pre = preDraftFor(p),
      fields = fieldsFor(p),
      combine = combineFor(p),
      early = earlyDeclareFor(p),
      draftCtx = draftContextFor(p),
      teamScore = draftCtx.teamScore,
      draftCap = draftCtx.draftCapitalScore,
      g = (glossary.length ? glossary : undefined) as GlossaryRows | undefined,
      teamAdj = archiveMode ? null : pre == null ? null : (teamScore - 5) * 2 * glossaryNumber(26, g),
      capitalAdj = archiveMode ? null : pre == null ? null : (draftCap - 5) * 2 * glossaryNumber(27, g),
      final = archiveMode
        ? (archivedGrade(p, "final") as number | null)
        : pre == null
          ? null
          : draftCtx.finalized
            ? draftAdjustedFinalGrade("RB", pre, teamScore, draftCap, g)
            : pre,
      rank = rankedPlayers.indexOf(p) + 1,
      complete = FILM.filter(x => num(evalFor(p, x)) != null).length,
      games = gameCountFor(p),
      style = schoolStyle(p.college),
      d = newGame[id] || { opponent: "", notes: "" },
      pm = prodMetrics(p);
    return (
      <article className="qb-evaluate-player" id={"rb-eval-" + p.id} data-player-id={p.id} key={p.id}>
        <ScoutingPlayerHero
          player={p}
          position="RB"
          rank={rank}
          style={style}
          age={r.Age}
          classLabel={r.Class}
          gamesWatched={games}
          draftTeam={draftCtx.team || "TBD"}
          draftResult={draftCtx.result}
          draftAutomated={draftCtx.automated}
          saveState={saveState}
          demoMode={demoMode}
          archiveMode={archiveMode}
          onOpen={!demoMode ? () => openPlayer(p.id) : undefined}
          extraMeta={
            early.yes ? (
              <span
                className="rb-early-declare-badge"
                title={
                  early.source === "auto"
                    ? "Automatically inferred from " + (early.classLabel || "class data")
                    : "Manual early-declare override"
                }
              >
                ★ EARLY DECLARE
              </span>
            ) : null
          }
        />
        <div className="qb-grade-strip rb-grade-strip">
          <GradeCard
            label={games < 1 && scouting != null ? "Scouting · Provisional" : "Scouting"}
            value={scouting}
            hint={games < 1 && scouting != null ? "0 games · avg Production + Analytical" : complete + "/9 traits"}
          />
          <GradeCard label="Production" value={production} hint="Workbook production model" />
          <GradeCard label="Analytical" value={analytical} hint="PFF percentile model" />
          <GradeCard label="Pre-Draft" value={pre} hint="Scout + prod + analytics" />
          <GradeCard
            label="Final"
            value={final}
            hint={
              pre == null
                ? "Waiting for pre-draft grade"
                : draftCtx.finalized
                  ? "Draft-adjusted"
                  : "Matches Pre-Draft until NFL Draft"
            }
          />
        </div>

        {tab === "Film" && (
          <div className="qb-tab-content">
            <div className="qb-section-head">
              <div>
                <span className="ey">Scout Inputs</span>
                <h2>Film Evaluation</h2>
              </div>
              <div className="qb-completion">{complete}/9 complete</div>
            </div>
            <div className="qb-context-grid">
              <ConstrainedField
                label="Expected role"
                value={String(evalFor(p, "Expected Role") || "")}
                options={[...ROLE_OPTIONS]}
                onCommit={v => persist(p, "Expected Role", v)}
              />
              <MultiSelectField
                label="Archetype"
                value={evalFor(p, "Archetype")}
                options={ARCHETYPE_OPTIONS}
                onCommit={v => persist(p, "Archetype", v)}
              />
              <ConstrainedField
                label="Draft projection"
                {...nflseInput(p, "Draft Projection")}
                options={[...PROJECTION_OPTIONS]}
                onCommit={v => {
                  keepOwnProjection(nflse[String(p.id)]);
                  return persist(p, "Draft Projection", v);
                }}
              />
            </div>
            <div className="qb-film-grid">
              {FILM.map(trait => {
                const n = num(evalFor(p, trait));
                return (
                  <div className="qb-trait-card" key={trait} style={{ "--heat": heatColor((n ?? 50) / 100) } as any}>
                    <div className="qb-trait-head">
                      <div>
                        <span>{trait}</span>
                        <small>{scoreLabel(n)}</small>
                      </div>
                      <strong>{n == null ? "—" : grade2(n)}</strong>
                    </div>
                    <GradeSlider
                      className="qb-grade-slider heat"
                      value={n ?? 50}
                      onCommit={value => persist(p, trait, value)}
                    />
                    <div className="qb-trait-scale">
                      <span>0</span>
                      <span>50</span>
                      <span>100</span>
                    </div>
                    <input
                      className="qb-grade-number"
                      type="number"
                      min="0"
                      max="100"
                      step=".01"
                      value={evalFor(p, trait) ?? ""}
                      onChange={e => local(p, trait, e.target.value)}
                      onBlur={e =>
                        persist(p, trait, e.target.value === "" ? "" : Math.round(Number(e.target.value) * 100) / 100)
                      }
                    />
                  </div>
                );
              })}
            </div>
            <div className="qb-section-head compact">
              <div>
                <span className="ey">Context Adjustments</span>
                <h2>Role & Risk</h2>
              </div>
            </div>
            <div className="qb-context-grid scouting-adjustments-grid">
              <EarlyDeclareField
                classLabel={r.Class || r["Draft Class"]}
                value={evalFor(p, "Early Declare")}
                onCommit={v => persist(p, "Early Declare", v)}
              />
              {ADJUSTMENTS.map(([label, opts]) => (
                <Field key={label} label={label === "Special Teams?" ? "Special Teams" : label}>
                  <select value={evalFor(p, label) || opts[0]} onChange={e => persist(p, label, e.target.value)}>
                    {opts.map(o => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <div className="qb-game-log">
              <div className="qb-section-head compact">
                <div>
                  <span className="ey">Game Log</span>
                  <h2>Scouting Commentary</h2>
                </div>
                <div className="qb-game-log-actions">
                  <button className="ghost" onClick={() => setNewGameOpen(x => ({ ...x, [id]: !x[id] }))}>
                    + Add game
                  </button>
                  <button
                    type="button"
                    className="ghost qb-game-log-toggle"
                    onClick={e => {
                      const log = e.currentTarget.closest(".qb-game-log");
                      log?.classList.toggle("collapsed");
                      const root = e.currentTarget.closest(".qb-scouting-pane");
                      const logs = Array.from(root?.querySelectorAll(".qb-game-log") || []);
                      const allCollapsed = logs.length > 0 && logs.every(item => item.classList.contains("collapsed"));
                      root
                        ?.querySelector(".qb-game-log-global-toggle")
                        ?.setAttribute("aria-pressed", String(allCollapsed));
                    }}
                  >
                    <span className="qb-game-log-toggle-expanded">Minimize game cards</span>
                    <span className="qb-game-log-toggle-collapsed">Show game cards</span>
                  </button>
                </div>
              </div>
              {newGameOpen[id] && <NewGameForm opponentPlaceholder="Season · Opponent" onAdd={d => addSession(p, d)} />}
              {(sessions[id] || []).map((s, i) => (
                <div className="qb-game-note" key={String(s.id)}>
                  <div className="qb-game-note-head">
                    <span>{i === 0 ? "Latest" : "Game " + (i + 1)}</span>
                    <GameNoteField
                      as="input"
                      value={s.opponent || ""}
                      onCommit={v => saveSession(p, s, { opponent: v })}
                    />
                  </div>
                  <GameNoteField value={s.raw_notes || ""} onCommit={v => saveSession(p, s, { raw_notes: v })} />
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "Production" && (
          <div className="qb-tab-content">
            <div className="qb-section-head">
              <div>
                <span className="ey">Stats</span>
                <h2>Raw Stats</h2>
                <p>Season rushing and receiving output with full RB Player Data percentiles.</p>
              </div>
              <GradePill value={production} />
            </div>
            <div className="qb-analytics-grid">
              {rawProductionMetrics.map(m => (
                <PercentileMetricCard
                  key={m.label}
                  label={m.label}
                  detail="RB Player Data percentile"
                  value={show(m.raw, m.pct, m.pct ? 1 : 2)}
                  percentile={m.percentile}
                />
              ))}
            </div>
            <div className="qb-section-head compact">
              <div>
                <span className="ey">Production Model</span>
                <h2>Production</h2>
                <p>Workbook-weighted efficiency, usage and athletic inputs.</p>
              </div>
            </div>
            <div className="qb-analytics-grid scouting-production-model-grid">
              {productionMetrics.map(m => (
                <PercentileMetricCard
                  key={m.label}
                  label={m.label}
                  value={show(m.raw, m.pct, m.pct ? 1 : 2)}
                  percentile={m.percentile}
                />
              ))}
            </div>
            <div className="qb-section-head compact">
              <div>
                <span className="ey">Career Context</span>
                <h2>Threshold Inputs</h2>
              </div>
            </div>
            <div className="qb-stat-grid">
              <Stat label="FR + Soph Rush Yds" value={show(r["FR + Soph Rush Yd"], false, 0)} />
              <Stat label="Single Season Rec" value={show(r["Single Season Rec"], false, 0)} />
              <Stat label="Career Rec" value={show(r["Career Rec"], false, 0)} />
            </div>
            <div className="qb-section-head compact">
              <div>
                <span className="ey">Current Team Context</span>
                <h2>{p.college}</h2>
              </div>
            </div>
            <div className="qb-stat-grid">
              <Stat label="Team Rush Yards" value={show(c.rushYards, false, 0)} />
              <Stat label="Team Rush TD" value={show(c.rushTDs, false, 0)} />
              <Stat label="Team Pass Yards" value={show(c.passYards, false, 0)} />
              <Stat label="Team Pass TD" value={show(c.passTDs, false, 0)} />
            </div>
          </div>
        )}

        {tab === "Analytics" && (
          <div className="qb-tab-content">
            <div className="qb-section-head">
              <div>
                <span className="ey">PFF + Calculated</span>
                <h2>Analytical Profile</h2>
              </div>
              <GradePill value={analytical} />
            </div>
            <div className="qb-analytics-grid">
              {metrics.map(m => (
                <div className="qb-metric" key={m.label}>
                  <div className="qb-metric-top">
                    <div>
                      <span>{m.label}</span>
                      <small>Higher is better</small>
                    </div>
                    <b>{show(r[m.label], m.pct, m.pct ? 1 : 2)}</b>
                  </div>
                  <div className="qb-percentile heat">
                    <i style={{ left: (m.percentile ?? 0) * 100 + "%", background: heatColor(m.percentile ?? 0) }} />
                  </div>
                  <div className="qb-metric-foot">
                    <span>Percentile</span>
                    <strong>{m.percentile == null ? "—" : Math.round(m.percentile * 100)}</strong>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "Combine" && (
          <CombineTestingSection playerName={p.name} position="RB" data={r} grade={combine}>
            <div className="qb-combine-grid">
              <ReadOnly label="Height" value={r.Height} />
              <ReadOnly label="Weight" value={r.Weight} />
              <ReadOnly label="BMI" value={show(r.BMI, false, 1)} />
              <ReadOnly label="40 Yard Dash" value={show(r["40 Yard Dash"], false, 2)} />
              <ReadOnly label="Speed Score" value={show(r["Speed Score"], false, 1)} />
              <ReadOnly label="Broad Jump" value={r["Broad Jump"]} />
            </div>
          </CombineTestingSection>
        )}
        {tab === "Comps" && <PlayerComps playerId={p.id} />}

        {tab === "Draft" && (
          <DraftAdjustmentPanel
            preDraft={pre}
            finalGrade={final}
            draftResult={draftCtx.result}
            draftTeam={draftCtx.team}
            teamScore={teamScore}
            draftCapital={draftCap}
            teamAdj={teamAdj}
            capitalAdj={capitalAdj}
            production={true}
            updatedAt={draftUpdatedAt}
          />
        )}
        <PriorFilmReport report={priorReports?.[id]} />
      </article>
    );
  }

  if (!players.length)
    return (
      <div className="qb-workspace-empty">
        <h2>No watched RBs yet</h2>
        <p>Add a running back to start a scouting report.</p>
        <button className="success" onClick={onAdd}>
          + New Player Watched
        </button>
      </div>
    );
  const comparePlayers = rankedPlayers.filter(p => compareIds.includes(String(p.id)));
  return (
    <div className="qb-workspace rb-workspace">
      <aside className="qb-prospect-rail">
        <div className="qb-rail-head">
          <div>
            <span className="ey">{draftClass} Running Backs</span>
            <strong>{players.length} available</strong>
          </div>
          <button className="qb-add" onClick={onAdd}>
            +
          </button>
        </div>
        <RankLockBar
          locked={rankLock.locked}
          pending={rankLock.pending}
          onToggle={() => rankLock.toggle(selectedId ? "rb-eval-" + selectedId : undefined)}
        />
        <div className="qb-mode-toggle">
          {(["Evaluate", "Compare"] as Mode[]).map(x => (
            <button key={x} className={mode === x ? "active" : ""} onClick={() => setMode(x)}>
              {x}
            </button>
          ))}
        </div>
        <input
          className="qb-search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search running backs…"
        />
        <button
          type="button"
          className={"qb-zero-games-filter " + (zeroGamesOnly ? "active" : "")}
          onClick={() => setZeroGamesOnly(x => !x)}
        >
          <span>0 Games Watched</span>
          <b>{rankedPlayers.filter(p => gameCountFor(p) < 1).length}</b>
        </button>
        <div className="qb-prospect-list">
          {filtered.map(p => {
            const rank = rankedPlayers.indexOf(p) + 1,
              g = rankingGradeFor(p),
              done = FILM.filter(x => num(evalFor(p, x)) != null).length;
            return (
              <div className={"qb-prospect-row " + (String(p.id) === selectedId ? "active" : "")} key={p.id}>
                <button className="qb-prospect-item" onClick={() => jump(p)}>
                  <span className="qb-rank">RB{rank}</span>
                  <span className="qb-prospect-copy">
                    <b>{p.name}</b>
                    <small>
                      {p.college} · {done}/9 traits
                    </small>
                  </span>
                  <span className="qb-mini-grade">{fmt(g)}</span>
                </button>
              </div>
            );
          })}
        </div>
        {demoMode && <div className="qb-demo-note">Preview seeded from the live 2027 RB Scouting sheet.</div>}
      </aside>
      <section className={"qb-scouting-pane " + (mode === "Evaluate" ? "evaluate" : "compare")}>
        {mode === "Compare" ? (
          <CompareView
            nflseInput={nflseInput}
            players={comparePlayers}
            allPlayers={rankedPlayers}
            compareIds={compareIds}
            setCompareIds={setCompareIds}
            vals={vals}
            importedFor={importedFor}
            scoutingFor={scoutingFor}
            productionFor={productionFor}
            analyticalFor={analyticalFor}
            preDraftFor={preDraftFor}
            finalGradeFor={finalGradeFor}
            draftContextFor={draftContextFor}
            gameCountFor={gameCountFor}
            metricDataFor={metricDataFor}
          />
        ) : (
          <div className="qb-evaluate-stack">
            <nav className="qb-section-tabs qb-shared-tabs">
              {(["Film", "Production", "Analytics", "Combine", "Draft", "Comps"] as Tab[]).map(x => (
                <button key={x} className={tab === x ? "active" : ""} onClick={() => setTab(x)}>
                  {x}
                </button>
              ))}
              {tab === "Film" && (
                <button
                  type="button"
                  className="qb-game-log-global-toggle"
                  aria-pressed="false"
                  onClick={e => {
                    const root = e.currentTarget.closest(".qb-scouting-pane");
                    const logs = Array.from(root?.querySelectorAll(".qb-game-log") || []);
                    const collapse = logs.some(log => !log.classList.contains("collapsed"));
                    logs.forEach(log => log.classList.toggle("collapsed", collapse));
                    e.currentTarget.setAttribute("aria-pressed", String(collapse));
                  }}
                >
                  <span className="qb-game-log-global-collapse">Minimize all game logs</span>
                  <span className="qb-game-log-global-expand">Expand all game logs</span>
                </button>
              )}
            </nav>
            {visiblePlayers.map(renderPlayer)}
          </div>
        )}
      </section>
    </div>
  );
}

function CompareView({
  nflseInput,
  players,
  allPlayers,
  compareIds,
  setCompareIds,
  vals,
  importedFor,
  scoutingFor,
  productionFor,
  analyticalFor,
  preDraftFor,
  finalGradeFor,
  draftContextFor,
  gameCountFor,
  metricDataFor,
}: {
  nflseInput: (p: Player, cat: "Archetype" | "Draft Projection") => { value: string; source: string };
  players: Player[];
  allPlayers: Player[];
  compareIds: string[];
  setCompareIds: React.Dispatch<React.SetStateAction<string[]>>;
  vals: Record<string, any>;
  importedFor: (p: Player) => any;
  scoutingFor: (p: Player) => number | null;
  productionFor: (p: Player) => number | null;
  analyticalFor: (p: Player) => number | null;
  preDraftFor: (p: Player) => number | null;
  finalGradeFor: (p: Player) => number | null;
  draftContextFor: (p: Player) => any;
  gameCountFor: (p: Player) => number;
  metricDataFor: (p: Player) => any[];
}) {
  type M = {
    key: string;
    group: string;
    label: string;
    numeric?: boolean;
    get: (p: Player) => any;
    format?: (v: any) => string;
  };
  const [open, setOpen] = useState(false),
    [sortKey, setSortKey] = useState("rank"),
    [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const metrics: M[] = [
    { key: "scouting", group: "Grades", label: "Scouting", numeric: true, get: scoutingFor, format: fmt },
    { key: "production", group: "Grades", label: "Production", numeric: true, get: productionFor, format: fmt },
    { key: "analytical", group: "Grades", label: "Analytical", numeric: true, get: analyticalFor, format: fmt },
    { key: "predraft", group: "Grades", label: "Pre-Draft", numeric: true, get: preDraftFor, format: fmt },
    { key: "final", group: "Grades", label: "Final", numeric: true, get: finalGradeFor, format: fmt },
    { key: "games", group: "Profile", label: "Games Watched", numeric: true, get: gameCountFor },
    { key: "role", group: "Profile", label: "Role", get: p => vals[p.id + "|Expected Role"] || "—" },
    { key: "archetype", group: "Profile", label: "Archetype", get: p => vals[p.id + "|Archetype"] || "—" },
    {
      key: "proj",
      group: "Profile",
      label: "Draft Projection",
      get: p => nflseInput(p, "Draft Projection").value || "—",
    },
    { key: "draftResult", group: "Profile", label: "Draft Result", get: p => draftContextFor(p).result || "—" },
    ...FILM.map(label => ({
      key: "film-" + label,
      group: "Film",
      label,
      numeric: true,
      get: (p: Player) => num(vals[p.id + "|" + label]),
      format: (v: any) => (v == null ? "—" : grade2(Number(v))),
    })),
    ...STATS.map(([label, key, pct]) => ({
      key: "stat-" + key,
      group: "Production",
      label,
      numeric: true,
      get: (p: Player) => num(importedFor(p)[key], pct),
      format: (v: any) =>
        v == null
          ? "—"
          : pct
            ? (Number(v) * 100).toFixed(1) + "%"
            : Number(v).toFixed(label.includes("Yards /") ? 2 : 0),
    })),
    ...ANALYTICS.map(a => ({
      key: "a-" + a.label,
      group: "Analytics",
      label: a.label + " %ile",
      numeric: true,
      get: (p: Player) => {
        const m = metricDataFor(p).find((x: any) => x.label === a.label);
        return m?.percentile == null ? null : m.percentile * 100;
      },
      format: (v: any) => (v == null ? "—" : Math.round(Number(v)).toString()),
    })),
  ];
  const map = new Map(metrics.map(m => [m.key, m])),
    groups = Array.from(new Set(metrics.map(m => m.group))).map(group => ({
      group,
      count: metrics.filter(m => m.group === group).length,
    }));
  const change = (key: string) => {
    if (sortKey === key) setSortDir(d => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "rank" || key === "player" ? "asc" : "desc");
    }
  };
  const sorted = [...players].sort((a, b) => {
    let av: any, bv: any;
    if (sortKey === "rank") {
      av = allPlayers.indexOf(a) + 1;
      bv = allPlayers.indexOf(b) + 1;
    } else if (sortKey === "player") {
      av = (a.name + " " + a.college).toLowerCase();
      bv = (b.name + " " + b.college).toLowerCase();
    } else {
      const m = map.get(sortKey);
      av = m?.get(a);
      bv = m?.get(b);
    }
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    const cmp =
      typeof av === "number" && typeof bv === "number"
        ? av - bv
        : String(av).localeCompare(String(bv), undefined, { numeric: true });
    return sortDir === "asc" ? cmp : -cmp;
  });
  const arrow = (k: string) => (sortKey === k ? (sortDir === "asc" ? " ↑" : " ↓") : "");
  return (
    <div className="qb-compare-view">
      <div className="qb-compare-head">
        <div>
          <span className="ey">Side-by-Side</span>
          <h2>RB Comparison Board</h2>
          <p>Every numeric column is sortable and conditionally formatted inside the current comparison set.</p>
        </div>
        <div className="qb-compare-controls">
          <button className="ghost" onClick={() => setCompareIds(allPlayers.map(p => String(p.id)))}>
            All players
          </button>
          <div className="qb-compare-filter">
            <button className="qb-compare-filter-button" onClick={() => setOpen(x => !x)}>
              {players.length} of {allPlayers.length} Players ▾
            </button>
            {open && (
              <div className="qb-compare-filter-list">
                {allPlayers.map(p => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={compareIds.includes(String(p.id))}
                      onChange={() =>
                        setCompareIds(cur =>
                          cur.includes(String(p.id)) ? cur.filter(x => x !== String(p.id)) : [...cur, String(p.id)],
                        )
                      }
                    />
                    <span>RB{allPlayers.indexOf(p) + 1}</span>
                    <b>{p.name}</b>
                    <small>{p.college}</small>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="qb-compare-scroll">
        <table className="qb-compare-matrix">
          <thead>
            <tr className="groups">
              <th rowSpan={2}>
                <button onClick={() => change("rank")}>Rank{arrow("rank")}</button>
              </th>
              <th rowSpan={2}>
                <button onClick={() => change("player")}>Player / School{arrow("player")}</button>
              </th>
              {groups.map(g => (
                <th colSpan={g.count} key={g.group}>
                  {g.group}
                </th>
              ))}
            </tr>
            <tr>
              {metrics.map(m => (
                <th key={m.key}>
                  <button onClick={() => change(m.key)}>
                    {m.label}
                    {arrow(m.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map(p => (
              <tr key={p.id}>
                <th className="rank">RB{allPlayers.indexOf(p) + 1}</th>
                <th className="player" style={schoolStyle(p.college)}>
                  <b>{p.name}</b>
                  <small> · {p.college}</small>
                </th>
                {metrics.map(m => {
                  const raw = m.get(p),
                    values = m.numeric
                      ? players
                          .map(x => m.get(x))
                          .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
                      : [];
                  return (
                    <td
                      key={m.key}
                      className={m.numeric ? "numeric" : ""}
                      style={m.numeric ? conditionalStyle(raw, values) : undefined}
                    >
                      {m.format ? m.format(raw) : (raw ?? "—")}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GradeCard({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  return (
    <div className="qb-grade-card">
      <span>{label}</span>
      <strong>{fmt(value)}</strong>
      <small>{hint}</small>
    </div>
  );
}
function GradePill({ value }: { value: number | null }) {
  return (
    <div className="qb-grade-pill">
      <span>Grade</span>
      <b>{fmt(value)}</b>
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="qb-field">
      <span>
        {label}
        <em>Scout</em>
      </span>
      {children}
    </label>
  );
}
function ReadOnly({ label, value }: { label: string; value: any }) {
  return (
    <div className="qb-readonly">
      <span>
        {label}
        <em>Data</em>
      </span>
      <strong>{value == null || value === "" ? "—" : capDecimals(value)}</strong>
    </div>
  );
}
function Stat({ label, value }: { label: string; value: any }) {
  return (
    <div className="qb-stat-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
