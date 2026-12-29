"use client";
import { useEffect, useMemo, useState } from "react";
import { TEAMS, TEAM_ABBR, TEAM_META } from "@/lib/war-room/data";
import { capitalAt, norm } from "@/lib/war-room/model";
import { ALL_POSITIONS, PlayerName, PosPill, PositionFilter, TeamLogo, fmt } from "./parts";
import type { Feed, Pick, Prospect } from "./types";
import styles from "./war-room.module.css";

type Filter = (typeof ALL_POSITIONS)[number];
const SHOWN = 12;

export function DraftView({
  draftClass,
  prospects,
  boardError,
  picks,
  drafted,
  feed,
}: {
  draftClass: number;
  prospects: Prospect[];
  boardError: string;
  picks: Pick[];
  drafted: Set<string>;
  feed: Feed;
}) {
  const [pickPos, setPickPos] = useState<Filter>("ALL"),
    [bestPos, setBestPos] = useState<Filter>("ALL"),
    [showAll, setShowAll] = useState(false);
  const byName = useMemo(() => new Map(prospects.map(p => [norm(p.name), p])), [prospects]);
  const remaining = useMemo(() => prospects.filter(p => !drafted.has(norm(p.name))), [prospects, drafted]);
  const complete = draftClass < 2027 && picks.length > 0;
  const counts = useMemo(
    () =>
      Object.fromEntries(
        ALL_POSITIONS.map(pos => [pos, pos === "ALL" ? remaining.length : remaining.filter(p => p.pos === pos).length]),
      ),
    [remaining],
  );
  const rows = picks.filter(p => pickPos === "ALL" || p.pos === pickPos),
    best = remaining.filter(p => bestPos === "ALL" || p.pos === bestPos);

  // UDFA landing spots are kept in this browser, per draft class.
  const udfaKey = "nflDraftUdfa." + draftClass,
    [udfa, setUdfa] = useState<Record<string, string>>({});
  useEffect(() => {
    try {
      setUdfa(JSON.parse(localStorage.getItem(udfaKey) || "{}"));
    } catch {
      setUdfa({});
    }
  }, [udfaKey]);
  const assign = (name: string, team: string) =>
    setUdfa(u => {
      const next = { ...u, [norm(name)]: team };
      try {
        localStorage.setItem(udfaKey, JSON.stringify(next));
      } catch {}
      return next;
    });

  const status =
    feed.state === "error"
      ? "Unavailable"
      : complete
        ? "Complete"
        : picks.length
          ? "Live"
          : feed.state === "loading"
            ? "Checking"
            : "Waiting";
  return (
    <>
      {boardError && (
        <div className="notice" role="alert">
          {boardError}
        </div>
      )}
      <div className={styles.stats}>
        <div className="card">
          <span>Draft status</span>
          <strong className={picks.length ? styles.good : feed.state === "error" ? styles.bad : styles.wait}>
            {status}
          </strong>
          <small>
            {feed.checkedAt
              ? "Checked " + feed.checkedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
              : "Not checked yet"}
          </small>
        </div>
        <div className="card">
          <span>Fantasy players drafted</span>
          <strong>{picks.length}</strong>
          <small>QB, RB, WR and TE only</small>
        </div>
        <div className="card">
          <span>Your prospects left</span>
          <strong>{remaining.length}</strong>
          <small>From your Final Draft Board</small>
        </div>
      </div>
      <div className={styles.split}>
        <section className={"card " + styles.flush}>
          <header className={styles.cardHead}>
            <h2>Draft results</h2>
            <PositionFilter
              label="Filter draft results"
              value={pickPos}
              onChange={setPickPos}
              options={ALL_POSITIONS}
            />
          </header>
          {rows.length ? (
            <div className={styles.scroll}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="num">Pick</th>
                    <th>Pos</th>
                    <th>Player</th>
                    <th className={styles.wide}>College</th>
                    <th className="num">My grade</th>
                    <th>Team</th>
                    <th className="num">Capital</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(p => {
                    const mine = byName.get(norm(p.name));
                    return (
                      <tr key={p.overall + p.name}>
                        <td className="num">{p.overall}</td>
                        <td>
                          <PosPill pos={p.pos} />
                        </td>
                        <td>
                          <strong>
                            <PlayerName name={p.name} pos={p.pos} />
                          </strong>
                        </td>
                        <td className={styles.wide}>{mine?.college || p.college || ""}</td>
                        <td className="num">{fmt(mine?.grade)}</td>
                        <td>
                          <span className={styles.teamCell}>
                            {TEAM_META[p.team] && <TeamLogo team={p.team} size={20} />}
                            <span className={styles.wide}>{p.team}</span>
                            <span className={styles.narrow}>{TEAM_ABBR[p.team] || p.team}</span>
                          </span>
                        </td>
                        <td className="num">{fmt(capitalAt(p.overall, p.pos))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              {feed.state === "error"
                ? "Draft results are unavailable right now. Try Sync draft results."
                : picks.length
                  ? "No " + pickPos + "s drafted yet."
                  : feed.state === "loading"
                    ? "Checking for picks…"
                    : `No ${draftClass} picks yet. Results appear here on their own once the draft starts.`}
            </div>
          )}
        </section>
        <section className={"card " + styles.flush}>
          <header className={styles.cardHead}>
            <h2>Best available</h2>
            <PositionFilter
              label="Filter best available"
              value={bestPos}
              onChange={p => {
                setBestPos(p);
                setShowAll(false);
              }}
              options={ALL_POSITIONS}
              counts={counts}
            />
          </header>
          <ol className={styles.best}>
            {(showAll ? best : best.slice(0, SHOWN)).map(p => (
              <li key={p.id}>
                <b>{p.rank}</b>
                <PosPill pos={p.pos} />
                <div>
                  <strong>
                    <PlayerName name={p.name} pos={p.pos} />
                  </strong>
                  <small>{p.college}</small>
                </div>
                <span>
                  <small>Grade</small>
                  {fmt(p.grade)}
                </span>
              </li>
            ))}
          </ol>
          {!best.length && (
            <div className="empty">
              {prospects.length
                ? "No " + (bestPos === "ALL" ? "players" : bestPos + "s") + " left."
                : boardError
                  ? ""
                  : "Loading your board…"}
            </div>
          )}
          {best.length > SHOWN && (
            <button type="button" className={"ghost " + styles.more} onClick={() => setShowAll(v => !v)}>
              {showAll ? "Show fewer" : `Show all ${best.length}`}
            </button>
          )}
        </section>
      </div>
      <section className={"card " + styles.flush}>
        <header className={styles.cardHead}>
          <h2>Undrafted free agents</h2>
          {complete && (
            <small className="muted">
              {remaining.filter(p => udfa[norm(p.name)]).length} of {remaining.length} assigned · saved in this browser
            </small>
          )}
        </header>
        {complete ? (
          <div className={styles.udfa}>
            {remaining.map(p => (
              <div key={p.id}>
                <PosPill pos={p.pos} />
                <div>
                  <strong>
                    <PlayerName name={p.name} pos={p.pos} />
                  </strong>
                  <small>
                    {p.college} · Grade {fmt(p.grade)}
                  </small>
                </div>
                <select
                  aria-label={"Team for " + p.name}
                  value={udfa[norm(p.name)] || ""}
                  onChange={e => assign(p.name, e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {TEAMS.map(t => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
            ))}
            {!remaining.length && <div className="empty">Every prospect on your board was drafted.</div>}
          </div>
        ) : (
          <div className="empty">Your undrafted prospects appear here when the draft is over.</div>
        )}
      </section>
    </>
  );
}
