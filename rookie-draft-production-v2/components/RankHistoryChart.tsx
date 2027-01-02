"use client";
// Player card: his rank on a board over time, one point per nightly save.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { addDays, dayText } from "@/lib/board-moves";
import { grade2 } from "@/lib/format-number";
import styles from "./BoardHistory.module.css";

type Point = {
  day: string;
  rank: number | null;
  positionRank: number | null;
  tier: number | null;
  grade: number | null;
};
const H = 210,
  TOP = 24,
  BOTTOM = 176,
  LEFT = 30,
  RIGHT = 14;
const time = (day: string) => Date.parse(day + "T12:00:00Z");

export default function RankHistoryChart({ playerId, position }: { playerId: string | number; position: string }) {
  const [view, setView] = useState("base"),
    [views, setViews] = useState<{ key: string; label: string }[]>([]),
    [points, setPoints] = useState<Point[] | null>(null),
    [error, setError] = useState(""),
    [picked, setPicked] = useState<number | null>(null),
    [width, setWidth] = useState(360);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    let live = true;
    setError("");
    setPicked(null);
    fetch(`/api/board-history/player?id=${playerId}&view=${encodeURIComponent(view)}`, { cache: "no-store" })
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error);
        if (!live) return;
        setPoints(Array.isArray(j.points) ? j.points : []);
        setViews(j.views || []);
      })
      .catch(e => live && setError(e?.message || "Could not load his rank history"));
    return () => {
      live = false;
    };
  }, [playerId, view]);
  const ranked = (points || []).filter(p => p.rank != null);
  useEffect(() => {
    if (!svg.current) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)));
    o.observe(svg.current);
    return () => o.disconnect();
  }, [ranked.length > 0]);

  const body = () => {
    if (error) return <p className={styles.note + " " + styles.wait}>{error}</p>;
    if (!points) return <p className={styles.note}>Loading…</p>;
    if (!points.length)
      return <p className={styles.note}>Nothing saved yet. His line starts with the first nightly save.</p>;
    if (!ranked.length) return <p className={styles.note}>He hasn&apos;t been ranked on this board in any save yet.</p>;
    const ranks = ranked.map(p => p.rank!),
      best = Math.min(...ranks),
      worst = Math.max(...ranks),
      pad = Math.max(1, Math.ceil((worst - best) * 0.15)),
      lo = Math.max(1, best - pad),
      hi = Math.max(lo + 4, worst + pad),
      start = time(ranked[0].day),
      end = time(ranked.at(-1)!.day),
      x = (d: string) =>
        end === start ? width / 2 : LEFT + ((time(d) - start) / (end - start)) * (width - LEFT - RIGHT),
      y = (r: number) => TOP + ((r - lo) / (hi - lo)) * (BOTTOM - TOP),
      ticks = [...new Set([0, 1 / 3, 2 / 3, 1].map(f => Math.round(lo + (hi - lo) * f)))];
    // A missed night (or a night he wasn't ranked) is a dashed gap, never a made-up point.
    let line = "",
      gaps = "";
    ranked.forEach((p, i) => {
      const prev = ranked[i - 1],
        at = `${x(p.day).toFixed(1)} ${y(p.rank!).toFixed(1)}`;
      if (prev && addDays(prev.day, 1) !== p.day) {
        gaps += `M${x(prev.day).toFixed(1)} ${y(prev.rank!).toFixed(1)}L${at}`;
        line += "M" + at;
      } else line += (i ? "L" : "M") + at;
    });
    const index = Math.min(picked ?? ranked.length - 1, ranked.length - 1),
      p = ranked[index];
    const pick = (e: PointerEvent<SVGSVGElement>) => {
      const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
      setPicked(ranked.reduce((b, q, i) => (Math.abs(x(q.day) - px) < Math.abs(x(ranked[b].day) - px) ? i : b), 0));
    };
    return (
      <>
        <svg
          ref={svg}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-label={`Overall rank from ${dayText(ranked[0].day)} to ${dayText(ranked.at(-1)!.day)}: ${ranks[0]} to ${ranks.at(-1)}, best ${best}, worst ${worst}`}
          onPointerDown={pick}
          onPointerMove={e => (e.buttons || e.pointerType === "mouse") && pick(e)}
        >
          {ticks.map(t => (
            <g key={t}>
              <path d={`M${LEFT} ${y(t)}H${width - RIGHT}`} stroke="var(--line)" />
              <text x={LEFT - 8} y={y(t) + 4} textAnchor="end">
                {t}
              </text>
            </g>
          ))}
          <text x={LEFT} y={H - 8}>
            {dayText(ranked[0].day)}
          </text>
          {end !== start && (
            <text x={width - RIGHT} y={H - 8} textAnchor="end">
              {dayText(ranked.at(-1)!.day)}
            </text>
          )}
          <path d={gaps} fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="3 5" />
          <path
            d={line}
            fill="none"
            stroke="var(--cyan)"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path d={`M${x(p.day)} ${TOP - 8}V${BOTTOM}`} stroke="var(--line-strong)" />
          <circle cx={x(p.day)} cy={y(p.rank!)} r="6" fill="var(--cyan)" stroke="var(--sidebar)" strokeWidth="2" />
        </svg>
        <div className={styles.readout} aria-live="polite">
          <div>
            <span>{dayText(p.day)}</span>
            <strong>
              #{p.rank} · {position}
              {p.positionRank ?? "—"} · Tier {p.tier ?? "—"}
            </strong>
          </div>
          <div>
            <span>Board grade</span>
            <strong>{p.grade == null ? "—" : grade2(p.grade)}</strong>
          </div>
        </div>
        <p className={styles.note}>
          {ranked.length === 1
            ? "One save so far. The line grows by a point each night."
            : `Tap or drag for any day.${gaps ? " Dashed means no save, or no rank that night." : ""}`}
        </p>
      </>
    );
  };
  return (
    <section className={styles.chart}>
      <div className={styles.chartHead}>
        <h2>Rank over time</h2>
        {views.length > 0 && (
          <select aria-label="Board" value={view} onChange={e => setView(e.target.value)}>
            {views.map(v => (
              <option key={v.key} value={v.key}>
                {v.label}
              </option>
            ))}
          </select>
        )}
      </div>
      {body()}
    </section>
  );
}
