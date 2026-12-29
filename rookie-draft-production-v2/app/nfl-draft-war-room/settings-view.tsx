"use client";
import { useState } from "react";
import { POSITIONS, WEIGHT_FIELDS, type ModelWeights, type WarRoomModel } from "@/lib/war-room/model";
import type { GradeData } from "./types";
import styles from "./war-room.module.css";

const pct = (v: number) => Number((v * 100).toFixed(1));
const day = (v?: string | null) => (v ? new Date(v).toLocaleDateString() : "—");

export function SettingsView({
  model,
  grades,
  weights,
  season,
  importing,
  onSeason,
  onImport,
  onPickFiles,
  onLoadSeason,
  onWeight,
  onResetWeights,
  onResetManual,
}: {
  model: WarRoomModel;
  grades: GradeData;
  weights: ModelWeights;
  season: number;
  importing: boolean;
  onSeason: (n: number) => void;
  onImport: (f: File[]) => void;
  onPickFiles: () => void;
  onLoadSeason: (s?: number) => void;
  onWeight: (pos: keyof ModelWeights, key: string, v: number) => void;
  onResetWeights: () => void;
  onResetManual: () => void;
}) {
  const [over, setOver] = useState(false),
    d = grades.dataset,
    seasons = [...new Set(grades.history.map(h => Number(h.season)).filter(Number.isFinite))];
  return (
    <div className={styles.settings}>
      <section className="card">
        <h2>Veteran grades</h2>
        <p className="muted">
          {grades.state === "loading"
            ? "Loading saved grades…"
            : grades.state === "error"
              ? "Saved grades couldn't be loaded, so the built-in grades are showing."
              : d
                ? `Using ${d.season} PFF grades (${d.rowCount} players, imported ${day(d.importedAt)}). ${model.matched} of ${model.total} depth chart spots matched.`
                : "Using the built-in grades. Import a finished season's PFF files to replace them; older seasons stay available."}
        </p>
        <div className={styles.importRow}>
          <label>
            Season
            <input
              type="number"
              min="2000"
              max="2100"
              value={season || ""}
              onChange={e => onSeason(Number(e.target.value))}
            />
          </label>
          {seasons.length > 0 && (
            <label>
              Show
              <select value={d?.season || ""} onChange={e => onLoadSeason(Number(e.target.value) || undefined)}>
                {seasons.map((s, i) => (
                  <option key={s} value={s}>
                    {s} season{i ? "" : " (newest)"}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <button
          type="button"
          className={styles.drop + (over ? " " + styles.dropOver : "")}
          disabled={importing}
          onClick={onPickFiles}
          onDragOver={e => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={e => {
            e.preventDefault();
            setOver(false);
            onImport(Array.from(e.dataTransfer.files));
          }}
        >
          <strong>{importing ? "Importing…" : "Choose PFF CSV files"}</strong>
          <small>
            or drop them here · needs player, position, team_name, grades_offense, grades_pass_block, grades_run_block
          </small>
        </button>
        {d && model.unmatched.length > 0 && (
          <details>
            <summary>{model.unmatched.length} spots still use built-in grades</summary>
            <p className="muted">{model.unmatched.join(", ")}</p>
          </details>
        )}
        {grades.history.length > 0 && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Season</th>
                <th className="num">Players</th>
                <th>Files</th>
                <th>Imported</th>
              </tr>
            </thead>
            <tbody>
              {grades.history.slice(0, 8).map((h, i) => (
                <tr key={h.id ?? i}>
                  <td>{h.season}</td>
                  <td className="num">{h.rowCount}</td>
                  <td>{(h.sourceFiles || []).join(", ") || "CSV import"}</td>
                  <td>{day(h.importedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        <div className={styles.settingsHead}>
          <h2>Landing spot model</h2>
          <button type="button" className="ghost" onClick={onResetWeights}>
            Reset weights
          </button>
        </div>
        <p className="muted">Each score is the weighted total, capped at 10. Changes are saved in this browser.</p>
        <div className={styles.weights}>
          {POSITIONS.map(pos => {
            const total = pct(
              WEIGHT_FIELDS[pos].filter(f => f[2] === "pct").reduce((s, f) => s + (Number(weights[pos][f[0]]) || 0), 0),
            );
            return (
              <fieldset key={pos}>
                <legend>
                  {pos}
                  <span className={Math.abs(total - 100) > 0.05 ? styles.bad : "muted"}>
                    {total}%{Math.abs(total - 100) > 0.05 ? " (should be 100)" : ""}
                  </span>
                </legend>
                {WEIGHT_FIELDS[pos].map(([key, label, type]) => {
                  const shown = type === "pct" ? pct(weights[pos][key]) : weights[pos][key];
                  return (
                    <label key={key}>
                      {label}
                      <span>
                        <input
                          key={shown}
                          type="number"
                          min="0"
                          step={type === "pct" ? "0.5" : "0.25"}
                          inputMode="decimal"
                          defaultValue={shown}
                          onKeyDown={e => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          onBlur={e => {
                            const n = Number(e.target.value),
                              next = e.target.value.trim() === "" || !Number.isFinite(n) ? shown : Math.max(0, n);
                            e.target.value = String(next);
                            if (next !== shown) onWeight(pos, key, type === "pct" ? next / 100 : next);
                          }}
                        />
                        {type === "pct" ? "%" : "pts"}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            );
          })}
        </div>
        <div className={styles.settingsHead}>
          <p className="muted">Your HC/OC quality, security and rookie playtime inputs are on Team Environments.</p>
          <button type="button" className="ghost" onClick={onResetManual}>
            Reset QB inputs
          </button>
        </div>
      </section>
    </div>
  );
}
