"use client";
// Data Health: which Final Draft Boards were saved, and what stopped any that weren't.
import { useCallback, useEffect, useState } from "react";

type Board = { key: string; label: string; lastDay: string; players: number; days: number };
type Result = { key: string; label: string; saved: boolean; graded: number; reason?: string; canConfirm?: boolean };
type Status = {
  draftClass: number;
  canSave: boolean;
  boards: Board[];
  lastRun: { day: string; draftClass: number; boards: Result[] } | null;
};
const dayText = (day: string) =>
  new Date(day + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default function BoardHistoryPanel({ onSaved }: { onSaved?: () => void }) {
  const [status, setStatus] = useState<Status | null>(null),
    [saving, setSaving] = useState(false),
    [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/board-history", { cache: "no-store" }),
        j = await r.json();
      if (!r.ok) throw new Error(j?.error);
      setStatus(Array.isArray(j.boards) ? j : null);
    } catch (e: any) {
      setMessage(e?.message || "Could not load board history");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  async function save(confirm?: Record<string, number>) {
    setSaving(true);
    setMessage("");
    try {
      const r = await fetch("/api/board-history", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ confirm }),
        }),
        j = await r.json();
      if (!r.ok && !j?.boards) throw new Error(j?.error || "Could not save the boards");
      setMessage(r.ok ? `All ${j.boards.length} boards saved for ${dayText(j.day)}.` : "");
      await load();
      onSaved?.();
    } catch (e: any) {
      setMessage(e?.message || "Could not save the boards");
    } finally {
      setSaving(false);
    }
  }
  if (!status) return message ? <div className="notice">{message}</div> : null;
  const last = status.lastRun?.draftClass === status.draftClass ? status.lastRun : null,
    held = [
      ...(last?.boards || [])
        .filter(b => !b.saved)
        .reduce((m, b) => m.set(b.reason || "", [...(m.get(b.reason || "") || []), b]), new Map<string, Result[]>())
        .entries(),
    ];
  return (
    <div className="card bh-panel">
      <div className="bh-head">
        <div>
          <span className="ey">BOARD HISTORY</span>
          <h2>Saved draft boards</h2>
        </div>
        {status.canSave && (
          <button type="button" className="ghost" disabled={saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save now"}
          </button>
        )}
      </div>
      <p className="muted">
        {status.boards.length
          ? `Every ${status.draftClass} board is saved nightly. Save now replaces today's save.`
          : `No ${status.draftClass} board has been saved yet. The first nightly save runs around 1 AM ET.`}
        {!status.canSave && " Previews never save history."}
      </p>
      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}
      {held.map(([reason, boards]) => (
        <div className="bh-held" key={reason} role="alert">
          <div>
            <strong>Not saved: {boards.map(b => b.label).join(", ")}</strong>
            <span>
              {dayText(last!.day)}: {reason}.
            </span>
          </div>
          {boards.every(b => b.canConfirm) && status.canSave && (
            <button
              type="button"
              className="ghost"
              disabled={saving}
              onClick={() => void save(Object.fromEntries(boards.map(b => [b.key, b.graded])))}
            >
              This is right, save {boards.length === 1 ? "it" : "them"}
            </button>
          )}
        </div>
      ))}
      {status.boards.length > 0 && (
        <ul className="bh-list">
          {status.boards.map(b => (
            <li key={b.key}>
              <strong>{b.label}</strong>
              <span>
                {dayText(b.lastDay)} · {b.players} players · {b.days} {b.days === 1 ? "day" : "days"} saved
              </span>
            </li>
          ))}
        </ul>
      )}
      <style>{`
      .bh-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}.bh-head h2{margin:2px 0 0}
      .bh-head button,.bh-held button{min-height:44px;white-space:nowrap}
      .bh-held{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:8px;padding:10px 12px;border:1px solid var(--red);border-radius:var(--radius-sm);background:var(--panel2)}
      .bh-held strong,.bh-held span{display:block;overflow-wrap:anywhere}.bh-held span{margin-top:3px;color:var(--muted);font-size:13px}
      .bh-list{list-style:none;margin:10px 0 0;padding:0}
      .bh-list li{display:flex;justify-content:space-between;gap:4px 12px;flex-wrap:wrap;padding:9px 0;border-top:1px solid var(--line)}
      .bh-list span{color:var(--muted);font-size:13px}
    `}</style>
    </div>
  );
}
