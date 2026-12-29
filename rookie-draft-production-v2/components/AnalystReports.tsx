"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AnalystTake, AnalystTakes, TakeRank } from "@/app/api/analyst-takes/route";
import { useXQuery, xSearchUrl } from "@/components/PlayerXSearch";
import styles from "./AnalystReports.module.css";

const WAITING = "Awaiting upload";
function Rank({
  name,
  ranking,
  position,
  empty = "Not ranked",
  grade,
}: {
  name: string;
  ranking: TakeRank | null;
  position: string;
  empty?: string;
  grade?: string | null;
}) {
  const spot = ranking?.position ? position + ranking.position : "",
    main = ranking?.overall ? "#" + ranking.overall : spot;
  const detail = ranking
    ? [ranking.overall ? spot : "", ranking.fantasy ? `#${ranking.fantasy} among QB, RB, WR, TE` : "", grade || ""]
        .filter(Boolean)
        .join(" · ")
    : empty;
  return (
    <div className={"stat-tile " + styles.rank}>
      <span>{name}</span>
      <strong className={main ? "" : "muted"}>{main || "—"}</strong>
      <small>{detail || empty}</small>
    </div>
  );
}
const emptyFor = (t: AnalystTake) =>
  t.status === "waiting" ? WAITING : t.status === "locked" ? "Sign in to see" : "Not ranked";
function Body({ t, draftClass }: { t: AnalystTake; draftClass: number }) {
  if (t.status === "waiting")
    return (
      <p className="muted">
        <b>{WAITING}.</b> His draft guide, The Beast, usually comes out in late March or early April.{" "}
        <Link href="/data-center#analyst-reports">Upload the {draftClass} guide</Link>
      </p>
    );
  if (t.status === "locked") return <p className="muted">Sign in to read uploaded reports.</p>;
  if (t.report)
    return (
      <>
        {t.report.split("\n\n").map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </>
    );
  return (
    <p className="muted">
      {t.status === "missing" && t.outlet !== "NFLSE"
        ? `${t.name} hasn't ranked him in what's been uploaded for ${draftClass}.`
        : "No written report yet."}
    </p>
  );
}

/** The analyst's X profile, and a search of only his posts for this player (or the search saved in the player's settings). */
function XLinks({ handle, player, custom }: { handle: string; player: string; custom: string }) {
  const name = player.replace(/\s+(jr\.?|sr\.?|ii|iii|iv|v)$/i, "").trim();
  return (
    <span className={styles.x}>
      <a href={"https://x.com/" + handle} target="_blank" rel="noopener noreferrer">
        𝕏 @{handle}
      </a>
      <a
        href={xSearchUrl(name, `from:${handle} ${custom ? `(${custom})` : `"${name}"`}`)}
        target="_blank"
        rel="noopener noreferrer"
      >
        His posts on {name}
      </a>
    </span>
  );
}

/** Outside opinions on a prospect. For reading only; nothing here feeds a grade. */
export default function AnalystReports({ playerId }: { playerId: string | number }) {
  const [data, setData] = useState<AnalystTakes | null>(null),
    [error, setError] = useState(""),
    [custom] = useXQuery(data?.player);
  useEffect(() => {
    let live = true;
    setData(null);
    setError("");
    fetch("/api/analyst-takes?playerId=" + encodeURIComponent(String(playerId)))
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error);
        if (live) setData(j);
      })
      .catch(e => {
        if (live) setError(e?.message || "Analyst reports are unavailable right now.");
      });
    return () => {
      live = false;
    };
  }, [playerId]);
  if (error)
    return (
      <div className="profile-pane">
        <div className="notice" role="alert">
          {error}
        </div>
      </div>
    );
  if (!data)
    return (
      <div className="profile-pane">
        <p className="muted">Loading analyst reports…</p>
      </div>
    );
  // One section per organization, so nobody's work is credited to someone else's.
  const nflse = data.takes.filter(t => t.outlet === "NFLSE"),
    others = new Map<string, AnalystTake[]>();
  for (const t of data.takes)
    if (t.outlet !== "NFLSE") {
      const org = t.outlet || t.name;
      others.set(org, [...(others.get(org) || []), t]);
    }
  const ranks = (list: AnalystTake[]) =>
    list.map(t => (
      <Rank
        key={t.key}
        name={t.name}
        ranking={t.ranking}
        grade={t.grade}
        position={data.position}
        empty={emptyFor(t)}
      />
    ));
  const reports = (list: AnalystTake[]) =>
    list.map(t => (
      <article key={t.key} className={"card " + styles.take}>
        <div className={styles.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {t.outlet === "The Athletic" && (
            <img className={styles.byline} src="/athletic/icon.png" alt="The Athletic" width={24} height={24} />
          )}
          <h4>{t.name}</h4>
          {t.x && <XLinks handle={t.x} player={data.player} custom={custom} />}
        </div>
        <Body t={t} draftClass={data.draftClass} />
        {t.clips.length > 0 && (
          <ul>
            {t.clips.map(c => (
              <li key={c.url}>
                <a href={c.url} target="_blank" rel="noreferrer">
                  ▶ {c.episode} at {c.time}
                </a>{" "}
                <small className="muted">{c.date}</small>
              </li>
            ))}
          </ul>
        )}
        {t.source && (
          <ul>
            <li>
              <a href={t.source.url} target="_blank" rel="noreferrer">
                Read it: {t.source.title}
              </a>
            </li>
          </ul>
        )}
      </article>
    ));
  return (
    <div className={"profile-pane " + styles.pane}>
      <p className={"muted " + styles.lead}>Outside opinions, for reference. None of this is used in your grades.</p>
      {data.hasNflse ? (
        <section className={styles.org} aria-label="NFL Stock Exchange">
          <header className={styles.head}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <a href="https://nflseshow.com/big-board" target="_blank" rel="noreferrer">
              <img src="/nflse/wordmark.svg" alt="NFL Stock Exchange" width={96} height={33} />
            </a>
            {data.boardDate && (
              <small className="muted">
                Rankings as of{" "}
                {new Date(data.boardDate + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </small>
            )}
          </header>
          {data.note && <div className="notice">{data.note}</div>}
          <div className={styles.ranks}>
            <div className={"stat-tile " + styles.rank}>
              <span>NFLSE projection</span>
              <strong className={data.board ? "" : "muted"}>{data.board?.projection || "—"}</strong>
              <small>{data.board ? `#${data.board.rank} on the predictive board` : "Not on the board"}</small>
            </div>
            <Rank name="NFLSE Big Board" ranking={data.bigBoard} position={data.position} />
            {ranks(nflse)}
          </div>
          {data.reportsError && <div className="notice">{data.reportsError}</div>}
          {reports(nflse)}
        </section>
      ) : (
        data.note && <div className="notice">{data.note}</div>
      )}
      {[...others].map(([org, list]) => (
        <section key={org} className={styles.org} aria-label={org}>
          <header className={styles.head}>
            {org === "The Athletic" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <a
                className={styles.athletic}
                href="https://www.nytimes.com/athletic/nfl/"
                target="_blank"
                rel="noreferrer"
              >
                <img src="/athletic/icon.png" alt="" width={36} height={36} />
                <h3>The Athletic</h3>
              </a>
            ) : (
              <h3>{org}</h3>
            )}
          </header>
          <div className={styles.ranks}>{ranks(list)}</div>
          {reports(list)}
        </section>
      ))}
    </div>
  );
}
