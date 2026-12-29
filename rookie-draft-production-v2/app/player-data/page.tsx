"use client";
import { num2, capDecimals } from "@/lib/format-number";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, RotateCcw, Search } from "lucide-react";
import { useDraftClass } from "@/lib/use-draft-class";
type Position = "QB" | "RB" | "WR" | "TE";
type SortState = { column: string; direction: "asc" | "desc" } | null;
const positions: Position[] = ["QB", "RB", "WR", "TE"],
  hidden = new Set(["Team Context", "Percentiles"]);
const text = (v: any) => (v == null ? "" : typeof v === "object" ? "" : String(v).trim());
const toNumber = (v: any) => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = text(v).replace(/[%,$]/g, "").replace(/,/g, "");
  if (!s || !/^-?\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const compare = (a: any, b: any) => {
  const na = toNumber(a),
    nb = toNumber(b);
  return na != null && nb != null
    ? na - nb
    : text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: "base" });
};
const kindFor = (label: string, index: number) => {
  const key = label.toLowerCase();
  if (label === "Player") return "identity";
  if (label === "College") return "school";
  if (/grade|score|rank|rating|percentile/.test(key)) return "grade";
  if (/height|weight|age|class|dash|forty|40|hand|arm|bmi/.test(key)) return "bio";
  if (
    /target|reception|catch|route|snap|rush|attempt|yard|touchdown|td|pass|pressure|sack|drop|epa|ypa|ypc|share|rate|%/.test(
      key,
    )
  )
    return "metric";
  return index < 2 ? "identity" : "default";
};
export default function Page() {
  const draftClass = useDraftClass();
  const [position, setPosition] = useState<Position>("QB"),
    [season, setSeason] = useState<number | null>(null),
    [data, setData] = useState<any>({ rows: [] }),
    [loading, setLoading] = useState(true),
    [query, setQuery] = useState(""),
    [sort, setSort] = useState<SortState>(null),
    [compact, setCompact] = useState(true),
    [showEmptyColumns, setShowEmptyColumns] = useState(false);
  useEffect(() => {
    setSeason(null);
  }, [draftClass]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    const seasonQuery = season == null ? "" : "&season=" + encodeURIComponent(String(season));
    fetch(
      "/api/player-data?position=" + position + "&draftClass=" + encodeURIComponent(String(draftClass)) + seasonQuery,
      { cache: "no-store" },
    )
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error || "Could not load Player Data");
        return j;
      })
      .then(j => {
        if (active) setData(j);
      })
      .catch(e => {
        if (active) setData({ rows: [], error: e?.message || "Could not load Player Data" });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [position, draftClass, season]);
  const body = useMemo(() => (Array.isArray(data.rows) ? data.rows : []), [data.rows]);
  const columns = useMemo(() => {
    const keys = new Set<string>();
    body.forEach((r: any) =>
      Object.entries(r || {}).forEach(([k, v]) => {
        if (!hidden.has(k) && (typeof v !== "object" || v == null)) keys.add(k);
      }),
    );
    return [...keys].sort(
      (a, b) =>
        (a === "Player" ? 0 : a === "College" ? 1 : a === "Eligibility" ? 2 : 10) -
        (b === "Player" ? 0 : b === "College" ? 1 : b === "Eligibility" ? 2 : 10),
    );
  }, [body]);
  const visibleColumns = useMemo(
    () => columns.filter(k => showEmptyColumns || body.some((r: any) => text(r?.[k]) !== "")),
    [columns, body, showEmptyColumns],
  );
  // "%" columns are stored as fractions (0.062); show 6.2% so capping at 2 decimals doesn't lose the value.
  const fractions = useMemo(
    () =>
      new Set(
        columns.filter(k => {
          if (!k.includes("%")) return false;
          const ns = body.map((r: any) => r?.[k]).filter((v: any) => text(v) !== "");
          return (
            ns.length > 0 &&
            ns.every((v: any) => !text(v).includes("%") && toNumber(v) != null && Math.abs(toNumber(v)!) <= 1.5)
          );
        }),
      ),
    [columns, body],
  );
  const shown = (column: string, v: any) =>
    fractions.has(column) && toNumber(v) != null
      ? num2(toNumber(v)! * 100) + "%"
      : capDecimals(typeof v === "object" ? "" : v);
  const needle = query.trim().toLowerCase(),
    filtered = useMemo(
      () => body.filter((r: any) => !needle || visibleColumns.some(k => text(r?.[k]).toLowerCase().includes(needle))),
      [body, needle, visibleColumns],
    );
  const rows = useMemo(() => {
    if (!sort) return filtered;
    return [...filtered].sort(
      (a: any, b: any) => compare(a?.[sort.column], b?.[sort.column]) * (sort.direction === "asc" ? 1 : -1),
    );
  }, [filtered, sort]);
  const threshold = data.threshold || null,
    warehouse = Number(data.warehouseVersion || 0) >= 2 && Boolean(threshold),
    availableSeasons = Array.isArray(data.availableSeasons) ? data.availableSeasons : [],
    displaySeason = Number(data.season) || null,
    analysisSeason = Number(data.analysisSeason) || displaySeason,
    isAnalysisSeason = Boolean(data.isAnalysisSeason),
    hasViewChanges = query !== "" || sort !== null || !compact || showEmptyColumns;
  function toggleSort(column: string) {
    setSort(current =>
      !current || current.column !== column
        ? { column, direction: "asc" }
        : current.direction === "asc"
          ? { column, direction: "desc" }
          : null,
    );
  }
  function resetView() {
    setQuery("");
    setSort(null);
    setCompact(true);
    setShowEmptyColumns(false);
  }
  function selectPosition(next: Position) {
    setPosition(next);
    setQuery("");
    setSort(null);
    setShowEmptyColumns(false);
  }
  return (
    <div className="player-data-page" data-position={position}>
      <section className="pd-hero">
        <div className="pd-hero-copy">
          <span className="ey">
            Scouting Database · Player Data · {displaySeason ? displaySeason + " Season" : "Season unavailable"} · Draft
            Class {draftClass}
          </span>
          <h1>{position} Player Data</h1>
          <p>
            {warehouse
              ? "Viewing the " + displaySeason + " season warehouse projection."
              : "Viewing " + (displaySeason || "the canonical") + " season reference data."}{" "}
            {analysisSeason ? "Scouting and player cards use the " + analysisSeason + " season analysis dataset." : ""}
          </p>
        </div>
        <div className="pd-summary">
          <div>
            <span>Data season</span>
            <strong>{displaySeason ?? "—"}</strong>
          </div>
          <div>
            <span>Displayed</span>
            <strong>{body.length}</strong>
          </div>
          <div>
            <span>Percentile pool</span>
            <strong>{threshold?.eligibleCount ?? "—"}</strong>
          </div>
          <div>
            <span>Scout overrides</span>
            <strong>{threshold?.scoutOverrideCount ?? "—"}</strong>
          </div>
        </div>
      </section>
      <section className="pd-season-bar">
        <div className="pd-season-label">
          <span className="ey">Data season</span>
          <b>{displaySeason ? displaySeason + " season" : "Unavailable"}</b>
          <small>
            {isAnalysisSeason
              ? "Analysis dataset · used by Scouting + player cards"
              : "Historical view · browsing only"}
          </small>
        </div>
        <div className="pd-season-tabs">
          {availableSeasons.length ? (
            availableSeasons.map((year: number) => (
              <button
                key={year}
                className={displaySeason === year ? "active" : ""}
                onClick={() => setSeason(year === analysisSeason ? null : year)}
              >
                <b>{year}</b>
                <small>{year === analysisSeason ? "Analysis" : "Historical"}</small>
              </button>
            ))
          ) : (
            <span className="muted">No stored seasons yet.</span>
          )}
        </div>
        <div className="pd-season-note">
          Analysis always follows the most recent completed dataset you have designated for Draft Class {draftClass}.
        </div>
      </section>
      <nav className="pd-position-tabs" aria-label="Player data position">
        {positions.map(pos => (
          <button key={pos} className={position === pos ? "active" : ""} onClick={() => selectPosition(pos)}>
            <span className="pd-position-mark">{pos}</span>
            <span className="pd-position-copy">
              <b>{pos} Data</b>
              <small>
                {position === pos && threshold
                  ? String(threshold.thresholdValue) + " " + threshold.volumeMetric
                  : "Player Data"}
              </small>
            </span>
          </button>
        ))}
      </nav>
      {warehouse && (
        <div
          className="card"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(4,minmax(0,1fr))",
            gap: 10,
            borderColor: "var(--line-strong)",
          }}
        >
          <div>
            <span className="ey">Threshold</span>
            <b>
              {threshold.volumeMetric}: {threshold.thresholdValue}+
            </b>
            <div className="muted" style={{ fontSize: 10 }}>
              20% of leader {threshold.leaderVolume}, rounded up.
            </div>
          </div>
          <div>
            <span className="ey">Percentile population</span>
            <b>{threshold.eligibleCount} eligible</b>
            <div className="muted" style={{ fontSize: 10 }}>
              Only these players define percentiles.
            </div>
          </div>
          <div>
            <span className="ey">Scouting overrides</span>
            <b>{threshold.scoutOverrideCount} displayed</b>
            <div className="muted" style={{ fontSize: 10 }}>
              Compared to the pool, never included in it.
            </div>
          </div>
          <div>
            <span className="ey">Warehouse</span>
            <b>{threshold.storedCount} stored</b>
            <div className="muted" style={{ fontSize: 10 }}>
              Filtered players and unused fields remain in Turso.
            </div>
          </div>
        </div>
      )}
      <section className="pd-controls">
        <label className="pd-search">
          <Search size={17} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={"Search " + position + " players, schools or metrics…"}
          />
          {query && <button onClick={() => setQuery("")}>×</button>}
        </label>
        <div className="pd-control-group">
          <label className="pd-switch">
            <input type="checkbox" checked={showEmptyColumns} onChange={e => setShowEmptyColumns(e.target.checked)} />
            <span />
            <em>
              <Columns3 size={14} />
              Empty columns
            </em>
          </label>
          <label className="pd-switch">
            <input type="checkbox" checked={compact} onChange={e => setCompact(e.target.checked)} />
            <span />
            <em>Compact rows</em>
          </label>
          <button className="pd-reset" onClick={resetView} disabled={!hasViewChanges}>
            <RotateCcw size={14} />
            Reset
          </button>
        </div>
      </section>
      <section className="pd-table-card">
        <header className="pd-table-card-head">
          <div>
            <span className="pd-kicker">{warehouse ? "PFF warehouse projection" : "Canonical reference"}</span>
            <h2>
              {loading
                ? "Loading…"
                : data.error
                  ? "Player Data unavailable"
                  : rows.length === body.length
                    ? String(body.length) + " players"
                    : String(rows.length) + " of " + String(body.length) + " players"}
            </h2>
          </div>
          <div className="pd-table-status">
            {data.referenceSource && <span>{data.referenceSource}</span>}
            {data.importedAt && <span>Imported {new Date(data.importedAt).toLocaleString()}</span>}
            {sort && (
              <span>
                Sorted by <b>{sort.column}</b> · {sort.direction}
              </span>
            )}
          </div>
        </header>
        {data.error ? (
          <div className="pd-no-results">{data.error}</div>
        ) : (
          <div className={"pd-table-wrap " + (compact ? "compact" : "")}>
            <table className="pd-table">
              <thead>
                <tr>
                  {visibleColumns.map((column, index) => {
                    const active = sort?.column === column;
                    return (
                      <th
                        key={column}
                        data-kind={kindFor(column, index)}
                        className={index < 2 ? "pd-sticky-col pd-sticky-" + String(index + 1) : ""}
                      >
                        <button onClick={() => toggleSort(column)} className={active ? "sorted" : ""}>
                          <span>{column}</span>
                          {active ? (
                            sort?.direction === "asc" ? (
                              <ArrowUp size={13} />
                            ) : (
                              <ArrowDown size={13} />
                            )
                          ) : (
                            <ArrowUpDown size={12} />
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td className="pd-no-results" colSpan={Math.max(visibleColumns.length, 1)}>
                      Loading {position} Player Data…
                    </td>
                  </tr>
                ) : rows.length ? (
                  rows.map((row: any, rowIndex: number) => (
                    <tr key={(text(row.Player) || "row") + "-" + String(rowIndex)}>
                      {visibleColumns.map((column, index) => {
                        const value = text(row?.[column]),
                          numeric = toNumber(row?.[column]) != null && column !== "Player" && column !== "College";
                        return (
                          <td
                            key={column}
                            data-kind={kindFor(column, index)}
                            data-empty={!value || undefined}
                            className={
                              (index < 2 ? "pd-sticky-col pd-sticky-" + String(index + 1) : "") +
                              " " +
                              (numeric ? "numeric" : "")
                            }
                          >
                            {column === "Eligibility" ? (
                              <span
                                style={{
                                  display: "inline-flex",
                                  padding: "3px 7px",
                                  borderRadius: 999,
                                  border: "1px solid var(--line-strong)",
                                  fontSize: 9,
                                  fontWeight: 900,
                                  color: value === "Scouting Override" ? "var(--yellow)" : "#83e3d3",
                                }}
                              >
                                {value || "—"}
                              </span>
                            ) : value ? (
                              shown(column, row?.[column])
                            ) : (
                              <span className="pd-empty-value">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="pd-no-results" colSpan={Math.max(visibleColumns.length, 1)}>
                      No players match this view.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <style jsx global>{`
      .player-data-page{--pd-accent:var(--pos-qb);--pd-accent-soft:rgba(252,43,109,.13);display:grid;gap:14px;min-width:0}
      .player-data-page[data-position="RB"]{--pd-accent:var(--pos-rb);--pd-accent-soft:rgba(32,206,183,.13)}
      .player-data-page[data-position="WR"]{--pd-accent:var(--pos-wr);--pd-accent-soft:rgba(88,167,255,.13)}
      .player-data-page[data-position="TE"]{--pd-accent:var(--pos-te);--pd-accent-soft:rgba(254,173,88,.14)}
      .pd-hero{position:relative;display:flex;align-items:flex-end;justify-content:space-between;gap:28px;overflow:hidden;padding:24px 26px;border:1px solid var(--line);border-radius:var(--radius-lg);background:radial-gradient(circle at 100% 0,var(--pd-accent-soft),transparent 42%),linear-gradient(135deg,var(--panel),var(--sidebar) 72%);box-shadow:0 18px 48px rgba(0,0,0,.18)}
      .pd-hero:before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:var(--pd-accent)}
      .pd-hero-copy{max-width:760px}.pd-hero-copy h1{font-size:34px;line-height:1.05;margin:5px 0 9px}.pd-hero-copy p{margin:0;color:var(--muted);line-height:1.55;max-width:710px}
      .pd-summary{display:grid;grid-template-columns:repeat(4,minmax(90px,1fr));gap:8px;min-width:440px}
      .pd-summary div{padding:11px 13px;border:1px solid #284467;border-radius:var(--radius-md);background:rgba(5,15,29,.55);backdrop-filter:blur(8px)}
      .pd-summary span{display:block;color:#7e96b7;text-transform:uppercase;letter-spacing:.08em;font-size:10px;font-weight:950}.pd-summary strong{display:block;margin-top:4px;font-size:21px;font-variant-numeric:tabular-nums}
      .pd-season-bar{display:grid;grid-template-columns:auto minmax(0,1fr) minmax(240px,360px);align-items:center;gap:14px;padding:11px 13px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--panel)}.pd-season-label{display:grid;min-width:155px}.pd-season-label b{font-size:18px;margin-top:2px}.pd-season-label small{color:#7891b2;font-size:10px;margin-top:2px}.pd-season-tabs{display:flex;gap:7px;align-items:center;overflow:auto;padding:2px}.pd-season-tabs button{display:grid;gap:1px;min-width:76px;padding:8px 11px;background:var(--panel);border:1px solid var(--line-strong);border-radius:var(--radius-sm);color:#9fb3ce;text-align:left}.pd-season-tabs button:hover{border-color:#496d98;color:#fff}.pd-season-tabs button.active{background:var(--pd-accent-soft);border-color:var(--pd-accent);color:#fff;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pd-accent) 20%,transparent)}.pd-season-tabs b{font-size:14px}.pd-season-tabs small{font-size:10px;color:#7189a9;text-transform:uppercase;letter-spacing:.05em}.pd-season-tabs button.active small{color:#b9c8da}.pd-season-note{color:#7f96b6;font-size:10px;line-height:1.45;text-align:right}
      .pd-position-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
      .pd-position-tabs button{position:relative;justify-content:flex-start;gap:10px;min-width:0;padding:11px 13px;background:var(--panel);border:1px solid var(--line);color:#9db0cb;border-radius:var(--radius-md);text-align:left;transition:.15s ease}
      .pd-position-tabs button:hover{border-color:var(--line-strong);background:var(--panel2);color:var(--text)}.pd-position-tabs button.active{border-color:color-mix(in srgb,var(--pd-accent) 58%,var(--line-strong));background:var(--pd-accent-soft);color:#fff;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pd-accent) 25%,transparent)}
      .pd-position-mark{display:grid;place-items:center;min-width:37px;height:32px;border-radius:var(--radius-sm);background:var(--surface-hover);border:1px solid var(--line-strong);font-size:11px;font-weight:950;letter-spacing:.04em}.pd-position-tabs button.active .pd-position-mark{background:var(--pd-accent);border-color:var(--pd-accent);color:var(--bg)}
      .pd-position-copy{min-width:0}.pd-position-copy b,.pd-position-copy small{display:block}.pd-position-copy b{font-size:12px}.pd-position-copy small{margin-top:2px;color:#718aab;font-size:10px}.pd-position-tabs button.active small{color:#aebfd5}
      .pd-controls{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 11px;border:1px solid var(--line);border-radius:var(--radius-md);background:var(--panel)}
      .pd-search{display:grid;grid-template-columns:auto minmax(180px,420px) auto;align-items:center;gap:8px;min-width:min(520px,55vw);padding:0 10px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--sidebar);color:#6983a6}
      .pd-search:focus-within{border-color:#4b719e;box-shadow:0 0 0 3px rgba(88,167,255,.08)}.pd-search input{height:38px;padding:0;border:0;background:transparent;outline:0}.pd-search button{width:25px;height:25px;padding:0;background:transparent;color:var(--muted);font-size:18px}.pd-search button:hover{color:#fff}
      .pd-control-group{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}.pd-switch{position:relative;display:flex;align-items:center;gap:7px;padding:6px 8px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--panel);cursor:pointer}.pd-switch input{position:absolute;opacity:0;pointer-events:none;width:1px;height:1px;padding:0;border:0;left:0;top:0}.pd-switch>span{position:relative;width:28px;height:16px;border-radius:999px;background:var(--line);transition:.15s}.pd-switch>span:after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:#8398b4;transition:.15s}.pd-switch input:checked+span{background:var(--pd-accent)}.pd-switch input:checked+span:after{transform:translateX(12px);background:var(--bg)}.pd-switch em{display:flex;align-items:center;gap:5px;color:#a7bad3;font-style:normal;font-size:10px;font-weight:850;white-space:nowrap}
      .pd-reset{gap:6px;padding:8px 10px;background:transparent;border:1px solid var(--line-strong);color:#a7bad3;font-size:10px}.pd-reset:hover:not(:disabled){background:var(--surface-hover);color:#fff}.pd-reset:disabled{opacity:.38;cursor:default}
      .pd-table-card{min-width:0;border:1px solid var(--line);border-radius:15px;background:var(--sidebar);overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.14)}
      .pd-table-card-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:15px 17px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#0d1e35,var(--panel))}
      .pd-kicker{display:block;color:var(--pd-accent);font-size:10px;font-weight:950;text-transform:uppercase;letter-spacing:.12em}.pd-table-card-head h2{margin:4px 0 0;font-size:19px}.pd-table-status{display:flex;align-items:center;gap:7px;flex-wrap:wrap;justify-content:flex-end}.pd-table-status>span{padding:5px 8px;border:1px solid #284467;border-radius:999px;background:var(--sidebar);color:#7f97b7;font-size:10px;font-weight:800}.pd-table-status b{color:#dce8f7}
      .pd-table-wrap{overflow:auto;max-height:calc(100vh - 330px);min-height:360px;scrollbar-color:var(--line-strong) var(--sidebar);scrollbar-width:thin}
      .pd-table{width:max-content;min-width:100%;border-collapse:separate;border-spacing:0;font-size:11px;color:#dbe7f6;font-variant-numeric:tabular-nums}
      .pd-table th,.pd-table td{min-width:112px;max-width:220px;border-right:1px solid var(--surface-hover);border-bottom:1px solid var(--surface-hover);padding:10px 11px;background:var(--panel);white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
      .pd-table th{position:sticky;top:0;z-index:8;padding:0;background:var(--panel2);border-bottom-color:var(--line-strong)}
      .pd-table th button{width:100%;min-height:42px;justify-content:space-between;gap:8px;padding:9px 10px;border:0;border-radius:0;background:transparent;color:var(--muted);text-align:left;font-size:10px;font-weight:950;text-transform:uppercase;letter-spacing:.045em}
      .pd-table th button:hover{background:var(--surface-hover);color:#fff}.pd-table th button.sorted{background:var(--pd-accent-soft);color:#fff;box-shadow:inset 0 -2px 0 var(--pd-accent)}
      .pd-table th[data-kind="identity"] button,.pd-table th[data-kind="school"] button{color:#e3edf9}.pd-table th[data-kind="grade"] button{color:#9fe0ff}.pd-table th[data-kind="bio"] button{color:#c6b6ff}
      .pd-table tbody tr:nth-child(even) td{background:var(--sidebar)}.pd-table tbody tr:hover td{background:var(--panel2)}.pd-table tbody tr:hover .pd-sticky-col{background:var(--surface-hover)}
      .pd-table td.numeric{text-align:right;color:#c9d9ec}.pd-table td[data-kind="identity"]{font-weight:900;color:var(--text)}.pd-table td[data-kind="school"]{color:#aec0d8;font-weight:800}.pd-table td[data-kind="grade"]{color:#a9e2ff;font-weight:900}.pd-table td[data-empty="true"]{color:#4f6787}
      .pd-table .pd-sticky-col{position:sticky;z-index:5}.pd-table .pd-sticky-1{left:0;min-width:190px;max-width:190px}.pd-table .pd-sticky-2{left:190px;min-width:160px;max-width:160px;box-shadow:5px 0 12px rgba(0,0,0,.14)}
      .pd-table th.pd-sticky-col{z-index:12}.pd-table th.pd-sticky-1,.pd-table th.pd-sticky-2{background:var(--surface-hover)}.pd-table tbody .pd-sticky-col{background:var(--panel)}
      .pd-table-wrap.compact .pd-table td{padding-top:6px;padding-bottom:6px}.pd-table-wrap.compact .pd-table th button{min-height:35px;padding-top:7px;padding-bottom:7px}
      .pd-empty-value{color:#405978}.pd-no-results{height:260px!important;text-align:center!important;color:#7891b2!important;background:var(--sidebar)!important;font-size:12px}
      @media(max-width:1080px){.pd-hero{align-items:flex-start}.pd-summary{min-width:360px}.pd-season-bar{grid-template-columns:auto 1fr}.pd-season-note{grid-column:1/-1;text-align:left}.pd-search{min-width:360px}.pd-control-group{justify-content:flex-start}.pd-controls{align-items:stretch;flex-direction:column}.pd-search{width:100%;min-width:0;grid-template-columns:auto minmax(0,1fr) auto}.pd-control-group{justify-content:flex-end}.pd-table-wrap{max-height:calc(100vh - 360px)}}
      @media(max-width:760px){.pd-hero{display:block;padding:20px}.pd-summary{margin-top:18px;min-width:0;grid-template-columns:repeat(2,1fr)}.pd-season-bar{grid-template-columns:1fr}.pd-season-note{grid-column:auto}.pd-position-tabs{grid-template-columns:repeat(2,1fr)}.pd-control-group{justify-content:flex-start}.pd-table-card-head{display:block}.pd-table-status{justify-content:flex-start;margin-top:9px}.pd-table-wrap{max-height:none;min-height:420px}.pd-table .pd-sticky-1{min-width:160px;max-width:160px}.pd-table .pd-sticky-2{left:160px;min-width:140px;max-width:140px}}
      @media(max-width:520px){.pd-summary{grid-template-columns:repeat(2,1fr)}.pd-summary div{padding:9px}.pd-summary strong{font-size:18px}.pd-position-tabs{gap:6px}.pd-position-tabs button{padding:9px}.pd-switch em{font-size:10px}.pd-table .pd-sticky-2{position:static;box-shadow:none}.pd-table th.pd-sticky-2{position:sticky;top:0}}
    `}</style>
    </div>
  );
}
