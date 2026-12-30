"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { schoolStyle } from "@/lib/school-colors";
import { usePlayerProfile } from "@/components/PlayerProfile";
import PlayerImage from "@/components/PlayerImage";
import { WATCH_TAG } from "@/lib/returning-watch-rules";
import type { StillWatching } from "@/lib/returning-watch";
import styles from "./StillWatching.module.css";

export function useStillWatching(draftClass: number, enabled = true) {
  const [players, setPlayers] = useState<StillWatching[]>([]),
    [loaded, setLoaded] = useState(false),
    [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const j = await fetch(`/api/draft-declarations/still-watching?draftClass=${draftClass}`, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
    setFailed(!Array.isArray(j?.players));
    if (Array.isArray(j?.players)) setPlayers(j.players);
    setLoaded(true);
  }, [draftClass]);
  useEffect(() => {
    if (!enabled) return;
    void load();
    const h = () => void load();
    window.addEventListener("rookie-draft:players-changed", h);
    return () => window.removeEventListener("rookie-draft:players-changed", h);
  }, [load, enabled]);
  return { players, loaded, failed };
}

function Status({ p }: { p: StillWatching }) {
  const next = p.draftClass + 1,
    games = p.blockedBy
      .map(g => `${g.title} (${g.status === "IN_PROGRESS" ? "In Progress" : "Need to Grade"})`)
      .join(", ");
  if (p.error)
    return (
      <span className={styles.status}>
        <b>Couldn&apos;t move him:</b> {p.error}
      </span>
    );
  if (p.due)
    return (
      <span className={styles.status}>
        {games ? (
          <>
            <b>Waiting on Game Notes:</b> {games}. Moves to {next} the night after you finish.
          </>
        ) : (
          `Moves to ${next} tonight.`
        )}
      </span>
    );
  return (
    <span className={styles.status}>
      Moves to {next} on February 1{games ? <>, once you finish {games}</> : ""}.
    </span>
  );
}

export default function StillWatchingList({ players }: { players: StillWatching[] }) {
  const { openPlayer } = usePlayerProfile();
  const [busy, setBusy] = useState(0),
    [confirming, setConfirming] = useState(0),
    [message, setMessage] = useState("");
  async function act(p: StillWatching, what: "move" | "remove") {
    setBusy(p.playerId);
    setMessage("");
    try {
      const r =
        what === "move"
          ? await fetch("/api/returning-player", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ playerId: p.playerId, fromDraftClass: p.draftClass }),
            })
          : await fetch("/api/workflow-tags", {
              method: "DELETE",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ playerId: p.playerId, tag: WATCH_TAG }),
            });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Could not save that.");
      setMessage(what === "move" ? `${p.name} moved to ${p.draftClass + 1}.` : `${p.name} is undecided again.`);
      window.dispatchEvent(new Event("rookie-draft:players-changed"));
    } catch (e: any) {
      setMessage(e?.message || "Could not save that.");
    } finally {
      setBusy(0);
      setConfirming(0);
    }
  }
  return (
    <>
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      <ul className={styles.list}>
        {players.map(p => (
          <li
            key={p.playerId}
            className={styles.row + (p.error || (p.due && p.blockedBy.length) ? " " + styles.held : "")}
          >
            <PlayerImage
              player={{ id: p.playerId, name: p.name, headshot_url: p.headshotUrl }}
              className={styles.photo}
              initialsClassName={styles.photo}
            />
            <div className={styles.who}>
              <button
                type="button"
                className={styles.name}
                onClick={() => openPlayer(p.playerId)}
                aria-label={`Open ${p.name} player card`}
              >
                <span className="player-badge" style={schoolStyle(p.college)}>
                  {p.position} · {p.name}
                </span>
              </button>
              <Status p={p} />
            </div>
            <div className={styles.actions}>
              {confirming === p.playerId ? (
                <>
                  <button type="button" className="small" disabled={!!busy} onClick={() => void act(p, "move")}>
                    {busy === p.playerId ? "Moving…" : `Yes, move to ${p.draftClass + 1}`}
                  </button>
                  <button type="button" className="small ghost" disabled={!!busy} onClick={() => setConfirming(0)}>
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  {!!p.blockedBy.length && (
                    <Link className={styles.link} href="/game-notes">
                      Game Notes
                    </Link>
                  )}
                  <button type="button" className="small" disabled={!!busy} onClick={() => setConfirming(p.playerId)}>
                    Move now
                  </button>
                  <button type="button" className="small ghost" disabled={!!busy} onClick={() => void act(p, "remove")}>
                    Undo Returning
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
