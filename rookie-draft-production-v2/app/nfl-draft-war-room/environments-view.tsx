"use client";
import { useMemo, useState } from "react";
import { TEAMS, TEAM_META } from "@/lib/war-room/data";
import { COMPONENTS, POSITIONS, norm, type ManualInput, type Pos, type WarRoomModel } from "@/lib/war-room/model";
import { PositionFilter, TeamLogo, fmt } from "./parts";
import styles from "./war-room.module.css";

/** Commits on blur or Enter, so a half-typed number never re-sorts the grid under you. */
function NumberInput({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  return (
    <label>
      {label}
      <input
        key={value}
        type="number"
        min="0"
        max="10"
        step="0.25"
        inputMode="decimal"
        defaultValue={value}
        onKeyDown={e => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={e => {
          const n = Number(e.target.value),
            next = e.target.value.trim() === "" || !Number.isFinite(n) ? value : Math.max(0, Math.min(10, n));
          e.target.value = String(next);
          if (next !== value) onCommit(next);
        }}
      />
    </label>
  );
}

export function EnvironmentsView({
  model,
  onManual,
}: {
  model: WarRoomModel;
  onManual: (team: string, change: ManualInput) => void;
}) {
  const [pos, setPos] = useState<Pos>("QB"),
    [query, setQuery] = useState(""),
    [rookieOnly, setRookieOnly] = useState(false);
  const ranked = useMemo(
    () =>
      [...TEAMS]
        .sort((a, b) => model.env[b][pos].score - model.env[a][pos].score)
        .map((team, i) => ({ team, rank: i + 1 })),
    [model, pos],
  );
  const shown = ranked.filter(
    ({ team }) =>
      (!query || norm(team).includes(norm(query))) &&
      (pos !== "QB" || !rookieOnly || model.env[team].QB.rookiePlaytime),
  );
  return (
    <>
      <div className={styles.filters}>
        <PositionFilter label="Position" value={pos} onChange={setPos} options={POSITIONS} />
        {pos === "QB" && (
          <div className="chips">
            <button
              type="button"
              aria-pressed={rookieOnly}
              className={rookieOnly ? "active" : ""}
              onClick={() => setRookieOnly(v => !v)}
            >
              Rookie playtime only
            </button>
          </div>
        )}
        <input
          type="search"
          aria-label="Search teams"
          placeholder="Search teams"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      <div className={styles.envGrid}>
        {shown.map(({ team, rank }) => {
          const d = model.env[team][pos] as unknown as Record<string, number>,
            m = TEAM_META[team],
            qb = model.env[team].QB;
          return (
            <article
              key={team}
              className={styles.envCard}
              style={{ "--team": m.primary, "--team2": m.secondary } as React.CSSProperties}
            >
              <header>
                <TeamLogo team={team} size={36} onColor />
                <div>
                  <h3>{team}</h3>
                  <small>
                    {pos} landing spot · #{rank}
                  </small>
                </div>
                <strong>{fmt(d.score)}</strong>
              </header>
              <dl>
                {COMPONENTS[pos].map(([key, label]) => {
                  const raw = Number(d[key]) || 0;
                  return (
                    <div key={key}>
                      <dt>{label}</dt>
                      <dd>
                        <i>
                          <b style={{ width: Math.min(100, Math.max(0, raw * 10)) + "%" }} />
                        </i>
                        {key === "wins" ? raw : fmt(raw)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              {pos === "QB" && (
                <div className={styles.manual}>
                  <NumberInput
                    label="HC/OC quality"
                    value={qb.quality}
                    onCommit={v => onManual(team, { quality: v })}
                  />
                  <NumberInput
                    label="HC/OC security"
                    value={qb.security}
                    onCommit={v => onManual(team, { security: v })}
                  />
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={qb.rookiePlaytime}
                      onChange={e => onManual(team, { rookiePlaytime: e.target.checked })}
                    />
                    Rookie starts over 50%
                  </label>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {!shown.length && <div className="empty">No teams match.</div>}
    </>
  );
}
