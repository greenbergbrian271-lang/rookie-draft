"use client";
// Data Health: one row per data source with its last successful update, last run result and schedule.
import { useCallback, useEffect, useState } from "react";

type Source = {
  key: string;
  label: string;
  kind: string;
  schedule: string;
  status: string;
  lastSuccessAt: string | null;
  lastRunAt: string | null;
  detail: string | null;
  error: string | null;
};
const STATUS: Record<string, { label: string; color: string }> = {
  ok: { label: "Up to date", color: "#3ddc97" },
  stale: { label: "Overdue", color: "#ffb020" },
  warning: { label: "Check", color: "#ffb020" },
  error: { label: "Last run failed", color: "#ff5c7a" },
  never: { label: "No record yet", color: "#8aa0bd" },
  live: { label: "Live", color: "#4fc3ff" },
  offseason: { label: "Not due yet", color: "#8aa0bd" },
};
function ago(iso: string | null) {
  if (!iso) return "—";
  const ms = Date.now() - Date.parse(iso),
    m = Math.round(ms / 60000),
    h = Math.round(ms / 3600000),
    d = Math.round(ms / 86400000);
  const rel = m < 60 ? `${Math.max(m, 1)} min ago` : h < 48 ? `${h} hr ago` : `${d} days ago`;
  return `${new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${rel}`;
}

export default function DataSourcesPanel({ draftClass }: { draftClass: number }) {
  const [sources, setSources] = useState<Source[] | null>(null),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const r = await fetch(`/api/data-sources?draftClass=${draftClass}`, { cache: "no-store" }),
        j = await r.json();
      if (!r.ok) throw new Error(j?.detail || j?.error || "Could not load");
      setSources(j.sources || []);
    } catch (e: any) {
      setError(e?.message || "Could not load data sources");
    }
  }, [draftClass]);
  useEffect(() => {
    void load();
  }, [load]);
  const problems = (sources || []).filter(s => ["error", "stale", "warning"].includes(s.status)).length;
  return (
    <div className="card">
      <div className="page-head">
        <div>
          <span className="ey">DATA SOURCES</span>
          <h2>Where the data comes from</h2>
          <p className="muted">
            {sources
              ? problems
                ? `${problems} source${problems === 1 ? "" : "s"} need${problems === 1 ? "s" : ""} attention`
                : "Every source is up to date or not due yet"
              : "Loading…"}
          </p>
        </div>
        <button className="ghost" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error && <div className="notice">{error}</div>}
      <div className="ds-list">
        {(sources || []).map(s => {
          const st = STATUS[s.status] || STATUS.never;
          return (
            <div className="ds-row" key={s.key}>
              <div className="ds-main">
                <strong>{s.label}</strong>
                <small>{s.schedule}</small>
              </div>
              <div className="ds-when">
                {s.kind === "live" ? (
                  <span className="muted">Updates every time a page loads</span>
                ) : (
                  <>
                    <span>{ago(s.lastSuccessAt)}</span>
                    {s.detail && <small>{s.detail}</small>}
                  </>
                )}
                {s.error && (
                  <small className="ds-error">
                    {s.error}
                    {s.lastRunAt && s.status === "error" ? ` (${ago(s.lastRunAt)})` : ""}
                  </small>
                )}
              </div>
              <span className="ds-pill" style={{ color: st.color, borderColor: st.color }}>
                {st.label}
              </span>
            </div>
          );
        })}
      </div>
      <style>{`
      .ds-list{display:grid;gap:6px;margin-top:10px}
      .ds-row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1.3fr) auto;gap:12px;align-items:center;padding:10px 12px;border:1px solid var(--line);border-radius:var(--radius-sm);background:var(--panel2)}
      .ds-main strong{display:block;font-size:13px}.ds-main small,.ds-when small{display:block;color:var(--muted);font-size:11px;margin-top:2px}
      .ds-when{font-size:12px}.ds-error{color:#ff8fa3!important}
      .ds-pill{font-size:10px;font-weight:900;letter-spacing:.04em;padding:4px 8px;border:1px solid;border-radius:999px;white-space:nowrap}
      @media(max-width:640px){.ds-row{grid-template-columns:minmax(0,1fr) auto}.ds-when{grid-column:1/-1;grid-row:2}}
    `}</style>
    </div>
  );
}
