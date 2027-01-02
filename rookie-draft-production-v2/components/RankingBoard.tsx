"use client";
// The ranked player table used by both the Final Draft Board and Historical Rankings, so the two always match.
import ReturningTag from "@/components/ReturningTag";
import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import PlayerImage from "@/components/PlayerImage";
import PlayerName from "@/components/PlayerName";
import { MoveArrows } from "@/components/BoardHistory";
import type { Move } from "@/lib/board-moves";
import { grade2 } from "@/lib/format-number";
import { schoolStyle } from "@/lib/school-colors";

type Pos = "QB" | "RB" | "WR" | "TE";
export type BoardRow = {
  key: string;
  id: string | number;
  name: string;
  position: Pos;
  college?: string;
  draft_class: number;
  headshot_url?: string | null;
  rank: number | null;
  positionRank: number | null;
  tier: number | null;
  tierGapBefore: number | null;
  grade: number | null;
  /** Draft result line under the name. */
  detail?: string | null;
  /** Shows a Provisional tag; tapping it opens this explanation. */
  provisional?: string | null;
  /** Replaces the default tier description. */
  tierLabel?: string;
  /** Movement since an earlier save, shown under the rank. */
  move?: Move;
  /** True when he is no longer in the site, so his name can't open a card. */
  noCard?: boolean;
  /** Colour for the row's left edge. */
  accent?: string;
};
/** Extra columns between the prospect and the grade. On phones they become a line under the player, unless phone is false. */
export type BoardColumn<T> = {
  key: string;
  label: string;
  className?: (row: T) => string;
  phone?: (row: T) => boolean;
  cell: (row: T) => ReactNode;
};

export const posClass = (position: Pos) => "board-pos board-pos-" + position.toLowerCase();
const gradeTone = (v: number | null) =>
  v == null ? "missing" : v >= 85 ? "elite" : v >= 75 ? "plus" : v >= 65 ? "solid" : v >= 55 ? "fringe" : "concern";
const heatColor = (ratio: number) => `hsl(${Math.round(Math.max(0, Math.min(1, ratio)) * 120)} 72% 48%)`;

export default function RankingBoard<T extends BoardRow>({
  rows,
  columns = [],
  eyebrow,
  title,
  tierNote,
  compactTiers,
  loading,
  empty,
  phoneChips,
  phoneDetail,
  controls,
  past,
}: {
  rows: T[];
  columns?: BoardColumn<T>[];
  eyebrow: string;
  title: string;
  tierNote: string;
  compactTiers: boolean;
  loading: boolean;
  empty: string;
  phoneChips?: (row: T) => ReactNode;
  phoneDetail?: (row: T) => string;
  /** Extra controls under the title. */
  controls?: ReactNode;
  /** An earlier saved board: tags about today are left off. */
  past?: boolean;
}) {
  const [openNote, setOpenNote] = useState<string | null>(null);
  return (
    <section className="board-card">
      <div className={"board-card-head" + (controls ? " has-controls" : "")}>
        <div>
          <span className="ey">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        <div className="board-auto-stack">
          <span className="board-auto-note">Automatically sorted by grade</span>
          <span className="board-tier-note">{tierNote}</span>
        </div>
        {controls && <div className="board-controls">{controls}</div>}
      </div>
      {loading ? (
        <div className="board-loading">Building the board…</div>
      ) : (
        <div className="board-table-wrap">
          <table className="final-board-table">
            <thead>
              <tr>
                <th className="rank-col">#</th>
                <th>Pos Rank</th>
                <th>Prospect</th>
                {columns.map(c => (
                  <th key={c.key}>{c.label}</th>
                ))}
                <th className="board-grade-col">Grade</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const startsTier = row.tier != null && (index === 0 || rows[index - 1]?.tier !== row.tier);
                const tierText =
                  row.tierLabel ??
                  (row.tier === 1
                    ? "Top grade cluster"
                    : row.tierGapBefore != null
                      ? grade2(row.tierGapBefore) + " point drop from the previous prospect"
                      : "Automatic grade tier");
                return (
                  <Fragment key={row.key}>
                    {startsTier && (
                      <tr className={"board-tier-row " + (compactTiers ? "compact" : "")}>
                        <td colSpan={4 + columns.length}>
                          <div
                            className={"board-tier-break " + (compactTiers ? "compact" : "")}
                            title={`Tier ${row.tier} · ${tierText}`}
                          >
                            <strong>{(compactTiers ? "T" : "Tier ") + row.tier}</strong>
                            {compactTiers ? <i /> : <span>{tierText}</span>}
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr
                      className={row.accent ? "board-accent-row" : undefined}
                      style={row.accent ? ({ "--row-accent": row.accent } as CSSProperties) : undefined}
                    >
                      <td className="overall-rank">
                        {row.rank ?? "—"}
                        <MoveArrows move={row.move} />
                      </td>
                      <td className="board-desktop-only">
                        <span className={posClass(row.position)}>
                          {row.position}
                          {row.positionRank ?? "—"}
                        </span>
                      </td>
                      <td>
                        <div className="board-player">
                          <PlayerImage player={row} className="board-photo" initialsClassName="board-photo" />
                          <div className="board-player-copy">
                            <div className="board-player-main">
                              {row.noCard ? (
                                <span className="board-player-name">{row.name}</span>
                              ) : (
                                <PlayerName id={row.id} className="board-player-name">
                                  {row.name}
                                </PlayerName>
                              )}
                              <span className={posClass(row.position) + " board-phone-only"}>
                                {row.position}
                                {row.positionRank ?? "—"}
                              </span>
                              <span className="board-college" style={schoolStyle(row.college)}>
                                {row.college || "—"}
                              </span>
                              {!past && <ReturningTag id={row.id} />}
                              {row.provisional && (
                                <button
                                  type="button"
                                  className="board-provisional"
                                  aria-expanded={openNote === row.key}
                                  title={row.provisional}
                                  onClick={() => setOpenNote(openNote === row.key ? null : row.key)}
                                >
                                  Provisional
                                </button>
                              )}
                              {phoneChips?.(row)}
                            </div>
                            {row.provisional && openNote === row.key && (
                              <small className="board-provisional-note" role="note">
                                {row.provisional}
                              </small>
                            )}
                            {row.detail && <small>{row.detail}</small>}
                            {phoneDetail && <small className="board-phone-only">{phoneDetail(row)}</small>}
                          </div>
                        </div>
                      </td>
                      {columns.map(c => (
                        <td
                          key={c.key}
                          data-label={c.label}
                          className={
                            (c.phone && !c.phone(row) ? "board-desktop-only " : "") +
                            "board-extra " +
                            (c.className?.(row) || "")
                          }
                        >
                          {c.cell(row)}
                        </td>
                      ))}
                      <td className="board-grade-cell">
                        {row.grade == null ? (
                          <span className="board-incomplete">—</span>
                        ) : (
                          <div className={"board-grade " + gradeTone(row.grade)}>
                            <strong>{grade2(row.grade)}</strong>
                            <input
                              className="qb-grade-slider heat board-grade-slider"
                              style={{ "--heat": heatColor(row.grade / 100) } as CSSProperties}
                              type="range"
                              min="0"
                              max="100"
                              step=".25"
                              value={Math.max(0, Math.min(100, row.grade))}
                              readOnly
                              tabIndex={-1}
                              aria-label={row.name + " grade " + grade2(row.grade)}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {!rows.length && <div className="board-empty">{empty}</div>}
        </div>
      )}
    </section>
  );
}

/** Page-level styles (toolbar + table) shared by both boards. */
export function BoardStyles() {
  return (
    <style jsx global>{`
  .board-page{max-width:1560px;margin:0 auto}
  .board-head{align-items:center;margin-bottom:12px}
  .board-head p{max-width:900px;margin:5px 0 0;line-height:1.5}
  .board-rule-strip{display:flex;justify-content:space-between;gap:18px;flex-wrap:wrap;margin-bottom:13px;padding:10px 13px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--sidebar);color:var(--muted);font-size:11px}
  .board-rule-strip b{color:var(--text)}
  .board-view-tabs{display:flex;gap:7px;overflow-x:auto;padding:2px 0 11px}
  .board-view-tabs button{flex:0 0 auto;background:var(--panel);border:1px solid var(--line-strong);color:#9eb2ce;border-radius:var(--radius-sm);padding:9px 13px;font-size:12px;font-weight:900}
  .board-view-tabs button:hover{background:var(--surface-hover);color:#fff}
  .board-view-tabs button.active{background:var(--surface-hover);border:1px solid var(--cyan);color:var(--text);box-shadow:none}
  .board-toolbar{display:grid;grid-template-columns:minmax(260px,1fr) auto auto auto;gap:10px;align-items:center;margin-bottom:12px}
  .board-search-wrap{position:relative}
  .board-search-wrap>span{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:18px;pointer-events:none}
  .board-search-wrap input{height:40px;padding-left:36px;background:var(--sidebar)}
  .board-position-filter{display:flex;gap:5px}
  .board-position-filter button{min-width:43px;height:38px;padding:0 10px;background:var(--panel2);border:1px solid var(--line-strong);color:#9eb2ce}
  .board-position-filter button.active{background:var(--surface-hover);border:1px solid var(--cyan);color:var(--text);box-shadow:none;outline:0}
  .board-position-filter .board-pos{min-width:43px;border-radius:var(--radius-sm)}
  .board-toolbar-options{display:flex;gap:6px;align-items:center}
  .board-detail-toggle{display:flex;align-items:center;gap:7px;height:40px;padding:0 11px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--panel);color:#a8bad2;font-size:10px;font-weight:900;white-space:nowrap;cursor:pointer}
  .board-detail-toggle input{width:14px;height:14px;margin:0;padding:0;accent-color:var(--cyan)}
  .board-detail-toggle:hover,.board-detail-toggle.active{background:var(--surface-hover);color:#fff;border-color:#3f668f}
  .board-export{height:40px;white-space:nowrap}
  .board-card{overflow:hidden;border:1px solid var(--line);border-radius:var(--radius-lg);background:var(--sidebar);box-shadow:0 16px 40px rgba(0,0,0,.16)}
  .board-card-head{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 17px;background:linear-gradient(180deg,var(--panel2),var(--panel));border-bottom:1px solid var(--line)}
  .board-card-head h2{margin:2px 0 0;font-size:20px}
  .board-card-head.has-controls{flex-wrap:wrap}
  .board-controls{flex:1 0 100%;max-width:620px}
  .board-auto-stack{display:grid;justify-items:end;gap:4px}
  .board-auto-note{color:#7f98ba;font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.065em}
  .board-tier-note{color:var(--pos-wr);font-size:10px;font-weight:850}
  .board-table-wrap{overflow:auto;max-height:calc(100vh - 305px)}
  .final-board-table{width:100%;min-width:900px;border-collapse:separate;border-spacing:0;font-variant-numeric:tabular-nums}
  .final-board-table th{position:sticky;top:0;z-index:8;background:var(--panel2);color:var(--muted);padding:10px 12px;border-bottom:1px solid var(--line-strong);text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.075em}
  .final-board-table th.rank-col,.final-board-table td.overall-rank{text-align:center;width:62px}
  .final-board-table th.board-grade-col{min-width:175px}
  .handcuff-bonus{display:inline-flex;align-items:center;gap:6px}
  .handcuff-info{position:relative;display:inline-grid;place-items:center;width:17px;height:17px;padding:0;border-radius:50%;border:1px solid var(--line-strong);background:var(--panel2);color:var(--cyan);font:italic 800 11px/1 Georgia,serif;cursor:help}
  .handcuff-info::after{content:attr(data-tip);position:absolute;right:0;bottom:calc(100% + 6px);z-index:20;width:max-content;max-width:220px;padding:6px 9px;border-radius:var(--radius-sm);border:1px solid var(--line-strong);background:var(--panel);color:var(--text);font:600 12px/1.35 var(--font-body);font-style:normal;white-space:normal;text-align:left;box-shadow:0 8px 20px rgba(0,0,0,.45);opacity:0;pointer-events:none;transform:translateY(3px);transition:opacity .12s,transform .12s}
  .handcuff-info:hover::after,.handcuff-info:focus::after,.handcuff-info:focus-visible::after{opacity:1;transform:none}
  .final-board-table td{padding:10px 12px;border-bottom:1px solid #172d4d;background:var(--sidebar);color:#dce7f6;vertical-align:middle}
  .final-board-table tbody tr:not(.board-tier-row):nth-child(even) td{background:var(--panel)}
  .final-board-table tbody tr:not(.board-tier-row):hover td{background:var(--surface-hover)}
  .final-board-table tbody tr:last-child td{border-bottom:0}
  .board-tier-row td{padding:0!important;border-bottom:1px solid var(--line-strong)!important;background:var(--sidebar)!important}
  .board-tier-break{display:flex;align-items:center;gap:10px;padding:8px 12px;background:linear-gradient(90deg,rgba(88,167,255,.16),rgba(32,226,221,.04) 45%,transparent);border-left:3px solid var(--pos-wr)}
  .board-tier-break strong{color:var(--text);font-size:10px;font-weight:950;letter-spacing:.09em;text-transform:uppercase}
  .board-tier-break span{color:#7794ba;font-size:10px;font-weight:800}
  .board-tier-row.compact td{border-bottom:0!important;background:var(--sidebar)!important}
  .board-tier-break.compact{gap:7px;min-height:12px;padding:2px 11px;background:transparent;border-left:0}
  .board-tier-break.compact strong{display:inline-grid;place-items:center;min-width:24px;height:14px;padding:0 4px;border:1px solid #416b98;border-radius:999px;background:var(--surface-hover);color:#9ccaff;font-size:9px;letter-spacing:.04em}
  .board-tier-break.compact i{display:block;flex:1;height:1px;background:linear-gradient(90deg,#4d82b9,rgba(32,226,221,.32),rgba(49,82,127,.2));border-radius:999px}
  .overall-rank{font-size:20px;font-weight:950;color:var(--text)!important;white-space:nowrap}
  .board-photo[data-school-logo]{object-fit:contain;object-position:center;padding:5px}
  .board-pos{display:inline-flex;align-items:center;justify-content:center;min-width:52px;padding:5px 8px;border-radius:6px;color:var(--bg);font-size:11px;font-weight:950}
  .board-pos-qb{background:var(--pos-qb);color:#fff!important}
  .board-pos-rb{background:var(--pos-rb)}
  .board-pos-wr{background:var(--pos-wr)}
  .board-pos-te{background:var(--pos-te)}
  .board-player{display:grid;grid-template-columns:44px minmax(0,1fr);align-items:center;gap:11px;min-width:270px}
  .board-photo{display:grid;place-items:center;width:44px;height:44px;border-radius:var(--radius-sm);object-fit:cover;object-position:center top;background:var(--panel2);color:var(--muted);font-size:13px;font-weight:900}
  .board-player-copy{display:grid;gap:4px;min-width:0}
  .board-phone-only{display:none!important}
  .board-player-main{display:flex;align-items:center;gap:9px;min-width:0}
  .board-player-name{font-size:14px!important;font-weight:950!important;color:var(--text)!important;white-space:nowrap}
  .board-college{display:inline-flex;align-items:center;min-height:23px;padding:3px 7px;border-radius:6px;font-size:10px;font-weight:900;white-space:nowrap}
  .board-provisional{min-height:23px;padding:3px 7px;border:1px dashed var(--yellow);border-radius:6px;background:transparent;color:var(--yellow);font-size:10px;font-weight:900;line-height:1;white-space:nowrap;cursor:pointer}
  .board-provisional:hover,.board-provisional[aria-expanded=true]{background:color-mix(in srgb,var(--yellow) 14%,transparent)}
  .board-player small.board-provisional-note{max-width:420px;color:var(--text);font-size:12px;line-height:1.4;white-space:normal}
  .board-player small{color:#738dac;font-size:10px}
  .grade-used{display:flex;align-items:center;gap:8px}
  .grade-used strong{font-size:14px}
  .grade-source{display:inline-flex;align-items:center;border-radius:999px;padding:4px 7px;font-size:10px;font-weight:950;text-transform:uppercase;letter-spacing:.04em;border:1px solid}
  .grade-source.pre{color:#8ff0e9;border-color:#1e817d;background:rgba(32,226,221,.08)}
  .grade-source.final{color:#ffe39a;border-color:#876923;background:rgba(255,209,102,.09)}
  .formula-cell{color:#a8bad2;font-weight:900;white-space:nowrap}
  .formula-cell.boost{color:var(--green)}
  .board-grade{display:grid;grid-template-columns:62px minmax(110px,1fr);gap:11px;align-items:center;min-width:185px}
  .board-grade strong{font-size:16px;text-align:right;white-space:nowrap}
  .board-grade-slider{width:100%!important;margin:0!important;pointer-events:none}
  .board-grade.elite strong{color:var(--green)}
  .board-grade.plus strong{color:#8ee8b1}
  .board-grade.solid strong{color:var(--text)}
  .board-grade.fringe strong{color:var(--yellow)}
  .board-grade.concern strong{color:#ff8e9d}
  .board-incomplete{color:#667f9f;font-size:11px;font-weight:800}
  .board-loading,.board-empty{padding:34px;text-align:center;color:var(--muted)}
  .board-error{margin:0 0 12px;padding:10px 12px;border:1px solid #7a3341;border-radius:var(--radius-sm);background:#351a23;color:#ffc0c8;font-weight:800}
  @media(max-width:980px){
    .board-toolbar{grid-template-columns:1fr auto auto}
    .board-position-filter{grid-column:1/-1;overflow:auto}
    .board-table-wrap{max-height:none}
  }
  @media(max-width:650px){
    .board-head{display:block}
    .board-head .status{margin-top:10px}
    .board-toolbar{grid-template-columns:1fr}
    .board-position-filter{grid-column:auto}
    .board-toolbar-options{display:grid;width:100%}
    .board-detail-toggle,.board-export{width:100%}
    .board-detail-toggle{justify-content:center}
    .board-card-head{display:block}
    .board-auto-stack{justify-items:start;margin-top:8px}
    .board-auto-note{display:block}
  }
  .board-year{display:inline-flex;align-items:center;justify-content:center;min-height:23px;padding:3px 8px;border:1px solid var(--line-strong);border-radius:999px;background:var(--panel2);color:#c9d9ed;font-size:10px;font-weight:950}
  .board-year{border-color:color-mix(in srgb,var(--row-accent,var(--line-strong)) 75%,transparent);background:color-mix(in srgb,var(--row-accent,var(--panel2)) 20%,var(--panel2));color:var(--row-accent,#c9d9ed)}
  .board-accent-row td.overall-rank{box-shadow:inset 5px 0 0 var(--row-accent)}
  .board-class-rank{color:#a8bad2;font-weight:900;white-space:nowrap}
  /* Phones: one card-like row per player, everything on screen, nothing to scroll sideways. */
  @media(max-width:700px){
    .final-board-table,.final-board-table tbody{display:block;min-width:0}
    .final-board-table thead{display:none}
    .final-board-table tr{display:grid;grid-template-columns:38px minmax(0,1fr) auto;align-items:center;column-gap:7px;padding:10px 11px 10px 6px;border-bottom:1px solid #172d4d}
    .final-board-table tbody tr:not(.board-tier-row):nth-child(even){background:var(--panel)}
    .final-board-table td,.final-board-table tbody tr:not(.board-tier-row):nth-child(even) td,.final-board-table tbody tr:not(.board-tier-row):hover td{display:block;padding:0;border:0;background:none}
    .final-board-table td.overall-rank{width:auto;font-size:15px;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
    .final-board-table tr.board-accent-row{box-shadow:inset 5px 0 0 var(--row-accent)}
    .board-accent-row td.overall-rank{box-shadow:none}
    .final-board-table tr.board-tier-row{display:block;padding:0;border-bottom:1px solid var(--line-strong)}
    .final-board-table .board-desktop-only{display:none!important}
    .board-phone-only{display:inline-flex!important}
    .board-player{min-width:0;gap:9px}
    .board-player-main{flex-wrap:wrap;gap:5px}
    .board-college{padding:3px 6px}
    .board-player-name{flex:1 0 100%;white-space:normal!important;justify-content:flex-start!important;text-align:left!important;line-height:1.2}
    .board-player .board-pos{min-width:0;min-height:23px;padding:3px 7px;font-size:10px}
    .final-board-table td.board-grade-cell{grid-column:3;grid-row:1}
    .board-grade{grid-template-columns:1fr;gap:6px;min-width:62px;width:66px}
    .board-grade strong{font-size:17px}
    .board-grade-slider{min-width:0}
    .final-board-table td.board-extra{grid-column:2/-1;margin-top:7px;padding-left:53px}
    .final-board-table td.board-extra::before{content:attr(data-label) " ";color:var(--muted);font-size:11px;font-weight:800}
    .final-board-table td.board-extra>div{display:inline-flex}
    .handcuff-info::after{left:0;right:auto}
  }
`}</style>
  );
}
