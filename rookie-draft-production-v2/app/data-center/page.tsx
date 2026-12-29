"use client";
import Link from "next/link";
import { ChangeEvent, useEffect, useState } from "react";
import { useDraftClass } from "@/lib/use-draft-class";
import AnalystUpload from "@/components/AnalystUpload";
const PREFIX = "rookie-draft.";
const latestCompletedSeason = () => {
  const now = new Date();
  return now.getMonth() === 0 ? now.getFullYear() - 2 : now.getFullYear() - 1;
};
type Threshold = {
  position: string;
  volumeMetric: string;
  leaderVolume: number;
  thresholdValue: number;
  eligibleCount: number;
  scoutOverrideCount: number;
  storedCount: number;
};
export default function Page() {
  const selectedDraftClass = useDraftClass(),
    [msg, setMsg] = useState(""),
    [err, setErr] = useState(""),
    [backupMsg, setBackupMsg] = useState(""),
    [files, setFiles] = useState<File[]>([]),
    [season, setSeason] = useState(Math.min(latestCompletedSeason(), selectedDraftClass - 1)),
    [importDraftClass, setImportDraftClass] = useState(selectedDraftClass),
    [datasetMode, setDatasetMode] = useState<"ACTIVE" | "HISTORICAL">("ACTIVE"),
    [status, setStatus] = useState<any>(null),
    [loading, setLoading] = useState(true);
  async function load(target = importDraftClass) {
    setLoading(true);
    try {
      const r = await fetch("/api/pff-process?draftClass=" + encodeURIComponent(String(target)), { cache: "no-store" }),
        j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Could not load warehouse status");
      setStatus(j);
    } catch (e: any) {
      setErr(e?.message || "Could not load warehouse status");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    setImportDraftClass(selectedDraftClass);
    setSeason(Math.min(latestCompletedSeason(), selectedDraftClass - 1));
  }, [selectedDraftClass]);
  useEffect(() => {
    void load(importDraftClass);
  }, [importDraftClass]);
  async function submit(e: any) {
    e.preventDefault();
    if (!files.length) {
      setErr("Choose at least one PFF CSV export.");
      return;
    }
    setErr("");
    setMsg(datasetMode === "HISTORICAL" ? "Storing historical PFF dataset…" : "Processing analysis PFF dataset…");
    const fd = new FormData();
    files.forEach(f => fd.append("files", f));
    fd.set("season", String(season));
    fd.set("draftClass", String(importDraftClass));
    fd.set("datasetMode", datasetMode);
    try {
      const r = await fetch("/api/pff-process", { method: "POST", body: fd }),
        j = await r.json();
      if (!r.ok) throw new Error(j?.error || "PFF import failed");
      setMsg((j.reused ? "Existing dataset reused. " : "Import complete. ") + j.summary);
      setFiles([]);
      await load(importDraftClass);
    } catch (e: any) {
      setMsg("");
      setErr(e?.message || "PFF import failed");
    }
  }
  function exportBackup() {
    const data: any = { version: 1, exportedAt: new Date().toISOString(), items: {} };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX)) data.items[k] = localStorage.getItem(k);
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "rookie-draft-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    setBackupMsg("Backup created with " + Object.keys(data.items).length + " browser-only data sets.");
  }
  async function importBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.version !== 1 || !data?.items || typeof data.items !== "object") throw 0;
      let n = 0;
      for (const [k, v] of Object.entries(data.items)) {
        if (k.startsWith(PREFIX) && typeof v === "string") {
          localStorage.setItem(k, v);
          n++;
        }
      }
      setBackupMsg("Restored " + n + " browser-only data sets.");
    } catch {
      setBackupMsg("That file is not a valid Rookie Draft browser backup. Nothing was changed.");
    } finally {
      e.target.value = "";
    }
  }
  const thresholds = status?.thresholds || {},
    hasWarehouse = Object.keys(thresholds).length > 0;
  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <div className="ey">PFF and analyst imports</div>
          <h1>Data Center</h1>
          <p className="muted">
            Upload raw PFF exports once. Every player and column is stored, the 20% volume cutoffs are calculated, and
            Player Data is updated.
          </p>
        </div>
      </div>
      <div className="card">
        <div className="stat-grid" style={{ marginTop: 0 }}>
          {[
            ["1 · Raw PFF", "Every player + every column"],
            ["2 · Turso warehouse", "Raw + used + unused data"],
            ["3 · Eligibility engine", "20% of positional leader"],
            ["4 · Player Data", "Eligible + scout overrides"],
          ].map(x => (
            <div key={x[0]} className="stat-tile">
              <b>{x[0]}</b>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                {x[1]}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="side-by-side">
        <form className="card" onSubmit={submit}>
          <h2>Import PFF Data</h2>
          <p className="muted">
            The old manual threshold entry and second CSV upload step are gone. Upload the source exports together and
            Data Center handles the rest.
          </p>
          <label
            style={{
              display: "grid",
              gap: 7,
              padding: 18,
              border: "1px dashed var(--line-strong)",
              borderRadius: 12,
              background: "var(--panel)",
              cursor: "pointer",
            }}
          >
            <b>{files.length ? String(files.length) + " CSV files selected" : "Choose raw PFF CSV exports"}</b>
            <span className="muted" style={{ fontSize: 12 }}>
              {files.length
                ? files.map(f => f.name).join(" · ")
                : "passing_summary, rushing_summary, receiving_summary, plus any supplemental PFF exports"}
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              multiple
              onChange={e => setFiles(Array.from(e.target.files || []))}
            />
          </label>
          <div className="stat-grid">
            <label>
              Stats season
              <input
                type="number"
                min="2000"
                max="2100"
                value={season}
                onChange={e => setSeason(Number(e.target.value) || new Date().getFullYear())}
              />
            </label>
            <label>
              Draft class
              <input
                type="number"
                min="2000"
                max="2100"
                value={importDraftClass}
                onChange={e => setImportDraftClass(Number(e.target.value) || selectedDraftClass)}
              />
            </label>
            <label>
              Import mode
              <select value={datasetMode} onChange={e => setDatasetMode(e.target.value as "ACTIVE" | "HISTORICAL")}>
                <option value="ACTIVE">Analysis · used by scouting</option>
                <option value="HISTORICAL">Historical · store only</option>
              </select>
            </label>
            <label>
              Threshold
              <input value="20% · rounded up" readOnly />
            </label>
          </div>
          <div className="notice" style={{ marginTop: 12 }}>
            <b>{datasetMode === "ACTIVE" ? "Analysis dataset" : "Historical backfill"}</b>
            <div style={{ marginTop: 5 }}>
              {datasetMode === "ACTIVE"
                ? "This season becomes the analysis source for the included positions in Draft Class " +
                  importDraftClass +
                  ". Scouting, player cards and other analysis surfaces use it until you replace it with a newer completed season."
                : "This dataset will be versioned in Turso and will not change Player Data or scouting for Draft Class " +
                  selectedDraftClass +
                  "."}
            </div>
          </div>
          <button style={{ marginTop: 14 }} disabled={!files.length}>
            Import to Data Center
          </button>
          {msg && <p style={{ color: "var(--green)" }}>{msg}</p>}
          {err && <p style={{ color: "var(--red)" }}>{err}</p>}
        </form>
        <div className="card">
          <h2>Eligibility rules</h2>
          <p className="muted">
            QB: Passing Attempts
            <br />
            RB: Rushing Attempts
            <br />
            WR: Targets
            <br />
            TE: Targets
          </p>
          <div className="notice" style={{ marginTop: 12 }}>
            <b>Percentile protection</b>
            <div style={{ marginTop: 5 }}>
              Only threshold-eligible players define the percentile pool. A below-threshold Player to Scout is visible
              and benchmarked against that pool, but never changes it.
            </div>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="page-head">
          <div>
            <h2>{hasWarehouse ? "Latest threshold population" : "PFF warehouse status"}</h2>
            <p className="muted">
              {hasWarehouse
                ? String(status?.season || "Current") +
                  " season · Draft Class " +
                  String(status?.draftClass || importDraftClass)
                : "Your existing Player Data remains intact until the first warehouse import."}
            </p>
          </div>
          <button className="ghost" onClick={() => void load()} disabled={loading}>
            Refresh
          </button>
        </div>
        {hasWarehouse ? (
          <div className="stat-grid">
            {["QB", "RB", "WR", "TE"].map(pos => {
              const t = thresholds[pos] as Threshold | undefined;
              return (
                <div key={pos} className="stat-tile">
                  <b style={{ fontSize: 16 }}>{pos}</b>
                  {t ? (
                    <>
                      <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                        {t.volumeMetric}
                      </div>
                      <div style={{ fontSize: 25, fontWeight: 950, margin: "9px 0" }}>
                        {t.thresholdValue}
                        <span className="muted" style={{ fontSize: 12, marginLeft: 6 }}>
                          cutoff · leader {t.leaderVolume}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: 12 }}>
                        {t.eligibleCount} eligible · {t.scoutOverrideCount} scout overrides · {t.storedCount} stored
                      </div>
                    </>
                  ) : (
                    <p className="muted">No {pos} primary file in the latest import.</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty">No v2 warehouse import yet.</div>
        )}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
            alignItems: "center",
            marginTop: 14,
            paddingTop: 14,
            borderTop: "1px solid var(--line)",
          }}
        >
          <div>
            <b>Player Data is the only player-level table now.</b>
            <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
              Historical seasons stay browsable in Player Data. The analysis dataset is the completed season used by
              Scouting, player cards and other calculations.
            </div>
          </div>
          <Link className="button" href="/player-data">
            Open Player Data
          </Link>
        </div>
      </div>
      {status?.history?.length ? (
        <div className="card">
          <h2>Dataset history · Draft Class {importDraftClass}</h2>
          <div style={{ display: "grid", gap: 7, marginTop: 12 }}>
            {status.history.map((h: any) => (
              <div key={h.importId} className="list-row history-row">
                <b>v{h.revision}</b>
                <span>{h.season} season</span>
                <span>{h.datasetMode === "ACTIVE" ? "Imported Active" : "Historical"}</span>
                <span className="muted">
                  {h.activePositions?.length ? "Currently active: " + h.activePositions.join(", ") : "Stored only"}
                </span>
                <span className="muted">#{h.importId}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <AnalystUpload />
      <div className="card">
        <h2>What Data Center retains</h2>
        <div className="stat-grid">
          {[
            ["Used metrics", "Normalized fields feeding Player Data and scouting."],
            ["Unused metrics", "PFF columns not used today remain available later."],
            ["Below threshold", "Filtered players stay stored even when hidden from Player Data."],
            ["Historical cutoffs", "Each import stores its leader, cutoff and eligible population."],
          ].map(x => (
            <div key={x[0]}>
              <b>{x[0]}</b>
              <p className="muted">{x[1]}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <h2>Browser backup</h2>
        <p className="muted">
          This only protects browser-side preferences and ordering. Core players, evaluations and PFF warehouse data
          live in Turso.
        </p>
        <div className="row-actions">
          <button onClick={exportBackup}>Download browser backup</button>
          <label className="button ghost">
            Restore browser backup
            <input style={{ display: "none" }} type="file" accept="application/json,.json" onChange={importBackup} />
          </label>
        </div>
        {backupMsg && <p>{backupMsg}</p>}
      </div>
    </div>
  );
}
