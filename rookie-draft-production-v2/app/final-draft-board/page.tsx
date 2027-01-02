"use client";

import { grade2 } from "@/lib/format-number";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import RankingBoard, { BoardStyles, posClass, type BoardColumn, type BoardRow } from "@/components/RankingBoard";
import { LEAGUE_SHORT_LABELS, provisionalNote } from "@/lib/final-board";
import { useDraftClassState } from "@/lib/use-draft-class";
import { HistoryControls, PastBanner, WhatChanged, type Moves } from "@/components/BoardHistory";
import type { Since } from "@/lib/board-moves";

type Pos = "QB" | "RB" | "WR" | "TE";
type GradeRow = {
  id: string | number;
  name: string;
  position: Pos;
  college?: string;
  draft_class: number;
  scouting_status: string;
  headshot_url?: string;
  scoutingGrade: number | null;
  preDraftGrade: number | null;
  finalGrade: number | null;
  authoritativeGrade: number | null;
  gradeSource: "Pre-Draft" | "Final";
  draftResult?: string | null;
  draftTeam?: string | null;
  scoutingGradeOrigin?: string;
  hasFilmGrade?: boolean;
  /** Saved boards only: false when he has since been archived. */
  hasCard?: boolean;
};
type HandcuffItem = { slot: string; name: string; team?: string };
type RosterView = {
  key: string;
  label: string;
  startingCoverage?: HandcuffItem[];
  benchCoverage?: HandcuffItem[];
  bonus?: HandcuffItem[];
};
type League = { key: string; name: string; tePremium?: boolean; enabled?: boolean };
type BoardView = { key: string; label: string; tePremium: boolean; rosterKey?: string };
type ScoredRow = GradeRow & {
  sourceGrade: number | null;
  multiplier: number;
  handcuffAdjustment: number;
  handcuffPlayers?: string[];
  boardGrade: number | null;
  overallRank: number | null;
  positionRank: number | null;
  tier: number | null;
  tierGapBefore: number | null;
};

const POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];
const POS_MULTIPLIER_ROW: Record<Pos, number> = { QB: 4, RB: 5, WR: 6, TE: 7 };
const HANDCUFF_ROW: Record<Pos, number> = { QB: 15, RB: 16, WR: 17, TE: 18 };
const TIER_GAP = 2.5,
  MAX_TIER_SIZE = 10;
const FALLBACK_LEAGUES: League[] = [
  { key: "one-league", name: "One League", tePremium: false, enabled: true },
  { key: "drew-ross", name: "D+R", tePremium: false, enabled: true },
  { key: "last-man-standing", name: "Last Man Standing", tePremium: true, enabled: true },
  { key: "last-minute-dynasty", name: "Last Minute", tePremium: true, enabled: true },
];
const NFL_TEAM_ALIASES: Record<string, string[]> = {
  "49ers": ["49ers", "san francisco 49ers"],
  bears: ["bears", "chicago bears"],
  bengals: ["bengals", "cincinnati bengals"],
  bills: ["bills", "buffalo bills"],
  broncos: ["broncos", "denver broncos"],
  browns: ["browns", "cleveland browns"],
  buccaneers: ["buccaneers", "bucs", "tampa bay buccaneers"],
  cardinals: ["cardinals", "arizona cardinals"],
  chargers: ["chargers", "los angeles chargers"],
  chiefs: ["chiefs", "kansas city chiefs"],
  colts: ["colts", "indianapolis colts"],
  commanders: ["commanders", "washington commanders"],
  cowboys: ["cowboys", "dallas cowboys"],
  dolphins: ["dolphins", "miami dolphins"],
  eagles: ["eagles", "philadelphia eagles"],
  falcons: ["falcons", "atlanta falcons"],
  giants: ["giants", "new york giants"],
  jaguars: ["jaguars", "jacksonville jaguars"],
  jets: ["jets", "new york jets"],
  lions: ["lions", "detroit lions"],
  packers: ["packers", "green bay packers"],
  panthers: ["panthers", "carolina panthers"],
  patriots: ["patriots", "new england patriots"],
  raiders: ["raiders", "las vegas raiders"],
  rams: ["rams", "los angeles rams"],
  ravens: ["ravens", "baltimore ravens"],
  saints: ["saints", "new orleans saints"],
  seahawks: ["seahawks", "seattle seahawks"],
  steelers: ["steelers", "pittsburgh steelers"],
  texans: ["texans", "houston texans"],
  titans: ["titans", "tennessee titans"],
  vikings: ["vikings", "minnesota vikings"],
};
const norm = (v: any) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

function teamKey(value: any) {
  const n = norm(value);
  if (!n) return "";
  for (const [key, aliases] of Object.entries(NFL_TEAM_ALIASES)) {
    if (
      aliases.some(alias => {
        const a = norm(alias);
        return n === a || n.endsWith(a) || n.includes(a);
      })
    )
      return key;
  }
  return n;
}
function coverageHasTeam(items: HandcuffItem[] | undefined, slot: string | undefined, team: string) {
  if (!team) return false;
  return (items || []).some(item => {
    if (slot && norm(item.slot) !== norm(slot)) return false;
    const names = String(item.name || "")
      .split(",")
      .map(teamKey)
      .filter(Boolean);
    return names.includes(team);
  });
}
export default function Page() {
  const { draftClass, activeDraftClass, loading: classLoading } = useDraftClassState();
  const live = draftClass === activeDraftClass;
  const [scored, setScored] = useState<ScoredRow[]>([]);
  const [leagues, setLeagues] = useState<League[]>(FALLBACK_LEAGUES);
  const [viewKey, setViewKey] = useState("base");
  const [position, setPosition] = useState<"ALL" | Pos>("ALL");
  const [search, setSearch] = useState("");
  const [showGradeDetails, setShowGradeDetails] = useState(false);
  const [compactTiers, setCompactTiers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Board history: arrows compare with an earlier save; asOf shows a saved board instead of today's.
  const [since, setSince] = useState<Since>("week");
  const [moves, setMoves] = useState<Moves | null>(null);
  const [movesFailed, setMovesFailed] = useState(false);
  const [days, setDays] = useState<string[]>([]);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const visit = useRef<Promise<unknown> | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("rookie-draft.board-since");
    if (saved === "month" || saved === "visit") setSince(saved);
  }, []);
  const changeSince = (next: Since) => {
    setSince(next);
    localStorage.setItem("rookie-draft.board-since", next);
  };
  const closeChanges = useCallback(() => setShowChanges(false), []);
  useEffect(() => setAsOf(null), [draftClass]);

  useEffect(() => {
    let on = true;
    setDays([]);
    if (classLoading || draftClass < 2027) return;
    fetch(`/api/board-history/board?view=${encodeURIComponent(viewKey)}&draftClass=${draftClass}`, {
      cache: "no-store",
    })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (on) setDays(Array.isArray(j?.days) ? j.days : []);
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [viewKey, draftClass, classLoading]);

  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        // Opening today's board is the visit that "Last visit" compares with next time.
        await (visit.current ??= fetch("/api/board-history/visit", { method: "POST" }).catch(() => null));
        const r = await fetch(`/api/board-history/moves?view=${encodeURIComponent(viewKey)}&since=${since}`, {
          cache: "no-store",
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error);
        if (on) setMoves(j?.moves ? j : null);
      } catch {
        if (on) setMovesFailed(true);
      }
    };
    setMoves(null);
    setMovesFailed(false);
    setShowChanges(false);
    if (classLoading || !live) return;
    void load();
    window.addEventListener("rookie-draft:players-changed", load);
    window.addEventListener("rookie-draft:archives-changed", load);
    return () => {
      on = false;
      window.removeEventListener("rookie-draft:players-changed", load);
      window.removeEventListener("rookie-draft:archives-changed", load);
    };
  }, [viewKey, since, live, classLoading]);

  useEffect(() => {
    if (draftClass < 2027) {
      setLeagues([]);
      setViewKey("base");
      return;
    }
    let live = true;
    (async () => {
      try {
        const r = await fetch("/api/integrations", { cache: "no-store" });
        const data = r.ok ? await r.json() : {};
        const liveLeagues = data?.sleeper?.leagues;
        if (live && Array.isArray(liveLeagues) && liveLeagues.length) setLeagues(liveLeagues);
      } catch {}
    })();
    return () => {
      live = false;
    };
  }, [draftClass]);

  useEffect(() => {
    let live = true;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const r = await fetch(
          (asOf ? `/api/board-history/board?day=${asOf}&` : "/api/final-board/live?") +
            "view=" +
            encodeURIComponent(viewKey) +
            "&draftClass=" +
            draftClass,
          { cache: "no-store" },
        );
        const data = await r.json();
        if (!r.ok) throw new Error(data?.error || "Could not load Final Draft Board");
        if (live) setScored(Array.isArray(data?.rows) ? data.rows : []);
      } catch (e: any) {
        if (!live) return;
        setError(e?.message || "Could not load Final Draft Board");
        if (asOf) setScored([]); // never leave another day's rows under this date
      } finally {
        if (live) setLoading(false);
      }
    };
    load();
    const refresh = () => load();
    window.addEventListener("rookie-draft:players-changed", refresh);
    window.addEventListener("rookie-draft:archives-changed", refresh);
    return () => {
      live = false;
      window.removeEventListener("rookie-draft:players-changed", refresh);
      window.removeEventListener("rookie-draft:archives-changed", refresh);
    };
  }, [viewKey, draftClass, asOf]);

  const views = useMemo<BoardView[]>(() => {
    const leagueViews = leagues
      .filter(x => x.enabled !== false)
      .map(x => ({
        key: "league:" + x.key,
        label: LEAGUE_SHORT_LABELS[x.key] || x.name,
        tePremium: Boolean(x.tePremium),
        rosterKey: x.key,
      }));
    if (draftClass < 2027) return [{ key: "base", label: "Base", tePremium: false }];
    return [
      { key: "base", label: "Base", tePremium: false },
      { key: "tep", label: "TE Premium", tePremium: true },
      ...leagueViews,
    ];
  }, [leagues, draftClass]);
  const activeView: BoardView = views.find(x => x.key === viewKey) || { key: "base", label: "Base", tePremium: false };
  // handcuff bonuses only exist on league boards (they depend on that league's roster), so Base / TE Premium hide the column
  const showHandcuff = Boolean(activeView.rosterKey);
  const visible = useMemo(() => {
    const q = norm(search);
    return scored.filter(
      row =>
        (position === "ALL" || row.position === position) &&
        (!q || norm(row.name + " " + (row.college || "")).includes(q)),
    );
  }, [scored, position, search]);

  const columns: BoardColumn<ScoredRow & BoardRow>[] = [
    ...(showGradeDetails
      ? [
          {
            key: "used",
            label: "Grade Used",
            cell: (row: ScoredRow) =>
              row.sourceGrade == null ? (
                <span className="board-incomplete">Incomplete scouting</span>
              ) : (
                <div className="grade-used">
                  <span className={"grade-source " + (row.gradeSource === "Final" ? "final" : "pre")}>
                    {row.gradeSource === "Final" ? "Final Draft" : "Pre-Draft"}
                  </span>
                  <strong>{grade2(row.sourceGrade)}</strong>
                </div>
              ),
          },
        ]
      : []),
    ...(showHandcuff
      ? [
          {
            key: "handcuff",
            label: "Handcuff",
            phone: (row: ScoredRow) => Boolean(row.handcuffAdjustment),
            className: (row: ScoredRow) => "formula-cell " + (row.handcuffAdjustment ? "boost" : ""),
            cell: (row: ScoredRow) =>
              row.handcuffAdjustment ? (
                <span className="handcuff-bonus">
                  {"+" + grade2(row.handcuffAdjustment)}
                  {row.handcuffPlayers?.length ? (
                    <button
                      type="button"
                      className="handcuff-info"
                      aria-label={"Handcuff: " + row.handcuffPlayers.join(", ")}
                      data-tip={"Handcuff: " + row.handcuffPlayers.join(", ")}
                    >
                      i
                    </button>
                  ) : null}
                </span>
              ) : (
                "—"
              ),
          },
        ]
      : []),
  ];

  function exportBoard() {
    const header = [
      "Overall Rank",
      "Tier",
      "Position Rank",
      "Position",
      "Player",
      "College",
      "Grade Source",
      "Source Grade",
      ...(showHandcuff ? ["Handcuff Adjustment"] : []),
      "Board Grade",
    ];
    const csv = [
      header,
      ...scored.map(row => [
        row.overallRank ?? "",
        row.tier ?? "",
        row.positionRank ? row.position + " " + row.positionRank : "",
        row.position,
        row.name,
        row.college || "",
        row.gradeSource,
        row.sourceGrade == null ? "" : row.sourceGrade.toFixed(2),
        ...(showHandcuff ? [row.handcuffAdjustment.toFixed(2)] : []),
        row.boardGrade == null ? "" : row.boardGrade.toFixed(2),
      ]),
    ]
      .map(cols => cols.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download =
      "rookie-draft-" +
      draftClass +
      "-final-board-" +
      activeView.key.replace(/[^a-z0-9]+/gi, "-") +
      (asOf ? "-" + asOf : "") +
      ".csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="board-page">
      <div className="page-head board-head">
        <div>
          <div className="ey">{draftClass} Rookie Class</div>
          <h1>Final Draft Board</h1>
          <p className="muted">
            {draftClass < 2027
              ? "Historical board sorted by the exact archived Final Grade where one exists. No current-year formulas or roster adjustments are applied."
              : "Grade-driven board built only from prospects currently on the web Scouting tabs. Pre-Draft Grade drives the board until a true Final Draft Grade exists."}
          </p>
        </div>
        <span className="status cloud">● Scouting source of truth</span>
      </div>

      <div className="board-rule-strip">
        {draftClass < 2027 ? (
          <>
            <span>
              <b>Historical source of truth.</b> The archived Final Grade drives both overall and position rank.
            </span>
            <span>
              <b>No recalculation:</b> missing grades remain missing rather than being rebuilt with a newer model.
            </span>
          </>
        ) : (
          <>
            <span>
              <b>No manual ordering.</b> Overall and position ranks recalculate from the active board grade.
            </span>
            <span>
              <b>Formula:</b> current grade × positional multiplier + league handcuff adjustment. Multipliers stay
              behind the scenes.
            </span>
          </>
        )}
      </div>

      <div className="board-view-tabs" role="tablist" aria-label="Draft board view">
        {views.map(view => (
          <button
            type="button"
            role="tab"
            aria-selected={view.key === activeView.key}
            className={view.key === activeView.key ? "active" : ""}
            key={view.key}
            onClick={() => setViewKey(view.key)}
          >
            {view.label}
          </button>
        ))}
      </div>

      <div className="board-toolbar">
        <div className="board-search-wrap">
          <span>⌕</span>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search player or college…" />
        </div>
        <div className="board-position-filter" aria-label="Position filter">
          {(["ALL", ...POSITIONS] as const).map(pos => (
            <button
              key={pos}
              type="button"
              className={(position === pos ? "active " : "") + (pos === "ALL" ? "" : posClass(pos))}
              onClick={() => setPosition(pos)}
            >
              {pos}
            </button>
          ))}
        </div>
        <div className="board-toolbar-options">
          <label
            className={"board-detail-toggle " + (compactTiers ? "active" : "")}
            title="Keep the tier dividers but collapse them to a small tier marker and thin line"
          >
            <input type="checkbox" checked={compactTiers} onChange={e => setCompactTiers(e.target.checked)} />
            <span>Compact tiers</span>
          </label>
          <label
            className={"board-detail-toggle " + (showGradeDetails ? "active" : "")}
            title="Show the Pre-Draft or Final Draft grade feeding the board calculation"
          >
            <input type="checkbox" checked={showGradeDetails} onChange={e => setShowGradeDetails(e.target.checked)} />
            <span>Show grade details</span>
          </label>
        </div>
        <button type="button" className="ghost board-export" onClick={exportBoard}>
          Export CSV
        </button>
      </div>

      {error && <div className="board-error">{error}</div>}

      {asOf && <PastBanner day={asOf} onBack={() => setAsOf(null)} />}

      <RankingBoard
        rows={visible.map(row => ({
          ...row,
          key: String(row.id),
          rank: row.overallRank,
          grade: row.boardGrade,
          detail: row.gradeSource === "Final" ? row.draftResult : null,
          provisional: asOf ? null : provisionalNote(row),
          move: asOf || moves?.view !== viewKey ? undefined : moves.moves[String(row.id)],
          noCard: row.hasCard === false,
        }))}
        columns={columns}
        eyebrow={activeView.label}
        title={draftClass + " Big Board"}
        compactTiers={compactTiers}
        past={Boolean(asOf)}
        controls={
          draftClass >= 2027 && (live || days.length > 0) ? (
            <HistoryControls
              since={since}
              onSince={changeSince}
              moves={moves}
              failed={movesFailed}
              onOpen={() => setShowChanges(true)}
              days={days}
              asOf={asOf}
              onDate={setAsOf}
              live={live}
            />
          ) : null
        }
        loading={loading}
        tierNote={`Auto tiers · new tier at a ${TIER_GAP}+ point drop · tiers over ${MAX_TIER_SIZE} split at their biggest drop`}
        empty="No scouting-tab prospects match this filter."
      />
      {showChanges && moves?.changes && <WhatChanged label={activeView.label} moves={moves} onClose={closeChanges} />}
      <BoardStyles />
    </div>
  );
}
