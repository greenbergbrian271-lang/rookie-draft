"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, SearchCheck, UserCheck, Undo2, Users, ExternalLink } from "lucide-react";
import { schoolStyle } from "@/lib/school-colors";
import { usePlayerProfile } from "@/components/PlayerProfile";
import PlayerImage from "@/components/PlayerImage";
import DraftDeclarationsModal, { type DeclarationsStart } from "@/components/DraftDeclarationsModal";
import { useStillWatching } from "@/components/StillWatchingList";
import styles from "@/app/home.module.css";

// Command Center panel for declaration season (Dec 1 – Jan 31, Eastern time).
// Same data and the same Draft Declarations popup as GM Tools, one click from the home page.
type Player = { id: string | number; name: string; position: string; college?: string; draft_class: number };
type Decision = {
  playerId: number;
  name: string;
  position: string;
  college: string;
  headshotUrl?: string;
  decision: "DECLARED" | "RETURNING";
  at: string;
  ts: number;
  note?: string;
};

export function inDeclarationSeason(d = new Date()) {
  const m = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric" }).format(d));
  return m === 12 || m === 1;
}
const when = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t)
    ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "";
};
const day = (ts: number) => new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
const tsOf = (s: any) => {
  const v = String(s || "");
  const t = Date.parse(v.includes("T") ? v : v.replace(" ", "T") + "Z");
  return Number.isFinite(t) ? t : 0;
};

export default function DraftDeclarationsPanel({ players, draftClass }: { players: Player[]; draftClass: number }) {
  const { openPlayer } = usePlayerProfile();
  const [overnight, setOvernight] = useState<any>(null),
    [decided, setDecided] = useState<{ declared: any[]; returning: any[] } | null>(null),
    [error, setError] = useState("");
  const [open, setOpen] = useState(false),
    [startAt, setStartAt] = useState<DeclarationsStart>("home");

  const load = useCallback(async () => {
    setError("");
    const [o, d] = await Promise.all([
      fetch(`/api/draft-declarations/overnight?draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/draft-declarations/decided?draftClass=${draftClass}&summary=1`, { cache: "no-store" })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    if (o && !o.error) setOvernight(o);
    if (d && !d.error)
      setDecided({
        declared: Array.isArray(d.declared) ? d.declared : [],
        returning: Array.isArray(d.returning) ? d.returning : [],
      });
    if (!o && !d) setError("Couldn't load draft declarations.");
  }, [draftClass]);
  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener("rookie-draft:declarations-reviewed", h);
    window.addEventListener("rookie-draft:players-changed", h);
    return () => {
      window.removeEventListener("rookie-draft:declarations-reviewed", h);
      window.removeEventListener("rookie-draft:players-changed", h);
    };
  }, [load]);

  const declaredIds = useMemo(() => new Set((decided?.declared || []).map(x => String(x.playerId))), [decided]);
  // Same definition the Draft Declarations popup uses: anyone still in this class without a declared/all-star tag, and
  // not marked Returning, still watching.
  const { players: watching } = useStillWatching(draftClass);
  const undecided = useMemo(() => {
    const kept = new Set(watching.map(p => String(p.playerId)));
    return players.filter(
      p => p.draft_class === draftClass && !declaredIds.has(String(p.id)) && !kept.has(String(p.id)),
    ).length;
  }, [players, draftClass, declaredIds, watching]);
  const seenAt: string | null = overnight?.feed?.seenAt || null,
    seenTs = seenAt ? tsOf(seenAt) : 0;
  const recent = useMemo<Decision[]>(() => {
    const list: Decision[] = [
      ...(decided?.declared || []).map(x => ({
        playerId: Number(x.playerId),
        name: x.name,
        position: x.position,
        college: x.college || "",
        headshotUrl: x.headshotUrl,
        decision: "DECLARED" as const,
        at: String(x.decidedAt || x.updatedAt || ""),
        ts: tsOf(x.decidedAt || x.updatedAt),
        note: x.note,
      })),
      ...(decided?.returning || []).map(x => ({
        playerId: Number(x.playerId),
        name: x.name,
        position: x.position,
        college: x.college || "",
        headshotUrl: x.headshotUrl,
        decision: "RETURNING" as const,
        at: String(x.movedAt || ""),
        ts: tsOf(x.movedAt),
        note: x.note,
      })),
    ];
    return list
      .filter(x => x.ts)
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 8);
  }, [decided]);
  const pending = overnight?.pending?.length || 0,
    newSince = Number(overnight?.feed?.newSince || 0);
  const lastRun =
    overnight?.light?.finishedAt &&
    (!overnight?.lastRun?.finishedAt || tsOf(overnight.light.finishedAt) > tsOf(overnight.lastRun.finishedAt))
      ? overnight.light.finishedAt
      : overnight?.lastRun?.finishedAt;
  const go = (s: DeclarationsStart) => {
    setStartAt(s);
    setOpen(true);
  };
  const loading = !overnight && !decided && !error;

  const tiles: {
    key: DeclarationsStart;
    label: string;
    value: number | string;
    sub: string;
    icon: any;
    hot?: boolean;
    disabled?: boolean;
  }[] = [
    {
      key: "timeline",
      label: "New since last check",
      value: loading ? "—" : newSince,
      sub: seenAt ? "Since " + when(seenAt) : "Open the Decision Timeline",
      icon: CalendarClock,
      hot: newSince > 0,
    },
    {
      key: "review",
      label: "Needs your review",
      value: loading ? "—" : pending,
      sub: pending ? "Returning / uncertain calls" : "Nothing waiting",
      icon: SearchCheck,
      hot: pending > 0,
      disabled: !pending,
    },
    {
      key: "decided",
      label: "Declared",
      value: decided ? decided.declared.length : "—",
      sub: "Saved as declared",
      icon: UserCheck,
    },
    {
      key: "returning",
      label: "Returning",
      value: decided ? decided.returning.length : "—",
      sub: "Moved to " + (draftClass + 1) + (watching.length ? ` · ${watching.length} still watching` : ""),
      icon: Undo2,
    },
    { key: "undecided", label: "Undecided", value: decided ? undecided : "—", sub: "No decision yet", icon: Users },
  ];

  return (
    <section className={styles.declSection} aria-labelledby="cc-declarations-title">
      <div className={styles.nextQueueHead}>
        <div>
          <div className="ey">Declaration season · Dec – Jan</div>
          <h2 id="cc-declarations-title">Draft Declarations</h2>
          <p>
            {lastRun
              ? "Last automatic check " + when(lastRun) + "."
              : "Checks run automatically every few hours through Jan 31."}
          </p>
        </div>
        <button type="button" className="small" onClick={() => go("home")}>
          <ExternalLink size={14} /> Open Draft Declarations
        </button>
      </div>
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}
      <div className={styles.declTiles}>
        {tiles.map(t => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              className={styles.declTile + (t.hot ? " " + styles.declHot : "")}
              disabled={t.disabled}
              onClick={() => go(t.key)}
            >
              <span className={styles.declTileLabel}>
                <Icon size={13} aria-hidden="true" />
                {t.label}
              </span>
              <strong>{t.value}</strong>
              <small>{t.sub}</small>
            </button>
          );
        })}
      </div>
      <div className={styles.declRecent}>
        <span className={styles.declRecentHead}>Latest decisions</span>
        {recent.length ? (
          <ul>
            {recent.map(x => {
              const isNew = seenTs > 0 && x.ts > seenTs;
              return (
                <li key={x.decision + x.playerId} className={isNew ? styles.declNew : ""}>
                  <PlayerImage
                    player={{ id: x.playerId, name: x.name, headshot_url: x.headshotUrl }}
                    className={styles.declPhoto}
                    initialsClassName={styles.declPhoto}
                  />
                  <div className={styles.declWho}>
                    <button
                      type="button"
                      className={styles.declName}
                      onClick={() => openPlayer(x.playerId)}
                      aria-label={`Open ${x.name} player card`}
                    >
                      <span className="player-badge" style={schoolStyle(x.college)}>
                        {x.position} · {x.name}
                      </span>
                    </button>
                    <small>
                      {x.college}
                      {x.note ? " · " + x.note : ""}
                    </small>
                  </div>
                  <span className={styles.declCall} data-call={x.decision}>
                    {x.decision === "DECLARED" ? "Declared" : "Returning"}
                  </span>
                  <small className={styles.declDate}>
                    {isNew && <b>NEW</b>}
                    {day(x.ts)}
                  </small>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className={styles.nextQueueEmpty}>
            {loading ? "Loading decisions…" : "No decisions recorded for the " + draftClass + " class yet."}
          </div>
        )}
      </div>
      <DraftDeclarationsModal
        open={open}
        startAt={startAt}
        onClose={() => {
          setOpen(false);
          void load();
        }}
        onDone={() => void load()}
      />
    </section>
  );
}
