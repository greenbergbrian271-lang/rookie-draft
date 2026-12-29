"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, CheckCircle2, ArrowUpRight } from "lucide-react";
import { addPlayersToScouting, matchNotePlayers, parseGameNotePlayers } from "@/lib/scouting-watch";
import { useDraftClassState } from "@/lib/use-draft-class";
export default function Page() {
  const router = useRouter(),
    { draftClass, isLocked: historical } = useDraftClassState();
  const [search, setSearch] = useState(""),
    [searchOpen, setSearchOpen] = useState(false),
    [selectedSearch, setSelectedSearch] = useState<any>(null),
    [searchData, setSearchData] = useState<{ players: any[]; colleges: any[] }>({ players: [], colleges: [] }),
    [rows, setRows] = useState<any[]>([]),
    [open, setOpen] = useState<Record<string, boolean>>({}),
    [gradeOnly, setGradeOnly] = useState(false),
    [events, setEvents] = useState<any[]>([]),
    [unwatched, setUnwatched] = useState<
      Record<string, { tone: "ok" | "warn" | "error"; title: string; lines: string[] }>
    >({}),
    [unwatchedBusy, setUnwatchedBusy] = useState<string | null>(null),
    [draftNotes, setDraftNotes] = useState<Record<string, string>>({}),
    [saveState, setSaveState] = useState<Record<string, "idle" | "dirty" | "saving" | "saved" | "error">>({}),
    [loading, setLoading] = useState(true),
    file = useRef<HTMLInputElement>(null),
    saves = useRef<
      Record<
        string,
        { timer: ReturnType<typeof setTimeout> | null; inFlight: boolean; pending: string | null; lastSaved: string }
      >
    >({});
  const load = () => {
    setLoading(true);
    return fetch("/api/game-notes?draftClass=" + draftClass, { cache: "no-store" })
      .then(r => r.json())
      .then(async x => {
        if (Array.isArray(x)) {
          setRows(x.map((r: any) => ({ ...r, notes: fixNewlines(r.notes) })));
          setDraftNotes(Object.fromEntries(x.map((r: any) => [String(r.id), fixNewlines(r.notes)])));
          for (const r of x)
            saves.current[String(r.id)] = {
              timer: null,
              inFlight: false,
              pending: null,
              lastSaved: String(r.notes || ""),
            };
          setOpen(o => (Object.keys(o).length ? o : Object.fromEntries(x.map((r: any, i: number) => [r.id, i === 0]))));
          const dates = Array.from(
              new Set(
                x
                  .map((r: any) => {
                    const d = new Date(r.kickoff);
                    return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10).replace(/-/g, "");
                  })
                  .filter(Boolean),
              ),
            ).slice(0, 20),
            ids = Array.from(
              new Set(x.map((r: any) => String(r.espn_event_id || "")).filter((id: string) => /^[0-9]+$/.test(id))),
            ).slice(0, 40);
          if (dates.length) {
            const metadata = await fetch("/api/college-football?dates=" + dates.join(",") + "&ids=" + ids.join(","), {
              cache: "no-store",
            })
              .then(r => r.json())
              .catch(() => ({}));
            setEvents(Array.isArray(metadata.events) ? metadata.events : []);
          } else setEvents([]);
        } else {
          setRows([]);
          setEvents([]);
        }
      })
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    void load();
  }, [draftClass]);
  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/players", { cache: "no-store" }).then(r => r.json()),
      fetch("/api/college-stats", { cache: "no-store" }).then(r => r.json()),
    ])
      .then(([p, c]) => {
        if (active) setSearchData({ players: Array.isArray(p) ? p : [], colleges: Array.isArray(c) ? c : [] });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const searchTerm = search.trim().toLowerCase(),
    searchResults = useMemo(() => {
      if (searchTerm.length < 2) return { players: [], colleges: [] };
      return {
        players: searchData.players
          .filter(
            p =>
              String(p.name || "")
                .toLowerCase()
                .includes(searchTerm) ||
              String(p.college || "")
                .toLowerCase()
                .includes(searchTerm),
          )
          .slice(0, 6),
        colleges: searchData.colleges
          .filter(c =>
            String(c.team || "")
              .toLowerCase()
              .includes(searchTerm),
          )
          .slice(0, 6),
      };
    }, [searchTerm, searchData]);
  useEffect(
    () => () => {
      for (const s of Object.values(saves.current)) if (s.timer) clearTimeout(s.timer);
    },
    [],
  );
  useEffect(() => {
    const before = () => {
      if (historical) return;
      for (const [id, s] of Object.entries(saves.current))
        if (s.pending != null && s.pending !== s.lastSaved)
          fetch("/api/game-notes", {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: Number(id), notes: s.pending }),
            keepalive: true,
          }).catch(() => {});
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [historical]);
  const fixNewlines = (t: any) => {
    const v = String(t || "");
    return v.includes("\\n") && !v.includes("\n") ? v.replace(/\\n/g, "\n") : v;
  };
  function noteEmit(el: HTMLTextAreaElement) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function formatLines(el: HTMLTextAreaElement, kind: string) {
    const v = el.value,
      s = el.selectionStart,
      e = el.selectionEnd,
      ls = v.slice(0, s).lastIndexOf("\n") + 1;
    let le = v.indexOf("\n", e > s && v[e - 1] === "\n" ? e - 1 : e);
    if (le < 0) le = v.length;
    const lines = v.slice(ls, le).split("\n"),
      marker: string = ({ bullet: "•", sub: "◦", key: "▪" } as any)[kind] || "",
      parse = (l: string) => {
        const m = l.match(/^(\s*)(?:([•◦▪‣])\s+)?(.*)$/) || [];
        return { indent: m[1] || "", mark: m[2] || "", text: m[3] || "" };
      };
    let out: string[];
    if (kind === "indent") out = lines.map(l => (l.trim() ? "  " + l : l));
    else if (kind === "outdent") out = lines.map(l => l.replace(/^( {1,2}|\t)/, ""));
    else if (kind === "heading") out = lines.map(l => parse(l).text);
    else {
      const on =
        lines.filter(l => l.trim()).length > 0 && lines.filter(l => l.trim()).every(l => parse(l).mark === marker);
      out = lines.map(l => {
        if (!l.trim() && lines.length > 1) return l;
        const p = parse(l);
        return on ? p.text : (kind === "bullet" ? "" : "  ") + marker + " " + p.text;
      });
    }
    el.setRangeText(out.join("\n"), ls, le, lines.length > 1 ? "select" : "end");
    noteEmit(el);
  }
  function formatNote(id: string, kind: string) {
    const el = document.getElementById("game-note-" + id) as HTMLTextAreaElement | null;
    if (!el) return;
    el.focus();
    if (kind === "bold") wrapSel(el, "**", "**");
    else if (kind === "italic") wrapSel(el, "_", "_");
    else if (kind === "mark") wrapSel(el, "==", "==");
    else formatLines(el, kind);
  }
  function wrapSel(el: HTMLTextAreaElement, open: string, close: string) {
    const v = el.value,
      s = el.selectionStart,
      e = el.selectionEnd,
      sel = v.slice(s, e),
      wrapped = (t: string) => t.length > open.length + close.length && t.startsWith(open) && t.endsWith(close);
    if (sel.includes("\n")) {
      const ls = sel.split("\n"),
        ne = ls.filter(l => l.trim()),
        on =
          ne.length > 0 &&
          ne.every(l => {
            const pre = (l.match(/^\s*[•◦▪‣]\s+/) || [""])[0];
            return wrapped(l.slice(pre.length));
          });
      el.setRangeText(
        ls
          .map(l => {
            if (!l.trim()) return l;
            const pre = (l.match(/^\s*[•◦▪‣]\s+/) || [""])[0],
              body = l.slice(pre.length);
            return pre + (on ? body.slice(open.length, body.length - close.length) : open + body + close);
          })
          .join("\n"),
        s,
        e,
        "select",
      );
    } else if (wrapped(sel)) {
      el.setRangeText(sel.slice(open.length, sel.length - close.length), s, e, "select");
    } else if (s >= open.length && v.slice(s - open.length, s) === open && v.slice(e, e + close.length) === close) {
      el.setRangeText(sel, s - open.length, e + close.length, "select");
    } else if (s === e) {
      el.setRangeText(open + close, s, e, "end");
      el.setSelectionRange(s + open.length, s + open.length);
    } else {
      el.setRangeText(open + sel + close, s, e, "end");
      el.setSelectionRange(s + open.length, e + open.length);
    }
    noteEmit(el);
  }
  function renderInline(t: string, k: string): any[] {
    const out: any[] = [],
      re = /(\*\*[^*\n]+?\*\*|==[^=\n]+?==|_[^_\n]+?_)/g;
    let last = 0,
      m: RegExpExecArray | null,
      i = 0;
    while ((m = re.exec(t))) {
      if (m.index > last) out.push(t.slice(last, m.index));
      const tok = m[0],
        n = tok[0] === "_" ? 1 : 2,
        cls = tok[0] === "_" ? "nt-i" : tok[0] === "*" ? "nt-b" : "nt-h";
      out.push(
        <span key={k + i} className={cls}>
          <span className="nt-m">{tok.slice(0, n)}</span>
          {renderInline(tok.slice(n, tok.length - n), k + i + "-")}
          <span className="nt-m">{tok.slice(tok.length - n)}</span>
        </span>,
      );
      i++;
      last = m.index + tok.length;
    }
    if (last < t.length) out.push(t.slice(last));
    return out;
  }
  function noteKey(e: any) {
    const el = e.currentTarget as HTMLTextAreaElement;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      const key = String(e.key).toLowerCase();
      if (key === "b") {
        e.preventDefault();
        wrapSel(el, "**", "**");
        return;
      }
      if (key === "i") {
        e.preventDefault();
        wrapSel(el, "_", "_");
        return;
      }
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const before = el.value.slice(0, el.selectionStart),
        line = before.slice(before.lastIndexOf("\n") + 1);
      if (e.shiftKey) formatLines(el, "outdent");
      else if (el.selectionStart !== el.selectionEnd || /^\s*[•◦▪‣]/.test(line)) formatLines(el, "indent");
      else {
        el.setRangeText("  ", el.selectionStart, el.selectionEnd, "end");
        noteEmit(el);
      }
      return;
    }
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent?.isComposing) return;
    const start = el.selectionStart,
      end = el.selectionEnd,
      before = el.value.slice(0, start),
      ls = before.lastIndexOf("\n") + 1,
      m = before.slice(ls).match(/^(\s*)([•◦▪‣])\s?(.*)$/);
    if (!m) return;
    e.preventDefault();
    if (!m[3].trim() && start === end) {
      el.setRangeText("", ls, start, "end");
      noteEmit(el);
      return;
    }
    el.setRangeText("\n" + m[1] + m[2] + " ", start, end, "end");
    noteEmit(el);
  }
  function queueSave(x: any, value: string) {
    if (historical) return;
    const id = String(x.id);
    setDraftNotes(v => ({ ...v, [id]: value }));
    setRows(rs => rs.map(r => (r.id === x.id ? { ...r, notes: value } : r)));
    const slot = saves.current[id] || { timer: null, inFlight: false, pending: null, lastSaved: String(x.notes || "") };
    slot.pending = value;
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = setTimeout(() => void flushSave(id), 700);
    saves.current[id] = slot;
    setSaveState(v => ({ ...v, [id]: "dirty" }));
  }
  async function flushSave(id: string) {
    if (historical) return;
    const slot = saves.current[id];
    if (!slot || slot.inFlight) return;
    if (slot.timer) {
      clearTimeout(slot.timer);
      slot.timer = null;
    }
    if (slot.pending == null || slot.pending === slot.lastSaved) {
      setSaveState(v => ({ ...v, [id]: "saved" }));
      return;
    }
    const value = slot.pending;
    slot.pending = null;
    slot.inFlight = true;
    let failed = false;
    setSaveState(v => ({ ...v, [id]: "saving" }));
    try {
      const r = await fetch("/api/game-notes", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: Number(id), notes: value }),
      });
      if (!r.ok) throw new Error("Save failed");
      slot.lastSaved = value;
      setSaveState(v => ({ ...v, [id]: "saved" }));
    } catch {
      failed = true;
      slot.pending = value;
      setSaveState(v => ({ ...v, [id]: "error" }));
    } finally {
      slot.inFlight = false;
      if (!failed && slot.pending != null && slot.pending !== slot.lastSaved)
        slot.timer = setTimeout(() => void flushSave(id), 150);
    }
  }
  async function updateStatus(x: any, status: "IN_PROGRESS" | "NEED_TO_GRADE" | "COMPLETED") {
    if (historical) return;
    const needToGrade = status === "NEED_TO_GRADE";
    setRows(rs => rs.map(r => (r.id === x.id ? { ...r, game_status: status, need_to_grade: needToGrade } : r)));
    const r = await fetch("/api/game-notes", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: x.id, gameStatus: status, needToGrade }),
    });
    if (!r.ok) {
      await load();
      alert("Could not update game status. Please try again.");
    }
  }
  async function grade(x: any, v: boolean) {
    await updateStatus(x, v ? "NEED_TO_GRADE" : "COMPLETED");
  }
  async function finishGame(x: any) {
    if (historical) return;
    await updateStatus(x, "NEED_TO_GRADE");
    const d = new Date(x.kickoff),
      date = Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10).replace(/-/g, "");
    if (date) {
      const fresh = await fetch(
        "/api/college-football?dates=" + date + "&ids=" + encodeURIComponent(String(x.espn_event_id)) + "&fresh=1",
        { cache: "no-store" },
      )
        .then(r => r.json())
        .catch(() => null);
      if (Array.isArray(fresh?.events))
        setEvents(old => [...old.filter(e => String(e.id) !== String(x.espn_event_id)), ...fresh.events]);
    }
  }
  async function addUnwatched(x: any) {
    if (historical || unwatchedBusy) return;
    const id = String(x.id),
      show = (r: { tone: "ok" | "warn" | "error"; title: string; lines: string[] }) =>
        setUnwatched(v => ({ ...v, [id]: r }));
    setUnwatchedBusy(id);
    setUnwatched(v => {
      const n = { ...v };
      delete n[id];
      return n;
    });
    try {
      const res = await fetch("/api/players", { cache: "no-store" });
      const ps = await res.json();
      if (!res.ok || !Array.isArray(ps)) throw new Error("Could not load the player database.");
      // Use the note exactly as it is on screen (including edits that have not finished autosaving).
      const listed = parseGameNotePlayers(String(draftNotes[id] ?? x.notes ?? ""));
      if (!listed.length) {
        show({
          tone: "warn",
          title: "No players found in this note",
          lines: ["Player lines need to look like “• WR Player Name” (a jersey number before the position is fine)."],
        });
        return;
      }
      const m = matchNotePlayers(listed, ps, draftClass),
        names = (list: any[]) => list.map(p => p.name + " (" + p.position + ")").join(", "),
        lines: string[] = [];
      const { added, failed, locked } = m.toAdd.length
        ? await addPlayersToScouting(m.toAdd)
        : { added: [] as any[], failed: [] as { name: string; message: string }[], locked: false };
      if (locked) {
        show({
          tone: "error",
          title: "Admin is locked",
          lines: ["Nothing was added. " + failed[0].message, "Would have added: " + names(m.toAdd)],
        });
        return;
      }
      if (added.length) {
        const ids = new Set(added.map((p: any) => String(p.id)));
        setSearchData(d => ({
          ...d,
          players: d.players.map((p: any) => (ids.has(String(p.id)) ? { ...p, scouting_status: "WATCHED" } : p)),
        }));
      }
      if (added.length) lines.push("Added to scouting: " + names(added));
      if (failed.length) lines.push("Could not add " + failed.map(f => f.name).join(", ") + ": " + failed[0].message);
      if (m.hasProfile.length)
        lines.push(
          "Already have an active profile (" + m.hasProfile.length + "): " + m.hasProfile.map(p => p.name).join(", "),
        );
      if (m.onMaybe.length) lines.push("Left alone, on the Maybe list: " + m.onMaybe.map(p => p.name).join(", "));
      if (m.finished.length)
        lines.push("Left alone, scouting marked finished: " + m.finished.map(p => p.name).join(", "));
      if (m.notFound.length)
        lines.push(
          "Not in Players to Scout yet (add them with Add Player first): " + m.notFound.map(p => p.name).join(", "),
        );
      if (!added.length && !failed.length && !m.notFound.length && !m.onMaybe.length && !m.finished.length)
        show({ tone: "ok", title: "Every player in this game already has an active profile", lines });
      else
        show({
          tone: failed.length
            ? "error"
            : (m.notFound.length || m.onMaybe.length || m.finished.length) && !added.length
              ? "warn"
              : "ok",
          title: added.length
            ? added.length + " player" + (added.length === 1 ? "" : "s") + " added to scouting"
            : "No players were added",
          lines,
        });
    } catch (e: any) {
      show({
        tone: "error",
        title: "Add Unwatched Players failed",
        lines: [e?.message || "Something went wrong. Please try again."],
      });
    } finally {
      setUnwatchedBusy(null);
    }
  }
  function unwatchedPanel(x: any) {
    const r = unwatched[String(x.id)];
    if (!r) return null;
    return (
      <div className={"notice " + (r.tone === "ok" ? "success-note" : "")} role="status" style={{ marginTop: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
          <strong>{r.title}</strong>
          <button
            className="small ghost"
            onClick={() =>
              setUnwatched(v => {
                const n = { ...v };
                delete n[String(x.id)];
                return n;
              })
            }
          >
            Dismiss
          </button>
        </div>
        {r.lines.map((l, i) => (
          <div key={i} style={{ marginTop: 4 }}>
            {l}
          </div>
        ))}
      </div>
    );
  }
  async function remove(x: any) {
    if (historical) return;
    if (!confirm("Delete this game note? This cannot be undone.")) return;
    const r = await fetch("/api/game-notes", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: x.id }),
    });
    if (r.ok) setRows(rs => rs.filter(n => n.id !== x.id));
  }
  async function importOld(e: any) {
    if (historical) return;
    const fs = Array.from(e.target.files || []) as File[];
    for (const f of fs) {
      const notes = await f.text(),
        name = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
      await fetch("/api/game-notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: "import-" + Date.now() + "-" + Math.random().toString(36).slice(2),
          kickoff: new Date().toISOString(),
          homeTeam: "Imported",
          awayTeam: "Imported",
          title: name,
          notes,
          draftClass,
        }),
      });
    }
    e.target.value = "";
    await load();
  }
  const teamKey = (s: any) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const KNOWN_GAME_META: Record<string, any> = {
    "401856809": {
      awayRank: 2,
      homeRank: 8,
      awayScore: 24,
      homeScore: 28,
      pffWeek: 7,
      awaySlug: "notre-dame-fighting-irish",
      espnUrl: "https://www.espn.com/college-football/game/_/gameId/401856809/notre-dame-byu",
    },
    "401856719": {
      awayRank: null,
      homeRank: 1,
      awayScore: 27,
      homeScore: 24,
      pffWeek: 7,
      awaySlug: "auburn-tigers",
      espnUrl: "https://www.espn.com/college-football/game/_/gameId/401856719/auburn-georgia",
    },
    "401858488": {
      awayRank: 4,
      homeRank: 5,
      awayScore: 19,
      homeScore: 15,
      pffWeek: 7,
      awaySlug: "ohio-state-buckeyes",
      espnUrl: "https://www.espn.com/college-football/game/_/gameId/401858488/ohio-state-indiana",
    },
    "401856716": {
      awayRank: null,
      homeRank: 14,
      awayScore: 6,
      homeScore: 27,
      pffWeek: 6,
      awaySlug: "texas-am-aggies",
      espnUrl: "https://www.espn.com/college-football/game/_/gameId/401856716/texas-am-missouri",
    },
    "401856717": {
      awayRank: 1,
      homeRank: null,
      awayScore: 24,
      homeScore: 27,
      pffWeek: 6,
      awaySlug: "texas-longhorns",
      espnUrl: "https://www.espn.com/college-football/game/_/gameId/401856717/texas-oklahoma",
    },
  };
  const PFF_TEAM_SLUGS: Record<string, string> = {
    notredamefightingirish: "notre-dame-fighting-irish",
    texasamaggies: "texas-am-aggies",
    texaslonghorns: "texas-longhorns",
    auburntigers: "auburn-tigers",
    ohiostatebuckeyes: "ohio-state-buckeyes",
  };
  const pffSlugify = (s: any) =>
    String(s || "")
      .toLowerCase()
      .replace(/&/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  function eventFor(x: any) {
    return events.find((e: any) => String(e.id) === String(x.espn_event_id)) || null;
  }
  function titleParts(x: any) {
    const clean = String(x.title || "").replace(/\s*-\s*[A-Z][a-z]+\s+\d{1,2},\s+\d{4}$/, ""),
      parts = clean.split(/\s+vs\s+/i);
    return parts.length === 2 ? parts : [x.away_team || "", x.home_team || ""];
  }
  function teamBits(x: any, name: string, index: number) {
    const event = eventFor(x),
      meta = KNOWN_GAME_META[String(x.espn_event_id || "")];
    const comp = event?.competitions?.[0]?.competitors?.find((z: any) =>
      [z.team?.displayName, z.team?.location, z.team?.shortDisplayName, z.team?.name, z.team?.abbreviation].some(
        (n: any) => teamKey(n) === teamKey(name) || (teamKey(n) && teamKey(name).includes(teamKey(n))),
      ),
    );
    const saved = x.matchup_snapshot?.teams?.find((t: any) =>
      [t.name, t.location, t.displayName].some(
        (n: any) => teamKey(n) === teamKey(name) || (teamKey(n) && teamKey(name).includes(teamKey(n))),
      ),
    );
    const rawRank = comp?.curatedRank?.current ?? comp?.curatedRank?.rank ?? comp?.rank,
      eventRankKnown = rawRank != null,
      eventRank = rawRank == null ? null : Number(rawRank);
    const savedRank = saved?.rank == null ? null : Number(saved.rank),
      fallbackRank = meta ? (index === 0 ? meta.awayRank : meta.homeRank) : null;
    const rank = eventRankKnown
      ? Number.isFinite(eventRank) && eventRank! > 0 && eventRank! <= 25
        ? eventRank
        : null
      : savedRank != null && Number.isFinite(savedRank) && savedRank > 0
        ? savedRank
        : fallbackRank;
    const rankKnown = eventRankKnown || saved?.rankKnown === true || saved?.rank != null || !!meta;
    const logo = saved?.logo || comp?.team?.logo || comp?.team?.logos?.[0]?.href || "";
    const slug =
      saved?.slug ||
      comp?.team?.slug ||
      (index === 0 ? meta?.awaySlug : "") ||
      PFF_TEAM_SLUGS[teamKey(name)] ||
      pffSlugify(name);
    return { logo, rank, rankKnown, slug };
  }
  function matchup(x: any) {
    const [a, b] = titleParts(x),
      result = gameResult(x),
      away = teamBits(x, a, 0),
      home = teamBits(x, b, 1),
      pff = (name: string, index: number, t: any) => {
        const url = pffTeamUrl(x, name, index, t);
        return url ? (
          <a
            className="game-note-pff-team"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={"Open " + name + " PFF offense page"}
            title={name + " PFF offense"}
            onClick={(e: any) => e.stopPropagation()}
          >
            <ArrowUpRight size={15} strokeWidth={2.5} />
          </a>
        ) : null;
      };
    return (
      <>
        <span className="game-note-team game-note-away">
          {away.logo && <img className="game-note-school-logo" src={away.logo} alt="" loading="lazy" />}
          {away.rankKnown && <sup title="AP Top 25 ranking at kickoff">{away.rank ? "#" + away.rank : "NR"}</sup>}
          <span>{a}</span>
          {result && <b className="game-note-team-score">{result.awayScore}</b>}
          {pff(a, 0, away)}
        </span>
        <em className="game-note-vs">vs</em>
        <span className="game-note-team game-note-home">
          {result && <b className="game-note-team-score">{result.homeScore}</b>}
          {home.rankKnown && <sup title="AP Top 25 ranking at kickoff">{home.rank ? "#" + home.rank : "NR"}</sup>}
          <span>{b}</span>
          {home.logo && <img className="game-note-school-logo" src={home.logo} alt="" loading="lazy" />}
          {pff(b, 1, home)}
        </span>
        <span className="game-note-date">
          · {new Date(x.kickoff).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })}
        </span>
      </>
    );
  }
  function gameResult(x: any) {
    if (!["NEED_TO_GRADE", "COMPLETED"].includes(String(x.game_status || "COMPLETED"))) return null;
    const event = eventFor(x),
      meta = KNOWN_GAME_META[String(x.espn_event_id || "")],
      competitors = event?.competitions?.[0]?.competitors || [];
    const away = competitors.find((c: any) => c.homeAway === "away"),
      home = competitors.find((c: any) => c.homeAway === "home");
    const status = event?.status?.type || event?.competitions?.[0]?.status?.type || {};
    const complete =
      !!status.completed ||
      String(status.state || "").toLowerCase() === "post" ||
      /final/i.test(String(status.name || "")) ||
      !!meta;
    const awayScore = away?.score == null ? meta?.awayScore : Number(away.score),
      homeScore = home?.score == null ? meta?.homeScore : Number(home.score);
    if (
      !complete ||
      awayScore == null ||
      homeScore == null ||
      !Number.isFinite(Number(awayScore)) ||
      !Number.isFinite(Number(homeScore))
    )
      return null;
    return { awayScore: Number(awayScore), homeScore: Number(homeScore) };
  }
  function espnBoxUrl(x: any) {
    if (!gameResult(x)) return "";
    const id = String(x.espn_event_id || ""),
      meta = KNOWN_GAME_META[id];
    return meta?.espnUrl || (id ? "https://www.espn.com/college-football/game/_/gameId/" + encodeURIComponent(id) : "");
  }
  function pffWeekFromKickoff(kickoff: any) {
    const d = new Date(kickoff);
    if (Number.isNaN(d.getTime())) return 0;
    const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    return Math.max(1, Math.floor((day - Date.UTC(d.getUTCFullYear(), 7, 29)) / 604800000));
  }
  function pffTeamUrl(x: any, name: string, index: number, team?: any) {
    if (!gameResult(x)) return "";
    const id = String(x.espn_event_id || ""),
      meta = KNOWN_GAME_META[id],
      event = eventFor(x),
      week = Number(event?.week?.number || meta?.pffWeek || pffWeekFromKickoff(x.kickoff));
    const slug = team?.slug || PFF_TEAM_SLUGS[teamKey(name)] || pffSlugify(name),
      season = new Date(x.kickoff).getUTCFullYear();
    return week && slug && Number.isFinite(season)
      ? "https://premium.pff.com/ncaa/games/" + season + "/" + week + "/" + slug + "/offense"
      : "";
  }
  function gameResources(x: any) {
    const result = gameResult(x);
    if (!result) return null;
    const espn = espnBoxUrl(x);
    return (
      <span className="game-note-meta">
        {espn && (
          <a
            className="game-note-brand-link"
            href={espn}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open ESPN box score"
            title="ESPN box score"
            onClick={(e: any) => e.stopPropagation()}
          >
            <img src="https://www.espn.com/favicon.ico" alt="ESPN" />
          </a>
        )}
      </span>
    );
  }
  const searchMatch = (x: any) => {
    if (!selectedSearch) return false;
    const names = titleParts(x).map((n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const target = String(selectedSearch.type === "college" ? selectedSearch.value : selectedSearch.college || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
    return !!target && names.some((n: string) => n === target || n.includes(target) || target.includes(n));
  };
  const visible = rows
      .filter(x => !gradeOnly || x.need_to_grade)
      .sort((a, b) => new Date(b.kickoff).getTime() - new Date(a.kickoff).getTime()),
    inProgress = visible.filter(x => (x.game_status || "COMPLETED") === "IN_PROGRESS"),
    needGrade = visible.filter(
      x => (x.game_status || (x.need_to_grade ? "NEED_TO_GRADE" : "COMPLETED")) === "NEED_TO_GRADE",
    ),
    completed = visible.filter(x => (x.game_status || "COMPLETED") === "COMPLETED");
  const section = (title: string, items: any[], status: "in-progress" | "need-grade" | "completed") => (
    <section className="game-note-section">
      <h2 className={"game-note-section-title game-note-status-" + status}>
        <span>{title}</span>
        <span className="game-note-status-count">{items.length}</span>
      </h2>
      <div className="game-note-archive">
        {items.map(x => (
          <article
            className={
              "game-note-row " +
              (open[x.id] ? "is-open" : "") +
              (selectedSearch ? (searchMatch(x) ? " is-search-match" : " is-search-dimmed") : "")
            }
            key={x.id}
          >
            <div className="game-note-row-head" onClick={() => setOpen(o => ({ ...o, [x.id]: !o[x.id] }))}>
              <div className="game-note-row-copy">
                <strong className="game-note-matchup">{matchup(x)}</strong>
                {gameResources(x)}
              </div>
              <div className="game-note-row-actions">
                <label
                  className="game-note-grade-toggle"
                  title={x.need_to_grade ? "Marked as needing a grade" : "Mark as needing a grade"}
                  aria-label={x.need_to_grade ? "Marked as needing a grade" : "Mark as needing a grade"}
                  onClick={e => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={!!x.need_to_grade}
                    disabled={historical}
                    onChange={e => grade(x, e.target.checked)}
                  />
                  <CheckCircle2 size={19} aria-hidden="true" />
                </label>
                <span className="game-note-chevron">{open[x.id] ? "▾" : "›"}</span>
              </div>
            </div>
            {open[x.id] && (
              <div className="game-note-editor">
                {!historical && (
                  <div className="game-note-toolbar" role="toolbar" aria-label="Note formatting">
                    {(
                      [
                        ["bold", <b>B</b>],
                        ["italic", <i>I</i>],
                        ["mark", <span className="nt-h">H</span>],
                        ["heading", "Heading"],
                        ["bullet", "• Bullet"],
                        ["sub", "◦ Sub-note"],
                        ["key", "▪ Key point"],
                        ["indent", "Indent →"],
                        ["outdent", "← Outdent"],
                      ] as const
                    ).map(([k, l]) => (
                      <button
                        type="button"
                        className={"small ghost" + (["bold", "italic", "mark"].includes(k) ? " game-note-fmt" : "")}
                        title={
                          k === "bold"
                            ? "Bold (Ctrl/Cmd+B)"
                            : k === "italic"
                              ? "Italic (Ctrl/Cmd+I)"
                              : k === "mark"
                                ? "Highlight"
                                : undefined
                        }
                        key={k}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => formatNote(String(x.id), k)}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                )}
                <div className="game-note-field">
                  <div className="game-note-mirror" aria-hidden="true">
                    {renderInline(String(draftNotes[String(x.id)] ?? String(x.notes || "")), "n")}
                    {"\n "}
                  </div>
                  <textarea
                    ref={el => {
                      if (el) {
                        el.style.height = "auto";
                        el.style.height = Math.max(420, el.scrollHeight + 2) + "px";
                      }
                    }}
                    id={"game-note-" + x.id}
                    className="game-note-notebook"
                    value={draftNotes[String(x.id)] ?? String(x.notes || "")}
                    readOnly={historical}
                    onKeyDown={historical ? undefined : noteKey}
                    onChange={historical ? undefined : e => queueSave(x, e.target.value)}
                    onBlur={historical ? undefined : () => void flushSave(String(x.id))}
                    spellCheck
                  />
                </div>
                <div className={"game-note-save-state " + (saveState[String(x.id)] || "idle")}>
                  {historical ? (
                    "Read-only archive"
                  ) : saveState[String(x.id)] === "saving" ? (
                    "Saving…"
                  ) : saveState[String(x.id)] === "dirty" ? (
                    "Unsaved changes"
                  ) : saveState[String(x.id)] === "error" ? (
                    <>
                      <span>Save failed.</span>
                      <button className="small ghost" onClick={() => void flushSave(String(x.id))}>
                        Retry
                      </button>
                    </>
                  ) : saveState[String(x.id)] === "saved" ? (
                    "✓ Saved"
                  ) : (
                    "Autosave ready"
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {!historical && (
                    <>
                      {(x.game_status || "COMPLETED") === "IN_PROGRESS" && (
                        <button className="success" onClick={() => void finishGame(x)}>
                          Game Finished
                        </button>
                      )}
                      <button
                        className="ghost"
                        disabled={unwatchedBusy === String(x.id)}
                        onClick={() => void addUnwatched(x)}
                      >
                        {unwatchedBusy === String(x.id) ? "Scanning…" : "Add Unwatched Players"}
                      </button>
                      <button className="ghost" onClick={() => remove(x)}>
                        Delete Note
                      </button>
                    </>
                  )}
                </div>
                {unwatchedPanel(x)}
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Game Notes</h1>
          <p className="muted">
            Notes autosave to the cloud while you type, with a visible save state on every open game.
          </p>
        </div>
        <div>
          <input
            ref={file}
            type="file"
            accept=".txt,.md,text/plain,text/markdown"
            multiple
            hidden
            onChange={importOld}
          />
          <button className="ghost" onClick={() => setGradeOnly(v => !v)}>
            {gradeOnly ? "Show All Games" : "Need to Grade"}
          </button>{" "}
          {!historical && (
            <button className="ghost" onClick={() => file.current?.click()}>
              Import Old Notes
            </button>
          )}
        </div>
      </div>
      <div className="game-notes-search">
        <div className="game-notes-search-input">
          <Search size={18} />
          <input
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={e => {
              if (e.key === "Escape") setSearchOpen(false);
              if (e.key === "Enter") {
                const p = searchResults.players[0],
                  c = searchResults.colleges[0];
                if (p) {
                  setSelectedSearch({ type: "player", value: p.name, college: p.college || "" });
                  setSearch(p.name);
                } else if (c) {
                  setSelectedSearch({ type: "college", value: c.team });
                  setSearch(c.team);
                }
                setSearchOpen(false);
              }
            }}
            placeholder="Search colleges or players to highlight games…"
            aria-label="Search colleges or players to highlight games"
          />
          {search && (
            <button
              type="button"
              className="game-notes-search-clear"
              onClick={() => {
                setSearch("");
                setSelectedSearch(null);
                setSearchOpen(false);
              }}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
        {selectedSearch && (
          <div className="game-notes-search-active">
            Highlighting games for <strong>{selectedSearch.value}</strong>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedSearch(null);
              }}
            >
              Clear
            </button>
          </div>
        )}
        {searchOpen && searchTerm.length >= 2 && (
          <div className="game-notes-search-results">
            {searchResults.players.length > 0 && (
              <>
                <div className="game-notes-search-heading">Players</div>
                {searchResults.players.map((p: any) => (
                  <button
                    key={"p" + p.id}
                    type="button"
                    onClick={() => {
                      setSelectedSearch({ type: "player", value: p.name, college: p.college || "" });
                      setSearch(p.name);
                      setSearchOpen(false);
                    }}
                  >
                    <span>{p.name}</span>
                    <small>
                      {p.position || "Player"}
                      {p.college ? " · " + p.college : ""}
                    </small>
                  </button>
                ))}
              </>
            )}
            {searchResults.colleges.length > 0 && (
              <>
                <div className="game-notes-search-heading">Colleges</div>
                {searchResults.colleges.map((c: any) => (
                  <button
                    key={"c" + c.team}
                    type="button"
                    onClick={() => {
                      setSelectedSearch({ type: "college", value: c.team });
                      setSearch(c.team);
                      setSearchOpen(false);
                    }}
                  >
                    <span>{c.team}</span>
                    <small>{c.subdivision || "College"}</small>
                  </button>
                ))}
              </>
            )}
            {!searchResults.players.length && !searchResults.colleges.length && (
              <div className="game-notes-search-empty">No matching colleges or players found.</div>
            )}
          </div>
        )}
      </div>
      <div className="game-notes-list">
        {loading ? (
          <div className="loading-card-grid">
            {Array.from({ length: 4 }, (_, i) => (
              <div className="loading-card wide" key={i}>
                <i />
                <span />
                <span />
              </div>
            ))}
          </div>
        ) : (
          <>
            {section("In Progress", inProgress, "in-progress")}
            {section("Need to Grade", needGrade, "need-grade")}
            {section("Completed", completed, "completed")}
            {!visible.length && (
              <div className="card muted">
                No game notes match this view. Choose Watch Now from a game on the Home page, or import old notes.
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
