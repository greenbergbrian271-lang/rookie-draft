"use client";
import { useState } from "react";
import NflPlayerName from "@/components/NflPlayerName";
import { LOCAL_LOGOS, TEAM_ABBR, TEAM_LOGO_SLUG, TEAM_META } from "@/lib/war-room/data";
import { POSITIONS, type Pos } from "@/lib/war-room/model";
import styles from "./war-room.module.css";

export const fmt = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(Number(v)) ? "—" : Number(v).toFixed(digits);

/** Team logo with two sources, then the abbreviation if neither loads. */
export function TeamLogo({ team, size = 28, onColor = false }: { team: string; size?: number; onColor?: boolean }) {
  const sources = [
    onColor && team === "Jets"
      ? "/nfl-logos/jets-green-bg.webp"
      : LOCAL_LOGOS[team] ||
        `https://raw.githubusercontent.com/jimniels/teamcolors/main/public/img/nfl/${TEAM_LOGO_SLUG[team]}.svg`,
    `https://a.espncdn.com/i/teamlogos/nfl/500/${TEAM_META[team]?.code}.png`,
  ];
  const [attempt, setAttempt] = useState(0);
  if (attempt >= sources.length)
    return (
      <span className={styles.logoFallback} style={{ width: size, height: size }}>
        {TEAM_ABBR[team] || "NFL"}
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return (
    <img
      className={styles.logo}
      src={sources[attempt]}
      alt=""
      width={size}
      height={size}
      onError={() => setAttempt(a => a + 1)}
    />
  );
}

export const PosPill = ({ pos }: { pos: Pos }) => (
  <span className={"pos-pill pos-pill-" + pos.toLowerCase()}>{pos}</span>
);

export const PlayerName = ({ name, pos, team }: { name: string; pos?: string; team?: string }) => (
  <NflPlayerName name={name} position={pos} team={team ? TEAM_ABBR[team] : undefined} />
);

/** PFF-style grade: 80+ good, 65+ average, below that poor. The label always shows, so color is never the only signal. */
export function Grade({ value, label }: { value: number | null | undefined; label: string }) {
  const n = value == null ? NaN : Number(value),
    tone = !Number.isFinite(n)
      ? styles.gradeNone
      : n >= 80
        ? styles.gradeGood
        : n >= 65
          ? styles.gradeMid
          : styles.gradeLow;
  return (
    <span className={styles.grade + " " + tone}>
      <small>{label}</small>
      {fmt(value, 2)}
    </span>
  );
}

export function PositionFilter<T extends string>({
  value,
  onChange,
  options,
  label,
  counts,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly T[];
  label: string;
  counts?: Record<string, number>;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          className={value === o ? "active" : ""}
          onClick={() => onChange(o)}
        >
          {o === "ALL" ? "All" : o}
          {counts && <small>{counts[o] ?? 0}</small>}
        </button>
      ))}
    </div>
  );
}
export const ALL_POSITIONS = ["ALL", ...POSITIONS] as const;
