"use client";
// Board history on the Final Draft Board: the arrows, the "What changed" list and the date picker.
import { useEffect, useRef } from "react";
import PlayerName from "@/components/PlayerName";
import { posClass } from "@/components/RankingBoard";
import { arrowCount, dayText, type ChangeItem, type Changes, type Move, type Since } from "@/lib/board-moves";
import { grade2 } from "@/lib/format-number";
import { useScrollLock } from "@/lib/use-scroll-lock";
import styles from "./BoardHistory.module.css";

export type Moves = {
  view: string;
  since: Since;
  from: string | null;
  message: string | null;
  moves: Record<string, Move>;
  changes: Changes | null;
};

/** Arrows under a player's rank: green up, red down, more of them for a bigger move. */
export function MoveArrows({ move }: { move?: Move }) {
  if (!move) return null;
  if (move.tag) return <span className={styles.move + " " + styles.new}>{move.tag}</span>;
  const up = move.spots > 0,
    spots = Math.abs(move.spots);
  return (
    <span
      className={styles.move + " " + (up ? styles.up : styles.down)}
      role="img"
      aria-label={`${up ? "Up" : "Down"} ${spots} ${spots === 1 ? "spot" : "spots"}`}
    >
      {Array.from({ length: arrowCount(spots) }, (_, i) => (
        <svg key={i} viewBox="0 0 8 8" aria-hidden="true">
          <path d={up ? "M4 1 8 7H0Z" : "M4 7 0 1h8Z"} fill="currentColor" />
        </svg>
      ))}
      <b>{spots}</b>
    </span>
  );
}

const changeCount = (c: Changes | null) =>
  c ? c.risers.length + c.fallers.length + c.added.length + c.left.length : 0;

export function HistoryControls({
  since,
  onSince,
  moves,
  failed,
  onOpen,
  days,
  asOf,
  onDate,
  live,
}: {
  since: Since;
  onSince: (s: Since) => void;
  moves: Moves | null;
  failed: boolean;
  onOpen: () => void;
  days: string[];
  asOf: string | null;
  onDate: (day: string | null) => void;
  /** False for a class that isn't active: there is no "now" to compare, only saved dates. */
  live: boolean;
}) {
  const count = changeCount(moves?.changes ?? null),
    showMoves = live && !asOf;
  return (
    <>
      <div className={styles.controls}>
        {showMoves && (
          <>
            <select aria-label="Show moves since" value={since} onChange={e => onSince(e.target.value as Since)}>
              <option value="week">Past week</option>
              <option value="month">Past month</option>
              <option value="visit">Last visit</option>
            </select>
            <button type="button" className="ghost" disabled={!moves?.changes} onClick={onOpen}>
              What changed {moves?.changes && <span className={styles.count}>{count}</span>}
            </button>
          </>
        )}
        {days.length > 0 && (
          <select
            className={styles.date}
            aria-label="View the board as of"
            value={asOf || ""}
            onChange={e => onDate(e.target.value || null)}
          >
            <option value="">{live ? "Today" : "Final"}</option>
            {days.map(d => (
              <option key={d} value={d}>
                {dayText(d)}
              </option>
            ))}
          </select>
        )}
      </div>
      {showMoves &&
        (failed ? (
          <p className={styles.note + " " + styles.wait}>Couldn&apos;t load what moved. The board itself is fine.</p>
        ) : moves?.message ? (
          <p className={styles.note + " " + styles.wait}>{moves.message}</p>
        ) : moves?.from ? (
          <p className={styles.note}>
            Moves since the {dayText(moves.from)} save.{count ? "" : " Nobody has moved on his own grade."}
          </p>
        ) : null)}
    </>
  );
}

export function PastBanner({ day, onBack }: { day: string; onBack: () => void }) {
  return (
    <div className={styles.past} role="status">
      <div>
        <strong>
          Board as of {dayText(day)}, {day.slice(0, 4)}
        </strong>
        <span>View only</span>
      </div>
      <button type="button" onClick={onBack}>
        Back to today
      </button>
    </div>
  );
}

function Item({ item, tone }: { item: ChangeItem; tone?: string }) {
  const grade =
    item.gradeFrom != null && item.gradeTo != null
      ? grade2(item.gradeFrom) === grade2(item.gradeTo)
        ? `Grade ${grade2(item.gradeTo)}`
        : `Grade ${grade2(item.gradeFrom)} → ${grade2(item.gradeTo)}`
      : item.gradeTo != null
        ? `Grade ${grade2(item.gradeTo)}`
        : item.gradeFrom != null
          ? `Last grade ${grade2(item.gradeFrom)}`
          : null;
  const ranks =
    item.from != null && item.to != null
      ? `${item.from} → ${item.to}`
      : item.to != null
        ? `In at ${item.to}`
        : item.from != null
          ? `Was ${item.from}`
          : "";
  return (
    <li className={styles.item}>
      <div className={styles.who}>
        {item.hasCard ? <PlayerName id={item.id}>{item.name}</PlayerName> : item.name}
        <span className={posClass(item.position as any)}>
          {item.position}
          {item.to != null ? item.positionRank : ""}
        </span>
      </div>
      <strong className={styles.ranks + " " + (tone || "")}>{ranks}</strong>
      {grade && <p>{grade}</p>}
      {item.why.length > 0 && <p>{item.why.join(" ")}</p>}
    </li>
  );
}

export function WhatChanged({ label, moves, onClose }: { label: string; moves: Moves; onClose: () => void }) {
  useScrollLock(true);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const key = (e: KeyboardEvent) =>
      e.key === "Escape" && !document.querySelector(".player-profile-modal") && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const c = moves.changes!,
    groups: [string, ChangeItem[], string?][] = [
      ["Risers", c.risers, styles.up],
      ["Fallers", c.fallers, styles.down],
      ["New", c.added, styles.new],
      ["Left the board", c.left],
    ];
  return (
    <div className={styles.backdrop} onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="what-changed-title">
        <div className={styles.sheetHead}>
          <div>
            <h2 id="what-changed-title">What changed</h2>
            <p>
              {label} board, {dayText(moves.from!)} to now
            </p>
          </div>
          <button type="button" ref={close} className={styles.close} aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className={styles.body}>
          {groups
            .filter(([, list]) => list.length)
            .map(([title, list, tone]) => (
              <section key={title}>
                <h3>{title}</h3>
                <ul>
                  {list.map(x => (
                    <Item key={x.id} item={x} tone={tone} />
                  ))}
                </ul>
              </section>
            ))}
          {!changeCount(c) && <p className={styles.note}>Nobody has moved on his own grade, joined or left.</p>}
          {c.pushed.length > 0 && (
            <details className={styles.pushed}>
              <summary>
                {c.pushed.length === 1 ? "1 player" : `${c.pushed.length} players`} moved only because of the players
                around
                {c.pushed.length === 1 ? " him" : " them"}
              </summary>
              <ul>
                {c.pushed.map(x => (
                  <Item key={x.id} item={x} />
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
