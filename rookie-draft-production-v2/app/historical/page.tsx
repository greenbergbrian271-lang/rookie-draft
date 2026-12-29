"use client";

import { grade2 } from "@/lib/format-number";
import { useEffect, useMemo, useState } from "react";
import RankingBoard, { BoardStyles, posClass, type BoardColumn, type BoardRow } from "@/components/RankingBoard";
import { useDraftClass } from "@/lib/use-draft-class";

type Pos = "QB" | "RB" | "WR" | "TE";
type GradeRow = {
  id: string | number;
  name: string;
  position: Pos;
  college?: string;
  draft_class: number;
  scouting_status?: string;
  headshot_url?: string;
  scoutingGrade: number | null;
  preDraftGrade: number | null;
  finalGrade: number | null;
  authoritativeGrade: number | null;
  gradeSource: "Pre-Draft" | "Final";
  draftResult?: string | null;
  draftTeam?: string | null;
};
type RankedRow = GradeRow & {
  sourceYear: number;
  sourceGrade: number | null;
  poolRank: number | null;
  positionRank: number | null;
  classOverallRank: number | null;
  classPositionRank: number | null;
  tier: number | null;
  tierGapBefore: number | null;
};

const POSITIONS: Pos[] = ["QB", "RB", "WR", "TE"];
// Pooled classes have no real gaps between grades, so tiers here are fixed 5-point grade ranges. They mean the same
// thing whichever year is selected. Everything under 40 is one tier.
const TIER_SIZE = 5,
  TOP_TIER = 100,
  LAST_TIER = 40;
const LAST = (TOP_TIER - LAST_TIER) / TIER_SIZE + 2;
function tierFor(grade: number) {
  const shown = Math.round(grade * 100) / 100;
  return shown >= TOP_TIER ? 1 : shown < LAST_TIER ? LAST : Math.floor((TOP_TIER - shown - 0.001) / TIER_SIZE) + 2;
}
function tierRange(tier: number) {
  if (tier === 1) return grade2(TOP_TIER) + " and up";
  if (tier === LAST) return "Below " + grade2(LAST_TIER);
  const low = TOP_TIER - (tier - 1) * TIER_SIZE;
  return grade2(low) + " – " + grade2(low + TIER_SIZE - 0.01);
}
/** One colour per class, kept clear of the position colours and the same every time that class appears. */
const CLASS_COLORS = ["#f2c94c", "#7ddc6f", "#7cc7ff", "#ff8a65", "#b79bff", "#f58be0"];
const classColor = (year: number) =>
  CLASS_COLORS[(((year - 2022) % CLASS_COLORS.length) + CLASS_COLORS.length) % CLASS_COLORS.length];
const SOURCE_YEARS: Record<number, number[]> = {
  2022: [],
  2023: [2022, 2023],
  2024: [2022, 2023, 2024],
  2025: [2022, 2023, 2024, 2025],
  2026: [2022, 2023, 2024, 2025, 2026],
  2027: [2022, 2023, 2024, 2025, 2026, 2027],
};

const norm = (v: any) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
const asNum = (v: any) => {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? null : n;
};
function rankRows(
  rows: (GradeRow & {
    sourceYear: number;
    sourceGrade: number | null;
    classOverallRank: number | null;
    classPositionRank: number | null;
  })[],
): RankedRow[] {
  const positionRanks = new Map<string, number>();
  for (const pos of POSITIONS) {
    rows
      .filter(row => row.position === pos && row.sourceGrade != null)
      .sort(
        (a, b) =>
          (b.sourceGrade ?? -Infinity) - (a.sourceGrade ?? -Infinity) ||
          b.sourceYear - a.sourceYear ||
          a.name.localeCompare(b.name),
      )
      .forEach((row, index) => positionRanks.set(row.sourceYear + ":" + String(row.id), index + 1));
  }
  const sorted = [...rows].sort((a, b) => {
    if (a.sourceGrade == null && b.sourceGrade == null)
      return b.sourceYear - a.sourceYear || a.position.localeCompare(b.position) || a.name.localeCompare(b.name);
    if (a.sourceGrade == null) return 1;
    if (b.sourceGrade == null) return -1;
    return (
      b.sourceGrade - a.sourceGrade ||
      b.sourceYear - a.sourceYear ||
      a.position.localeCompare(b.position) ||
      a.name.localeCompare(b.name)
    );
  });
  let rank = 0;
  return sorted.map(row => ({
    ...row,
    poolRank: row.sourceGrade == null ? null : ++rank,
    positionRank: positionRanks.get(row.sourceYear + ":" + String(row.id)) ?? null,
    tier: row.sourceGrade == null ? null : tierFor(row.sourceGrade),
    tierGapBefore: null,
  }));
}

export default function Page() {
  const draftClass = useDraftClass();
  const sourceYears = SOURCE_YEARS[draftClass] || [];
  const [rows, setRows] = useState<RankedRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState<"ALL" | Pos>("ALL");
  const [classFilter, setClassFilter] = useState<"ALL" | number>("ALL");
  const [search, setSearch] = useState("");
  const [compactTiers, setCompactTiers] = useState(false);
  const [showGradeDetails, setShowGradeDetails] = useState(false);

  useEffect(() => {
    setPosition("ALL");
    setClassFilter("ALL");
    setSearch("");
  }, [draftClass]);

  useEffect(() => {
    if (!sourceYears.length) {
      setRows([]);
      setLoading(false);
      setError("");
      return;
    }
    let live = true;
    setLoading(true);
    setError("");
    Promise.all(
      sourceYears.map(async year => {
        const [gradesResponse, boardResponse] = await Promise.all([
          fetch("/api/grades?draftClass=" + year, { cache: "no-store" }),
          fetch("/api/final-board/live?view=base&draftClass=" + year, { cache: "no-store" }),
        ]);
        const gradesData = await gradesResponse.json();
        const boardData = await boardResponse.json();
        if (!gradesResponse.ok) throw new Error(gradesData?.error || "Could not load " + year + " grades");
        if (!boardResponse.ok) throw new Error(boardData?.error || "Could not load " + year + " Final Draft Board");
        return {
          year,
          rows: Array.isArray(gradesData) ? gradesData : [],
          boardRows: Array.isArray(boardData?.rows) ? boardData.rows : [],
        };
      }),
    )
      .then(groups => {
        if (!live) return;
        const combined: (GradeRow & {
          sourceYear: number;
          sourceGrade: number | null;
          classOverallRank: number | null;
          classPositionRank: number | null;
        })[] = [];
        for (const group of groups) {
          const boardRanks = new Map<string, { overallRank: number | null; positionRank: number | null }>();
          for (const boardRow of group.boardRows) {
            boardRanks.set(String(boardRow.id), {
              overallRank: asNum(boardRow.overallRank),
              positionRank: asNum(boardRow.positionRank),
            });
          }
          for (const raw of group.rows) {
            if (!POSITIONS.includes(raw.position)) continue;
            const row = raw as GradeRow;
            const authoritative = asNum(row.authoritativeGrade);
            const final = asNum(row.finalGrade);
            const pre = asNum(row.preDraftGrade);
            const classRanks = boardRanks.get(String(row.id));
            combined.push({
              ...row,
              sourceYear: group.year,
              sourceGrade: authoritative ?? final ?? pre,
              classOverallRank: classRanks?.overallRank ?? null,
              classPositionRank: classRanks?.positionRank ?? null,
            });
          }
        }
        setRows(rankRows(combined));
      })
      .catch((e: any) => {
        if (live) {
          setRows([]);
          setError(e?.message || "Could not build Historical Rankings");
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [draftClass]);

  const visible = useMemo(() => {
    const q = norm(search);
    return rows.filter(
      row =>
        (position === "ALL" || row.position === position) &&
        (classFilter === "ALL" || row.sourceYear === classFilter) &&
        (!q || norm(row.name + " " + (row.college || "") + " " + row.sourceYear).includes(q)),
    );
  }, [rows, position, classFilter, search]);

  const tierCounts = useMemo(() => {
    const m = new Map<number, number>();
    for (const row of visible) if (row.tier != null) m.set(row.tier, (m.get(row.tier) || 0) + 1);
    return m;
  }, [visible]);
  const classCounts = useMemo(
    () => Object.fromEntries(sourceYears.map(year => [year, rows.filter(row => row.sourceYear === year).length])),
    [rows, draftClass],
  );
  const top = rows.find(row => row.sourceGrade != null);
  const gradedCount = rows.filter(row => row.sourceGrade != null).length;

  const columns: BoardColumn<RankedRow & BoardRow>[] = [
    {
      key: "class",
      label: "Class",
      phone: () => false,
      cell: row => <span className={"board-year"}>{row.sourceYear}</span>,
    },
    {
      key: "classRank",
      label: "Rank in Class",
      phone: () => false,
      cell: row => (
        <span className="board-class-rank">
          {row.classOverallRank == null
            ? "—"
            : `#${row.classOverallRank} · ${row.position}${row.classPositionRank ?? "—"}`}
        </span>
      ),
    },
    ...(showGradeDetails
      ? [
          {
            key: "used",
            label: "Grade Used",
            cell: (row: RankedRow) => (
              <div className="grade-used">
                <span className={"grade-source " + (row.gradeSource === "Final" ? "final" : "pre")}>
                  {row.gradeSource === "Final" ? "Final Draft" : "Pre-Draft"}
                </span>
                <span className="muted">
                  Pre {grade2(asNum(row.preDraftGrade))} · Final {grade2(asNum(row.finalGrade))}
                </span>
              </div>
            ),
          },
        ]
      : []),
  ];

  function exportBoard() {
    const header = [
      "Rank",
      "Class Rank",
      "Class",
      "Pos Rank",
      "Class Pos Rank",
      "Position",
      "Player",
      "College",
      "Grade Source",
      "Pre-Draft Grade",
      "Final Grade",
      "Historical Grade",
      "Draft Result",
    ];
    const csv = [
      header,
      ...rows.map(row => [
        row.poolRank ?? "",
        row.classOverallRank ?? "",
        row.sourceYear,
        row.positionRank ? row.position + " " + row.positionRank : "",
        row.classPositionRank ? row.position + " " + row.classPositionRank : "",
        row.position,
        row.name,
        row.college || "",
        row.gradeSource || "",
        row.preDraftGrade == null ? "" : Number(row.preDraftGrade).toFixed(2),
        row.finalGrade == null ? "" : Number(row.finalGrade).toFixed(2),
        row.sourceGrade == null ? "" : row.sourceGrade.toFixed(2),
        row.draftResult || "",
      ]),
    ]
      .map(cols => cols.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "rookie-draft-" + draftClass + "-historical-rankings.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (draftClass === 2022) {
    return (
      <div className="board-page historical-unavailable">
        <div className="page-head board-head">
          <div>
            <div className="ey">2022 Rookie Class</div>
            <h1>Historical Rankings</h1>
            <p className="muted">Cross-class rankings begin once a prior draft class exists in the archive.</p>
          </div>
        </div>
        <div className="historical-unavailable-card">
          <span className="historical-unavailable-icon">↺</span>
          <h2>Historical Rankings not yet available</h2>
          <p>
            2022 is the first class in the historical dataset, so there is no earlier rookie class to compare it
            against.
          </p>
        </div>
        <BoardStyles />
        <style jsx global>
          {historyStyles}
        </style>
      </div>
    );
  }

  if (!sourceYears.length) {
    return (
      <div className="board-page historical-unavailable">
        <div className="page-head board-head">
          <div>
            <div className="ey">{draftClass} Rookie Class</div>
            <h1>Historical Rankings</h1>
          </div>
        </div>
        <div className="historical-unavailable-card">
          <h2>Historical Rankings not yet available</h2>
          <p>This draft class has not been configured for the historical comparison pool yet.</p>
        </div>
        <BoardStyles />
        <style jsx global>
          {historyStyles}
        </style>
      </div>
    );
  }

  return (
    <div className="board-page">
      <div className="page-head board-head">
        <div>
          <div className="ey">{draftClass} Rookie Class · Cross-Class Board</div>
          <h1>Historical Rankings</h1>
          <p className="muted">
            A Final Draft Board-style comparison of the selected {draftClass} class against every available class that
            came before it.
          </p>
        </div>
        <span className="status cloud">
          ● {sourceYears.length} classes · {gradedCount} graded players
        </span>
      </div>

      <div className="board-rule-strip">
        <span>
          <b>Comparison pool:</b> {sourceYears[0]}–{sourceYears[sourceYears.length - 1]}, including the selected{" "}
          {draftClass} class.
        </span>
        <span>
          <b>Apples-to-apples ranking:</b> exact Final Grade when available, otherwise Pre-Draft Grade. No league,
          positional-multiplier, or handcuff adjustments.
        </span>
      </div>

      <div className="history-summary-grid">
        <div>
          <span>Classes</span>
          <strong>{sourceYears.length}</strong>
          <small>{sourceYears.join(" · ")}</small>
        </div>
        <div>
          <span>Prospects</span>
          <strong>{rows.length}</strong>
          <small>{gradedCount} with a ranking grade</small>
        </div>
        <div>
          <span>{draftClass} Class</span>
          <strong>{classCounts[draftClass] || 0}</strong>
          <small>players in the focal class</small>
        </div>
        <div>
          <span>Top Historical Grade</span>
          <strong>{top ? grade2(top.sourceGrade) : "—"}</strong>
          <small>{top ? top.name + " · " + top.sourceYear : "No graded prospects"}</small>
        </div>
      </div>

      <div className="history-class-tabs" role="tablist" aria-label="Draft class filter">
        <button type="button" className={classFilter === "ALL" ? "active" : ""} onClick={() => setClassFilter("ALL")}>
          All Classes <span>{rows.length}</span>
        </button>
        {[...sourceYears].reverse().map(year => (
          <button
            type="button"
            key={year}
            className={(classFilter === year ? "active " : "") + (year === draftClass ? "focal" : "")}
            onClick={() => setClassFilter(year)}
          >
            <i className="history-class-dot" style={{ background: classColor(year) }} />
            {year}
            {year === draftClass && <small>FOCAL</small>}
            <span>{classCounts[year] || 0}</span>
          </button>
        ))}
      </div>

      <div className="board-toolbar">
        <div className="board-search-wrap">
          <span>⌕</span>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search player, college, or class…"
          />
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
            title="Keep tier breaks but collapse them to a thin marker"
          >
            <input type="checkbox" checked={compactTiers} onChange={e => setCompactTiers(e.target.checked)} />
            <span>Compact tiers</span>
          </label>
          <label
            className={"board-detail-toggle " + (showGradeDetails ? "active" : "")}
            title="Show the underlying Pre-Draft and Final Draft grades"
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

      <RankingBoard
        rows={visible.map(row => ({
          ...row,
          key: row.sourceYear + ":" + row.id,
          rank: row.poolRank,
          grade: row.sourceGrade,
          detail: row.draftResult,
          accent: classColor(row.sourceYear),
          tierLabel:
            row.tier == null
              ? undefined
              : `${tierRange(row.tier)} · ${tierCounts.get(row.tier)} ${tierCounts.get(row.tier) === 1 ? "player" : "players"}`,
        }))}
        columns={columns}
        eyebrow={classFilter === "ALL" ? "All Eligible Classes" : classFilter + " Class"}
        title={draftClass + " Historical Big Board"}
        compactTiers={compactTiers}
        loading={loading}
        tierNote={`Tiers are ${TIER_SIZE}-point grade ranges`}
        empty={error ? "" : "No prospects match the current filters."}
        phoneChips={row => <span className={"board-year board-phone-only"}>{row.sourceYear}</span>}
        phoneDetail={row =>
          row.classOverallRank == null
            ? "Not ranked in his class"
            : `#${row.classOverallRank} in ${row.sourceYear} · ${row.position}${row.classPositionRank ?? "—"}`
        }
      />
      <BoardStyles />
      <style jsx global>
        {historyStyles}
      </style>
    </div>
  );
}

const historyStyles = `
  .history-summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-bottom:12px}
  .history-summary-grid>div{min-width:0;padding:12px 13px;border:1px solid var(--line);border-radius:var(--radius-md);background:linear-gradient(180deg,#0d1e35,var(--sidebar))}
  .history-summary-grid span{display:block;color:#8099bb;font-size:10px;font-weight:950;text-transform:uppercase;letter-spacing:.08em}
  .history-summary-grid strong{display:block;margin-top:4px;color:var(--text);font-size:23px;font-variant-numeric:tabular-nums}
  .history-summary-grid small{display:block;overflow:hidden;margin-top:3px;color:#7890b0;font-size:10px;white-space:nowrap;text-overflow:ellipsis}
  .history-class-tabs{display:flex;gap:7px;overflow-x:auto;padding:2px 0 11px}
  .history-class-tabs button{display:inline-flex;align-items:center;gap:7px;flex:0 0 auto;background:var(--panel);border:1px solid var(--line-strong);color:#9eb2ce;border-radius:var(--radius-sm);padding:8px 11px;font-size:11px;font-weight:900}
  .history-class-dot{width:9px;height:9px;border-radius:50%}
  .history-class-tabs button:hover{background:var(--surface-hover);color:#fff}
  .history-class-tabs button.active{background:var(--surface-hover);border:1px solid var(--cyan);color:var(--text);box-shadow:none}
  .history-class-tabs button.focal:not(.active){border-color:#5b567d}
  .history-class-tabs button small{padding:2px 4px;border-radius:999px;background:#704fc1;color:#f0eaff;font-size:9px;letter-spacing:.06em}
  .history-class-tabs button span{min-width:20px;padding:2px 5px;border-radius:999px;background:var(--sidebar);color:#718cac;font-size:10px;font-variant-numeric:tabular-nums}
  .historical-unavailable-card{display:grid;place-items:center;max-width:720px;margin:70px auto 0;padding:48px 28px;border:1px solid var(--line-strong);border-radius:var(--radius-lg);background:linear-gradient(180deg,var(--panel2),var(--sidebar));text-align:center;box-shadow:0 18px 55px rgba(0,0,0,.18)}
  .historical-unavailable-icon{display:grid;place-items:center;width:52px;height:52px;margin-bottom:12px;border:1px solid #3c638c;border-radius:50%;background:var(--surface-hover);color:#8ec9ff;font-size:25px;font-weight:900}
  .historical-unavailable-card h2{margin:0;color:var(--text);font-size:24px}.historical-unavailable-card p{max-width:520px;margin:9px 0 0;color:#829abc;line-height:1.55}
  @media(max-width:1100px){.history-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:700px){.historical-unavailable-card{margin-top:30px}}
`;
