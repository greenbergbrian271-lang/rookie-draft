"use client";
import { useEffect, useMemo, useState } from "react";
import { schoolStyle } from "@/lib/school-colors";
import { addPlayersToScouting } from "@/lib/scouting-watch";

type Player = {
  id: string | number;
  name: string;
  position: "QB" | "RB" | "WR" | "TE";
  college?: string;
  draft_class: number;
  scouting_status: string;
};
const norm = (s: any) =>
  String(s ?? "")
    .trim()
    .toLowerCase();

const EMPTY_SEED: Array<{ name: string; position?: string; college?: string }> = [];
const nameKey = (s: any) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

export default function NewPlayerWatchedModal({
  open,
  onClose,
  onDone,
  draftClass = 2027,
  seed = EMPTY_SEED,
}: {
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
  draftClass?: number;
  seed?: Array<{ name: string; position?: string; college?: string }>;
}) {
  const [players, setPlayers] = useState<Player[]>([]),
    [position, setPosition] = useState("ALL"),
    [college, setCollege] = useState(""),
    [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]),
    [queue, setQueue] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(""),
    [complete, setComplete] = useState(false),
    [sheetIds, setSheetIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setPosition("ALL");
    setCollege("");
    setSearch("");
    setSelected([]);
    setQueue([]);
    setMsg("");
    setComplete(false);
    setBusy(true);
    try {
      const saved = JSON.parse(sessionStorage.getItem("rookie-draft:scouting-sheet-player-ids") || "[]");
      setSheetIds(Array.isArray(saved) ? saved.map(String) : []);
    } catch {
      setSheetIds([]);
    }
    let sheet: string[] = [];
    try {
      const saved = JSON.parse(sessionStorage.getItem("rookie-draft:scouting-sheet-player-ids") || "[]");
      sheet = Array.isArray(saved) ? saved.map(String) : [];
    } catch {}
    fetch("/api/players", { cache: "no-store" })
      .then(r => r.json())
      .then(j => {
        if (!Array.isArray(j)) return;
        setPlayers(j);
        if (!seed.length) return;
        // Seeded (e.g. from a Game Note): pre-queue listed players who are on Players to Scout but not yet on scouting pages
        const pool = (j as Player[]).filter(p => p.draft_class === draftClass);
        const open_ = pool.filter(
          p => !["WATCHED", "FINISHED", "MAYBE"].includes(p.scouting_status) && !sheet.includes(String(p.id)),
        );
        const ids: string[] = [];
        const missing: string[] = [];
        let already = 0;
        for (const s of seed) {
          const k = nameKey(s.name);
          const hit =
            open_.find(p => nameKey(p.name) === k && (!s.position || p.position === s.position)) ||
            open_.find(p => nameKey(p.name) === k);
          if (hit) {
            if (!ids.includes(String(hit.id))) ids.push(String(hit.id));
          } else if (pool.some(p => nameKey(p.name) === k)) already++;
          else missing.push(s.name);
        }
        setQueue(ids);
        const bits: string[] = [];
        if (ids.length)
          bits.push(
            ids.length +
              " unwatched player" +
              (ids.length === 1 ? "" : "s") +
              " from this game queued. Review, then Process Queue.",
          );
        else bits.push("Every player in this note is already on the scouting pages.");
        if (missing.length)
          bits.push("Not on Players to Scout (add them with Add Player): " + missing.join(", ") + ".");
        setMsg(bits.join(" "));
      })
      .catch(() => setMsg("Could not load players."))
      .finally(() => setBusy(false));
  }, [open]);

  const classPlayers = useMemo(() => players.filter(p => p.draft_class === draftClass), [players, draftClass]);
  const candidates = useMemo(
    () =>
      classPlayers.filter(
        p => !["WATCHED", "FINISHED", "MAYBE"].includes(p.scouting_status) && !sheetIds.includes(String(p.id)),
      ),
    [classPlayers, sheetIds],
  );
  const excluded = classPlayers.length - candidates.length;
  const colleges = useMemo(
    () =>
      Array.from(new Set(candidates.map(p => p.college).filter(Boolean) as string[])).sort((a, b) =>
        a.localeCompare(b),
      ),
    [candidates],
  );
  const shown = useMemo(
    () =>
      candidates.filter(
        p =>
          (position === "ALL" || p.position === position) &&
          (!college.trim() || norm(p.college) === norm(college)) &&
          (!search.trim() || norm(p.name + " " + (p.college || "") + " " + p.position).includes(norm(search))),
      ),
    [candidates, position, college, search],
  );
  const byId = (id: string) => players.find(p => String(p.id) === id);

  function add(ids: string[]) {
    setQueue(q => Array.from(new Set([...q, ...ids])));
    setSelected([]);
  }
  async function process() {
    if (!queue.length) return;
    setBusy(true);
    setMsg("");
    try {
      const picked = queue.map(byId).filter((p): p is Player => Boolean(p));
      const { added, failed } = await addPlayersToScouting(picked);
      if (failed.length)
        throw new Error(
          (added.length ? added.length + " added. " : "") + Array.from(new Set(failed.map(f => f.message))).join(" "),
        );
      setMsg(
        `${picked.length} player${picked.length === 1 ? "" : "s"} added to the appropriate scouting page${picked.length === 1 ? "" : "s"}.`,
      );
      setComplete(true);
      setQueue([]);
      setSelected([]);
      onDone?.();
    } catch (e: any) {
      setMsg(e?.message || "Could not process queue.");
    } finally {
      setBusy(false);
    }
  }
  if (!open) return null;
  return (
    <div
      className="watched-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="New Players Watched"
      onMouseDown={e => e.target === e.currentTarget && !busy && onClose()}
    >
      <div className="watched-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="watched-modal-head">
          <div>
            <span className="ey">{draftClass} · Scouting Tools</span>
            <h2>New Players Watched</h2>
            <p>Add existing {draftClass} Players to Scout to their position scouting pages.</p>
          </div>
          <button className="small ghost" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>
        <div className="watched-exclusion">
          📘 Excluding {excluded} player{excluded === 1 ? "" : "s"} already on scouting sheets
        </div>
        <div className="watched-filter-grid">
          <label>
            Position
            <select
              value={position}
              onChange={e => {
                setPosition(e.target.value);
                setSelected([]);
              }}
            >
              <option value="ALL">All Positions</option>
              {["QB", "RB", "WR", "TE"].map(x => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            College
            <input
              list="watched-colleges"
              value={college}
              onChange={e => {
                setCollege(e.target.value);
                setSelected([]);
              }}
              placeholder="All Colleges"
            />
            <datalist id="watched-colleges">
              {colleges.map(x => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>
          <label className="wide">
            Search
            <input
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setSelected([]);
              }}
              placeholder="Type to filter…"
            />
          </label>
        </div>
        <div className="watched-showing">
          Showing {shown.length} player{shown.length === 1 ? "" : "s"}
        </div>
        <div className="watched-player-list">
          {busy && !players.length ? (
            <div className="watched-empty">Loading players…</div>
          ) : shown.length ? (
            shown.map(p => {
              const id = String(p.id),
                checked = selected.includes(id),
                queued = queue.includes(id),
                style = schoolStyle(p.college);
              return (
                <label
                  key={p.id}
                  className={"school-coded " + (queued ? "queued" : "")}
                  style={style}
                  onClick={e => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    disabled={queued}
                    checked={checked}
                    onChange={e => setSelected(v => (e.target.checked ? [...v, id] : v.filter(x => x !== id)))}
                  />
                  <span className="pos">{p.position}</span>
                  <span className="name">{p.name}</span>
                  <span className="college">{p.college || "College TBD"}</span>
                  {queued && <b>Queued</b>}
                </label>
              );
            })
          ) : (
            <div className="watched-empty">No matching players.</div>
          )}
        </div>
        <div className="watched-add-actions">
          <button disabled={!selected.length} onClick={() => add(selected)}>
            + Add Selected to Queue
          </button>
          <button
            className="purple"
            disabled={!shown.some(p => !queue.includes(String(p.id)))}
            onClick={() => add(shown.map(p => String(p.id)))}
          >
            + Add All Shown to Queue
          </button>
        </div>
        <div className="watched-queue-head">
          <h3>Queued to Add ({queue.length})</h3>
          {queue.length > 0 && (
            <button className="small ghost" onClick={() => setQueue([])}>
              Clear
            </button>
          )}
        </div>
        <div className="watched-queue">
          {queue.length ? (
            queue.map(id => {
              const p = byId(id);
              return p ? (
                <div key={id}>
                  <span className="player-badge" style={schoolStyle(p.college)}>
                    {p.name}
                  </span>
                  <small>
                    {p.position} · {p.college}
                  </small>
                  <button onClick={() => setQueue(q => q.filter(x => x !== id))}>Remove</button>
                </div>
              ) : null;
            })
          ) : (
            <div className="watched-empty">No players queued yet</div>
          )}
        </div>
        {msg && <div className={"notice " + (complete ? "success-note" : "")}>{msg}</div>}
        <div className="watched-footer">
          <button className="danger" disabled={busy} onClick={onClose}>
            {complete ? "Done" : "Cancel"}
          </button>
          {!complete && (
            <button disabled={busy || !queue.length} onClick={process}>
              {busy ? "Processing…" : "Process Queue"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
