"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useDraftClassState } from "@/lib/use-draft-class";
import DataSourcesPanel from "@/components/DataSourcesPanel";
import BoardHistoryPanel from "@/components/BoardHistoryPanel";

const tone = (s: string) => (s === "error" ? "#ff8291" : s === "warning" ? "#ffd166" : "var(--green)");
const fmt = (v: any) => (v == null ? "—" : String(v));

export default function Page() {
  const { draftClass, isLocked } = useDraftClassState(),
    [health, setHealth] = useState<any>(null),
    [audit, setAudit] = useState<any[]>([]),
    [loading, setLoading] = useState(true),
    [msg, setMsg] = useState(""),
    [season, setSeason] = useState(""),
    [historySaves, setHistorySaves] = useState(0);
  async function load(deep = false) {
    setLoading(true);
    setMsg("");
    try {
      const [h, a] = await Promise.all([
        fetch("/api/data-health?draftClass=" + draftClass + (deep ? "&deep=1" : ""), { cache: "no-store" }),
        fetch("/api/audit?limit=80", { cache: "no-store" }),
      ]);
      const hj = await h.json(),
        aj = await a.json();
      if (!h.ok) throw new Error(hj?.error || "Health scan failed");
      if (!a.ok) throw new Error(aj?.error || "Audit log failed");
      setHealth(hj);
      setAudit(Array.isArray(aj.entries) ? aj.entries : []);
      setSeason(hj.analysisSeason == null ? "" : String(hj.analysisSeason));
    } catch (e: any) {
      setMsg(e?.message || "Could not load data health");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load(false);
  }, [draftClass]);
  async function saveSeason() {
    setMsg("Saving class/season mapping…");
    const r = await fetch("/api/draft-class/context", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draftClass, analysisSeason: season === "" ? null : Number(season) }),
      }),
      j = await r.json();
    if (!r.ok) {
      setMsg(j?.error || "Could not save mapping");
      return;
    }
    setMsg("Analysis season updated.");
    await load(false);
  }
  async function undo(id: number) {
    if (!confirm("Undo this recorded change?")) return;
    const r = await fetch("/api/audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "undo", id }),
      }),
      j = await r.json();
    if (!r.ok) {
      setMsg(j?.error || "Could not undo change");
      return;
    }
    setMsg("Change undone.");
    window.dispatchEvent(new Event("rookie-draft:players-changed"));
    await load(false);
  }
  const [sweep, setSweep] = useState<{
    running: boolean;
    checked: number;
    filled: number;
    unresolved: any[];
    done: boolean;
  } | null>(null);
  async function backfillPhotos() {
    let cursor = 0,
      checked = 0,
      filled = 0;
    const unresolved: any[] = [];
    setSweep({ running: true, checked, filled, unresolved, done: false });
    try {
      for (let guard = 0; guard < 400; guard++) {
        const r = await fetch("/api/player-media/backfill?cursor=" + cursor, { method: "POST" }),
          j = await r.json();
        if (!r.ok) throw new Error(j?.detail || j?.error || "Backfill failed");
        checked += j.checked;
        filled += j.filled;
        unresolved.push(...(j.unresolved || []));
        cursor = j.cursor;
        setSweep({ running: !j.done, checked, filled, unresolved: [...unresolved], done: j.done });
        if (j.done) break;
      }
      window.dispatchEvent(new Event("rookie-draft:players-changed"));
    } catch (e: any) {
      setSweep(s => (s ? { ...s, running: false } : s));
      setMsg(e?.message || "Photo backfill failed");
    }
  }
  const issues = health?.issues || [],
    counts = health?.counts || {};
  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <div className="ey">Draft Class {draftClass}</div>
          <h1>Data Health</h1>
          <p className="muted">Catches data problems before they reach scouting, grades or the draft board.</p>
        </div>
      </div>
      <div className="card">
        <div className="stat-grid" style={{ marginTop: 0 }}>
          {[
            ["Status", health?.status?.toUpperCase() || "—"],
            ["Errors", counts.errors ?? "—"],
            ["Warnings", counts.warnings ?? "—"],
            ["Identity", health ? health.identityCoverage + "%" : "—"],
            ["Watched", health?.watchedCount ?? "—"],
          ].map(([k, v]) => (
            <div key={k} className="stat-tile">
              <span>{k}</span>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="row-actions" style={{ marginTop: 14 }}>
          <button onClick={() => void load(false)} disabled={loading}>
            {loading ? "Scanning…" : "Run Scan"}
          </button>
          <button className="ghost" onClick={() => void load(true)} disabled={loading}>
            Deep Scan · includes headshots
          </button>
          <button className="ghost" onClick={() => void backfillPhotos()} disabled={Boolean(sweep?.running)}>
            {sweep?.running ? "Backfilling photos…" : "Backfill missing photos · all classes"}
          </button>
        </div>
        {sweep && (
          <div className="notice" style={{ marginTop: 12 }}>
            <b>{sweep.running ? "Backfilling photos…" : "Photo backfill complete"}</b> · {sweep.checked} players without
            a photo checked · {sweep.filled} filled from ESPN · {sweep.unresolved.length} not found
            {!sweep.running && sweep.unresolved.length > 0 && (
              <details style={{ marginTop: 6 }}>
                <summary>
                  Players ESPN couldn't match ({sweep.unresolved.length}) — add a photo manually from their card
                </summary>
                <div className="muted" style={{ fontSize: 13, marginTop: 6, lineHeight: 1.6 }}>
                  {sweep.unresolved.map((u: any) => `${u.name} (${u.college || "?"}, ${u.draftClass})`).join(" · ")}
                </div>
              </details>
            )}
          </div>
        )}
      </div>

      <DataSourcesPanel draftClass={draftClass} key={"sources-" + historySaves} />
      <BoardHistoryPanel onSaved={() => setHistorySaves(n => n + 1)} />

      <div className="side-by-side">
        <div className="card">
          <div className="page-head">
            <div>
              <h2>Issues</h2>
              <p className="muted">
                {issues.length
                  ? issues.length + " item" + (issues.length === 1 ? "" : "s") + " need attention"
                  : "No integrity issues found."}
              </p>
            </div>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            {issues.length ? (
              issues.map((x: any, i: number) => (
                <div
                  key={x.code + "-" + (x.playerId || i)}
                  className="list-row"
                  style={{ borderLeft: "4px solid " + tone(x.severity) }}
                >
                  <div style={{ display: "flex", gap: 8, justifyContent: "space-between", alignItems: "center" }}>
                    <b>{x.title}</b>
                    <span
                      style={{ color: tone(x.severity), fontSize: 12, fontWeight: 950, textTransform: "uppercase" }}
                    >
                      {x.severity}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 5 }}>
                    {x.detail}
                  </div>
                  {x.playerName && (
                    <div className="data-health-player-row">
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>
                        {x.position} · {x.playerName} · ID {x.playerId}
                      </div>
                      {x.playerId && x.position && (
                        <Link
                          className="ghost small data-health-open-player"
                          href={
                            "/scouting?pos=" +
                            encodeURIComponent(String(x.position)) +
                            "&playerId=" +
                            encodeURIComponent(String(x.playerId))
                          }
                        >
                          Open in Scouting →
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="notice" style={{ color: "var(--green)" }}>
                ✓ All scanned integrity checks passed.
              </div>
            )}
          </div>
        </div>
        <div className="card">
          <span className="ey">CLASS CONTEXT</span>
          <h2>Draft Class vs Stat Season</h2>
          <p className="muted">
            These are separate backend concepts. Scouting for a class uses the explicitly assigned completed analysis
            season.
          </p>
          <label style={{ display: "grid", gap: 7, marginTop: 14 }}>
            Draft Class
            <input value={draftClass} readOnly />
          </label>
          <label style={{ display: "grid", gap: 7, marginTop: 10 }}>
            Analysis Stat Season
            <input
              type="number"
              min="2000"
              max="2100"
              disabled={isLocked}
              value={season}
              onChange={e => setSeason(e.target.value)}
              placeholder="Unassigned"
            />
          </label>
          <button style={{ marginTop: 12 }} disabled={isLocked} onClick={saveSeason}>
            {isLocked ? `${draftClass} is locked` : "Save Mapping"}
          </button>
          <div className="notice" style={{ marginTop: 14 }}>
            <b>Active PFF seasons</b>
            <div style={{ marginTop: 5 }}>
              {health?.activeSeasons?.length ? health.activeSeasons.join(", ") : "No active PFF dataset"}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="page-head">
          <div>
            <span className="ey">AUDIT LOG</span>
            <h2>Recent changes + Undo</h2>
            <p className="muted">
              Critical writes record before/after state. Undo is only offered when the reversal is safe and supported.
            </p>
          </div>
        </div>
        <div style={{ display: "grid", gap: 7 }}>
          {audit.length ? (
            audit.map((a: any) => (
              <div key={a.id} className="list-row audit-row" style={{ opacity: a.undoneAt ? 0.7 : 1 }}>
                <b style={{ fontSize: 12 }}>{a.action}</b>
                <div>
                  <strong style={{ fontSize: 12 }}>{a.summary}</strong>
                  <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                    {a.entityType}
                    {a.entityId ? " · " + a.entityId : ""}
                  </div>
                </div>
                <span className="muted" style={{ fontSize: 12 }}>
                  {new Date(a.createdAt).toLocaleString()}
                </span>
                <div>
                  {a.undoneAt ? (
                    <span style={{ fontSize: 12, color: "var(--green)" }}>Undone</span>
                  ) : a.undoable ? (
                    <button className="small ghost" onClick={() => void undo(Number(a.id))}>
                      Undo
                    </button>
                  ) : (
                    <span className="muted" style={{ fontSize: 12 }}>
                      Recorded
                    </span>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="empty">No audited changes yet. New changes will appear here.</div>
          )}
        </div>
      </div>
      {msg && <div className="notice">{msg}</div>}
      <div className="muted" style={{ fontSize: 12 }}>
        Last scan: {health?.scannedAt ? new Date(health.scannedAt).toLocaleString() : "—"} · Analysis season:{" "}
        {fmt(health?.analysisSeason)}
      </div>
    </div>
  );
}
