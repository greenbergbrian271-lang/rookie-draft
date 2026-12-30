"use client";
import { useScrollLock } from "@/lib/use-scroll-lock";
import { useEffect, useState } from "react";
import { schoolStyle } from "@/lib/school-colors";
import {
  ALL_STAR_GAMES,
  POSITIONS,
  type AddPlayerInput,
  type AddPlayerIssue,
  type AllStarGame,
  type Position,
} from "@/lib/player-add";
type Review = { player: AddPlayerInput; issues: AddPlayerIssue[]; checked: boolean };
type Totals = { added: number; existing: number; failed: { name: string; message: string }[] };
const EMPTY_SEED: Array<{ name: string; position: string; college: string; allStarGame?: string }> = [];
const pair = (s: string) => {
  const i = s.indexOf(",");
  return i < 0 ? [s.trim(), ""] : [s.slice(0, i).trim(), s.slice(i + 1).trim()];
};
const label = (t: string) =>
  t === "exact_duplicate"
    ? "Already on list"
    : t === "possible_duplicate"
      ? "Possible duplicate"
      : t === "queue_duplicate"
        ? "Duplicate in queue"
        : t === "college_mismatch"
          ? "School check"
          : t === "validation_error"
            ? "Validation"
            : "School not found";
export default function AddPlayersModal({
  open,
  onClose,
  onDone,
  seed = EMPTY_SEED,
}: {
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
  seed?: Array<{ name: string; position: string; college: string; allStarGame?: string }>;
}) {
  useScrollLock(open);
  const [tab, setTab] = useState<"single" | "position" | "college">("single"),
    [queue, setQueue] = useState<AddPlayerInput[]>([]),
    [review, setReview] = useState<Review[] | null>(null),
    [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(""),
    [done, setDone] = useState(false),
    [totals, setTotals] = useState<Totals>({ added: 0, existing: 0, failed: [] });
  const [name, setName] = useState(""),
    [college, setCollege] = useState(""),
    [position, setPosition] = useState<Position>("QB"),
    [allStar, setAllStar] = useState<AllStarGame>("None");
  const [bulkPos, setBulkPos] = useState<Position>("QB"),
    [bulkPosGame, setBulkPosGame] = useState<AllStarGame>("None"),
    [bulkPosText, setBulkPosText] = useState("");
  const [bulkCollege, setBulkCollege] = useState(""),
    [bulkCollegeGame, setBulkCollegeGame] = useState<AllStarGame>("None"),
    [bulkCollegeText, setBulkCollegeText] = useState("");
  const seedKey = seed.map(p => [p.name, p.position, p.college, p.allStarGame || "None"].join("|")).join("||");
  useEffect(() => {
    if (open) {
      const seeded: AddPlayerInput[] = seed
        .filter(p => POSITIONS.includes(p.position as Position))
        .map(p => ({
          name: p.name,
          college: p.college,
          position: p.position as Position,
          allStarGame: ALL_STAR_GAMES.includes((p.allStarGame || "None") as AllStarGame)
            ? ((p.allStarGame || "None") as AllStarGame)
            : "None",
        }));
      setTab("single");
      setQueue(seeded);
      setReview(null);
      setBusy(false);
      setMsg("");
      setDone(false);
      setTotals({ added: 0, existing: 0, failed: [] });
      setName("");
      setCollege("");
      setBulkPosText("");
      setBulkCollege("");
      setBulkCollegeText("");
    }
  }, [open, seedKey]);
  function addRows(rows: AddPlayerInput[]) {
    const good = rows.filter(x => x.name.trim() && x.college.trim());
    if (!good.length) return setMsg("Nothing valid to add to the queue.");
    setQueue(q => q.concat(good));
    setMsg(good.length + " player" + (good.length === 1 ? "" : "s") + " added to the queue.");
  }
  function addSingle() {
    if (!name.trim() || !college.trim()) return setMsg("Enter both a player name and college.");
    addRows([{ name: name.trim(), college: college.trim(), position, allStarGame: allStar }]);
    setName("");
    setCollege("");
  }
  function addPositionGroup() {
    const rows: AddPlayerInput[] = [];
    const bad: string[] = [];
    bulkPosText
      .split(/\r?\n/)
      .map(x => x.trim())
      .filter(Boolean)
      .forEach(line => {
        const [n, c] = pair(line);
        if (!n || !c) bad.push(line);
        else rows.push({ name: n, college: c, position: bulkPos, allStarGame: bulkPosGame });
      });
    if (bad.length) return setMsg('Use "Name, College" on every line.');
    addRows(rows);
    setBulkPosText("");
  }
  function addCollegeGroup() {
    if (!bulkCollege.trim()) return setMsg("Enter the college for this group.");
    const rows: AddPlayerInput[] = [];
    const bad: string[] = [];
    bulkCollegeText
      .split(/\r?\n/)
      .map(x => x.trim())
      .filter(Boolean)
      .forEach(line => {
        const [n, p] = pair(line),
          pos = p.toUpperCase() as Position;
        if (!n || !POSITIONS.includes(pos)) bad.push(line);
        else rows.push({ name: n, college: bulkCollege.trim(), position: pos, allStarGame: bulkCollegeGame });
      });
    if (bad.length) return setMsg('Use "Name, Position" with QB, RB, WR, or TE on every line.');
    addRows(rows);
    setBulkCollegeText("");
  }
  function countResult(j: any) {
    setTotals(t => ({
      added: t.added + (j.successful || []).filter((x: any) => x.action === "added").length,
      existing: t.existing + (j.successful || []).filter((x: any) => x.action === "existing").length,
      failed: t.failed.concat(j.failed || []),
    }));
  }
  async function save(players: AddPlayerInput[], force: boolean) {
    if (!players.length) return;
    const r = await fetch("/api/players/add-batch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ players, force }),
      }),
      j = await r.json();
    if (!r.ok) throw new Error(j.error || "Could not add players.");
    countResult(j);
  }
  function finish() {
    setReview(null);
    setQueue([]);
    setDone(true);
    setMsg("");
    window.dispatchEvent(new Event("rookie-draft:players-changed"));
    onDone?.();
  }
  async function submit() {
    if (!queue.length) return;
    setBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/players/preflight", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ players: queue }),
        }),
        j = await r.json();
      if (!r.ok) throw new Error(j.error || "Could not check list.");
      const normalized = (j.players || queue) as AddPlayerInput[],
        map = new Map<number, AddPlayerIssue[]>(
          (j.issues || []).map((x: any) => [Number(x.index), x.issues || []] as [number, AddPlayerIssue[]]),
        );
      const checked = normalized.map((player: AddPlayerInput, i: number) => ({
        player,
        issues: map.get(i) || [],
        checked: true,
      }));
      setReview(checked);
      const flagged = checked.filter(x => x.issues.length).length;
      setMsg(
        flagged
          ? flagged + " player" + (flagged === 1 ? " needs" : "s need") + " review. Nothing has been saved yet."
          : "All " +
              checked.length +
              " player" +
              (checked.length === 1 ? " is" : "s are") +
              " clear. Nothing has been saved yet.",
      );
    } catch (e: any) {
      setMsg(e?.message || "Could not check list.");
    } finally {
      setBusy(false);
    }
  }
  async function addChecked() {
    setBusy(true);
    setMsg("");
    try {
      const selected = (review || []).filter(x => x.checked),
        clean = selected.filter(x => !x.issues.length).map(x => x.player),
        flagged = selected.filter(x => x.issues.length).map(x => x.player);
      await save(clean, false);
      await save(flagged, true);
      finish();
    } catch (e: any) {
      setMsg(e?.message || "Could not add reviewed players.");
    } finally {
      setBusy(false);
    }
  }
  function useSuggestion(i: number, s: string) {
    setReview(v =>
      (v || []).map((x, j) =>
        j === i
          ? {
              ...x,
              player: { ...x.player, college: s },
              issues: x.issues.filter(z => z.type !== "college_mismatch" && z.type !== "college_not_found"),
            }
          : x,
      ),
    );
  }
  if (!open) return null;
  const tabButton = (id: "single" | "position" | "college", text: string) => {
    const active = tab === id;
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => {
          setTab(id);
          setMsg("");
        }}
        style={{
          flex: 1,
          minHeight: 44,
          borderRadius: 9,
          border: active ? "1px solid #4f8fdc" : "1px solid transparent",
          background: active ? "var(--line)" : "transparent",
          color: active ? "#fff" : "var(--muted)",
          boxShadow: active ? "0 0 0 1px rgba(79,143,220,.18) inset" : "none",
        }}
      >
        {text}
      </button>
    );
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Player(s) to Scout"
      onMouseDown={e => e.target === e.currentTarget && !busy && onClose()}
      className="dialog-backdrop"
    >
      <div onMouseDown={e => e.stopPropagation()} className="dialog-panel">
        <div className="page-head">
          <div>
            <div className="ey">Scouting Tools</div>
            <h2>Add Player(s) to Scout</h2>
            <p className="muted">
              Build your list, run duplicate and school checks, then confirm before anything is saved.
            </p>
          </div>
          <button className="small ghost" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>
        {done ? (
          <div>
            <div className="notice">
              <b>Add Player complete.</b> {totals.added} new added
              {totals.existing ? ", " + totals.existing + " existing confirmed/updated" : ""}.
              {totals.failed.length ? " " + totals.failed.length + " failed." : ""}
            </div>
            {totals.failed.map((x, i) => (
              <div className="notice" key={x.name + i}>
                <b>{x.name}:</b> {x.message}
              </div>
            ))}
            <button onClick={onClose}>Done</button>
          </div>
        ) : review ? (
          <div>
            <div className="notice">
              <b>Review list before saving.</b> This screen is validation only — nothing has been saved yet. Uncheck
              anything you do not want to add.
            </div>
            <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
              {review.map((x, i) => (
                <div className="card" key={i + x.player.name} style={{ padding: 14, marginBottom: 0 }}>
                  <div
                    style={{ display: "grid", gridTemplateColumns: "22px minmax(0,1fr)", gap: 12, alignItems: "start" }}
                  >
                    <input
                      type="checkbox"
                      aria-label={"Add " + x.player.name}
                      checked={x.checked}
                      onChange={e =>
                        setReview(v => (v || []).map((z, j) => (j === i ? { ...z, checked: e.target.checked } : z)))
                      }
                      style={{
                        width: 18,
                        height: 18,
                        minWidth: 18,
                        margin: "5px 0 0",
                        padding: 0,
                        accentColor: "var(--action)",
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                        <span className="player-badge" style={schoolStyle(x.player.college)}>
                          {x.player.name}
                        </span>
                        <span className="muted" style={{ fontWeight: 800 }}>
                          {x.player.position} · {x.player.college}
                        </span>
                      </div>
                      {x.issues.length ? (
                        <div style={{ display: "grid", gap: 7, marginTop: 10 }}>
                          {x.issues.map((z, k) => (
                            <div
                              key={k}
                              style={{
                                padding: "9px 11px",
                                border: "1px solid #6e5630",
                                background: "rgba(181,125,36,.09)",
                                borderRadius: 8,
                                lineHeight: 1.4,
                              }}
                            >
                              <div>
                                <b>{label(z.type)}:</b> {z.message}
                              </div>
                              {z.suggestion && (
                                <button
                                  className="small ghost"
                                  style={{ marginTop: 8, width: "auto" }}
                                  onClick={() => useSuggestion(i, z.suggestion!)}
                                >
                                  Use {z.suggestion}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            marginTop: 10,
                            padding: "5px 9px",
                            borderRadius: 999,
                            border: "1px solid rgba(54,211,125,.35)",
                            background: "rgba(54,211,125,.08)",
                            color: "var(--green)",
                            fontWeight: 900,
                            fontSize: 12,
                          }}
                        >
                          ✓ Ready to add
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <button
                className="ghost"
                disabled={busy}
                onClick={() => {
                  setQueue((review || []).map(x => x.player));
                  setReview(null);
                  setMsg("Players returned to the list.");
                }}
              >
                Back to List
              </button>
              <button disabled={busy || !review.some(x => x.checked)} onClick={addChecked}>
                {busy ? "Adding..." : "Confirm & Add (" + review.filter(x => x.checked).length + ")"}
              </button>
            </div>
            {msg && (
              <div className="notice" style={{ marginTop: 10 }}>
                {msg}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div
              style={{
                display: "flex",
                gap: 6,
                marginBottom: 18,
                padding: 5,
                background: "var(--panel)",
                border: "1px solid var(--line)",
                borderRadius: 12,
              }}
            >
              {tabButton("single", "New Player")}
              {tabButton("position", "Bulk · Same Position")}
              {tabButton("college", "Bulk · Same College")}
            </div>
            {tab === "single" && (
              <div className="grid">
                <label>
                  Player Name
                  <input value={name} onChange={e => setName(e.target.value)} placeholder="Player name" />
                </label>
                <label>
                  College
                  <input value={college} onChange={e => setCollege(e.target.value)} placeholder="College" />
                </label>
                <label>
                  Position
                  <select value={position} onChange={e => setPosition(e.target.value as Position)}>
                    {POSITIONS.map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  All-Star Game
                  <select value={allStar} onChange={e => setAllStar(e.target.value as AllStarGame)}>
                    {ALL_STAR_GAMES.map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <button type="button" onClick={addSingle}>
                  + Add to Queue
                </button>
              </div>
            )}
            {tab === "position" && (
              <div>
                <div className="grid">
                  <label>
                    Position
                    <select value={bulkPos} onChange={e => setBulkPos(e.target.value as Position)}>
                      {POSITIONS.map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    All-Star Game
                    <select value={bulkPosGame} onChange={e => setBulkPosGame(e.target.value as AllStarGame)}>
                      {ALL_STAR_GAMES.map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  Players - Name, College
                  <textarea
                    rows={7}
                    value={bulkPosText}
                    onChange={e => setBulkPosText(e.target.value)}
                    placeholder={"Player One, Texas\nPlayer Two, Oregon"}
                  />
                </label>
                <button type="button" onClick={addPositionGroup}>
                  + Add Group to Queue
                </button>
              </div>
            )}
            {tab === "college" && (
              <div>
                <div className="grid">
                  <label>
                    College
                    <input value={bulkCollege} onChange={e => setBulkCollege(e.target.value)} placeholder="College" />
                  </label>
                  <label>
                    All-Star Game
                    <select value={bulkCollegeGame} onChange={e => setBulkCollegeGame(e.target.value as AllStarGame)}>
                      {ALL_STAR_GAMES.map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  Players - Name, Position
                  <textarea
                    rows={7}
                    value={bulkCollegeText}
                    onChange={e => setBulkCollegeText(e.target.value)}
                    placeholder={"Player One, QB\nPlayer Two, WR"}
                  />
                </label>
                <button type="button" onClick={addCollegeGroup}>
                  + Add Group to Queue
                </button>
              </div>
            )}
            <hr style={{ margin: "20px 0" }} />
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <h3>Queue ({queue.length})</h3>
              {queue.length > 0 && (
                <button className="small ghost" onClick={() => setQueue([])}>
                  Clear
                </button>
              )}
            </div>
            {queue.length ? (
              queue.map((p, i) => (
                <div
                  key={i + p.name}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "9px 0",
                    borderBottom: "1px solid var(--line)",
                  }}
                >
                  <span>
                    <span className="player-badge" style={schoolStyle(p.college)}>
                      {p.name}
                    </span>{" "}
                    <span className="muted">
                      {p.college} / {p.position}
                      {p.allStarGame && p.allStarGame !== "None" ? " / " + p.allStarGame : ""}
                    </span>
                  </span>
                  <button className="small ghost" onClick={() => setQueue(q => q.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                </div>
              ))
            ) : (
              <div className="muted">No players queued yet.</div>
            )}
            {msg && (
              <div className="notice" style={{ marginTop: 10 }}>
                {msg}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 16 }}>
              <button className="ghost" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button disabled={busy || !queue.length} onClick={submit}>
                {busy ? "Checking..." : "Add All to List"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
