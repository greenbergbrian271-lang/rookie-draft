"use client";
// Site-wide player search. Opened by the search button in the top toolbar (which dispatches the
// "player-search:open" window event), by Ctrl/Cmd+K, or by "/" when not typing in a field.
// Lives inside the player-card providers so results can open the college or NFL card directly.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { usePlayerProfile } from "@/components/PlayerProfile";
import { useNflPlayerCard } from "@/components/NflPlayerCard";
import { useDraftClassState } from "@/lib/use-draft-class";

export const PLAYER_SEARCH_EVENT = "player-search:open";
export function openPlayerSearch() {
  window.dispatchEvent(new Event(PLAYER_SEARCH_EVENT));
}

type CollegePlayer = {
  id: number;
  name: string;
  position: string;
  college?: string | null;
  draft_class: number;
  headshot_url?: string | null;
  scouting_status?: string | null;
};
type NflPlayer = {
  id: string;
  name: string;
  position: string;
  team: string | null;
  college: string | null;
  headshot: string;
  headshotFallback: string;
  leagues: string[];
  order: number;
};
type Result =
  { kind: "college"; player: CollegePlayer; score: number } | { kind: "nfl"; player: NflPlayer; score: number };

const norm = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const initials = (name: string) =>
  name
    .split(" ")
    .map(w => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

function matchScore(query: string, name: string, extra = ""): number {
  const n = norm(name);
  if (!query) return 0;
  if (n === query) return 100;
  if (n.startsWith(query)) return 80;
  if (n.split(" ").some(w => w.startsWith(query))) return 65;
  if (n.includes(query)) return 45;
  const parts = query.split(" ");
  if (parts.length > 1 && parts.every(p => n.includes(p))) return 40;
  if (extra && norm(extra).includes(query)) return 20; // college / NFL team
  return 0;
}

/** Player photo: tries each URL in order, then falls back to initials (never an empty box). */
function Photo({ urls, name }: { urls: (string | null | undefined)[]; name: string }) {
  const list = urls.filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
  const [i, setI] = useState(0);
  const key = list.join("|");
  useEffect(() => setI(0), [key]);
  if (i >= list.length) return <span className="gps-photo gps-initials">{initials(name)}</span>;
  return <img className="gps-photo" src={list[i]} alt="" loading="lazy" onError={() => setI(n => n + 1)} />;
}

export default function GlobalPlayerSearch() {
  const { openPlayer } = usePlayerProfile(),
    { openNflPlayer } = useNflPlayerCard(),
    { draftClass, activeDraftClass } = useDraftClassState();
  const [open, setOpen] = useState(false),
    [q, setQ] = useState(""),
    [active, setActive] = useState(0);
  const [college, setCollege] = useState<CollegePlayer[] | null>(null),
    [nfl, setNfl] = useState<NflPlayer[] | null>(null),
    [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null),
    listRef = useRef<HTMLDivElement>(null);
  // college photos found on the fly (the lookup also saves them, so each player is only resolved once)
  const [filled, setFilled] = useState<Record<number, string>>({});
  const tried = useRef<Set<number>>(new Set());

  const show = useCallback(() => {
    setOpen(true);
    setActive(0);
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    setQ("");
  }, []);

  // open from the toolbar button or keyboard shortcuts
  useEffect(() => {
    const onOpen = () => show();
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null,
        typing =
          !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener(PLAYER_SEARCH_EVENT, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(PLAYER_SEARCH_EVENT, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, [show]);

  // load players the first time search opens (college prospects from every class + NFL players on your Sleeper rosters)
  useEffect(() => {
    if (!open) return;
    globalThis.setTimeout(() => inputRef.current?.focus(), 0);
    if (college === null)
      fetch("/api/players", { cache: "no-store" })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(x => setCollege(Array.isArray(x) ? x : []))
        .catch(() => {
          setCollege([]);
          setError("Could not load college players.");
        });
    // every current NFL player at QB/RB/WR/TE, tagged with the leagues where you roster him
    if (nfl === null)
      Promise.all([
        fetch("/api/nfl-players", { cache: "no-store" }).then(r => (r.ok ? r.json() : Promise.reject())),
        fetch("/api/dynasty-rosters", { cache: "no-store" })
          .then(r => (r.ok ? r.json() : { rosters: [] }))
          .catch(() => ({ rosters: [] })),
      ])
        .then(([list, rosters]: [any, any]) => {
          const leaguesById = new Map<string, string[]>(),
            rostered = new Map<string, any>();
          for (const league of Array.isArray(rosters?.rosters) ? rosters.rosters : [])
            for (const p of Array.isArray(league?.players) ? league.players : []) {
              const id = String(p?.playerId || ""),
                label = String(league.label || league.league || "").trim();
              if (!id) continue;
              if (!rostered.has(id)) rostered.set(id, p);
              if (!label) continue;
              const arr = leaguesById.get(id) || [];
              if (!arr.includes(label)) arr.push(label);
              leaguesById.set(id, arr);
            }
          const base: any[] = Array.isArray(list) ? list : [],
            known = new Set(base.map(p => String(p.id)));
          // free agents aren't in the NFL list, but anyone on one of your rosters should still be searchable
          for (const [id, p] of rostered)
            if (!known.has(id) && p?.name) {
              const photo = `https://sleepercdn.com/content/nfl/players/${id}.jpg`;
              base.push({
                id,
                name: p.name,
                position: String(p.position || "").toUpperCase(),
                team: p.team || null,
                college: null,
                headshot: photo,
                headshotFallback: photo,
              });
            }
          setNfl(base.map((p: any, order: number) => ({ ...p, leagues: leaguesById.get(String(p.id)) || [], order })));
        })
        .catch(() => {
          setNfl([]);
          setError("Could not load NFL players.");
        });
  }, [open, college, nfl]);

  // lock page scroll behind the sheet
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const results = useMemo<Result[]>(() => {
    const query = norm(q);
    if (query.length < 2) return [];
    const out: Result[] = [];
    // an NFL player with a college profile shows once, as NFL (the NFL card toggles to the college card)
    const nflKeys = new Set((nfl || []).map(p => norm(p.name) + "|" + p.position));
    for (const p of college || []) {
      if (p.draft_class < activeDraftClass && nflKeys.has(norm(p.name) + "|" + String(p.position || "").toUpperCase()))
        continue;
      const s = matchScore(query, p.name, p.college || "");
      if (!s) continue;
      // prefer the active class, then newer classes
      out.push({
        kind: "college",
        player: p,
        score: s + (p.draft_class === draftClass ? 8 : 0) + Math.max(0, p.draft_class - 2019) * 0.3,
      });
    }
    const total = Math.max((nfl || []).length, 1);
    for (const p of nfl || []) {
      const s = matchScore(query, p.name, p.team || "");
      if (!s) continue;
      // rostered players first, then Sleeper's popularity order
      out.push({ kind: "nfl", player: p, score: s + (p.leagues.length ? 4 : 0) + 3 * (1 - p.order / total) });
    }
    return out.sort((a, b) => b.score - a.score || a.player.name.localeCompare(b.player.name)).slice(0, 30);
  }, [q, college, nfl, draftClass, activeDraftClass]);

  // backfill missing college headshots for the players currently shown
  useEffect(() => {
    const need = results
      .filter(
        r =>
          r.kind === "college" &&
          !(r.player as CollegePlayer).headshot_url &&
          !tried.current.has(r.player.id as number),
      )
      .slice(0, 8);
    for (const r of need) {
      const id = r.player.id as number;
      tried.current.add(id);
      fetch("/api/player-headshot?id=" + id, { cache: "no-store" })
        .then(x => (x.ok ? x.json() : null))
        .then(j => {
          const url = j?.url ? String(j.url) : "";
          if (!url) return;
          setFilled(f => ({ ...f, [id]: url }));
          setCollege(list => (list ? list.map(p => (p.id === id ? { ...p, headshot_url: url } : p)) : list));
        })
        .catch(() => {});
    }
  }, [results]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function choose(r: Result | undefined) {
    if (!r) return;
    close();
    if (r.kind === "college") openPlayer(r.player.id);
    else
      openNflPlayer({
        name: r.player.name,
        position: r.player.position,
        team: r.player.team || undefined,
        sleeperId: r.player.id,
      });
  }
  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(i => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(i => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }

  if (!open) return null;
  const loading = college === null || nfl === null,
    query = norm(q);
  return (
    <div
      className="gps-backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="gps-sheet" role="dialog" aria-modal="true" aria-label="Search players">
        <div className="gps-input-row">
          <input
            ref={inputRef}
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={onInputKey}
            placeholder="Search any player: name, college or NFL team"
            aria-label="Search players"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="gps-results"
            aria-activedescendant={results.length ? `gps-r-${active}` : undefined}
          />
          <button type="button" className="gps-close" aria-label="Close search" onClick={close}>
            <X size={18} />
          </button>
        </div>
        <div className="gps-results" id="gps-results" role="listbox" ref={listRef}>
          {error && <div className="gps-empty">{error}</div>}
          {query.length < 2 ? (
            <div className="gps-empty">
              Type at least 2 letters. Prospects from every draft class plus every NFL QB, RB, WR and TE on a team or
              with stats this season (and any free agent on your rosters).
              <span className="gps-hint">Shortcut: ⌘K / Ctrl+K or /</span>
            </div>
          ) : loading && !results.length ? (
            <div className="gps-empty">Loading players…</div>
          ) : !results.length ? (
            <div className="gps-empty">No players match “{q}”.</div>
          ) : (
            results.map((r, i) => {
              const p = r.player as any,
                isCollege = r.kind === "college";
              const meta = isCollege
                ? [
                    p.position,
                    p.college,
                    String(p.draft_class) + (p.draft_class === activeDraftClass ? " · Active" : ""),
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : [
                    p.position,
                    p.team || "FA",
                    p.leagues?.length
                      ? "Yours: " + (p.leagues.length === 1 ? p.leagues[0] : p.leagues.length + " leagues")
                      : p.college,
                  ]
                    .filter(Boolean)
                    .join(" · ");
              return (
                <button
                  type="button"
                  key={(isCollege ? "c" : "n") + p.id}
                  id={`gps-r-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  className={"gps-row" + (i === active ? " active" : "")}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(r)}
                >
                  {isCollege ? (
                    <Photo urls={[p.headshot_url, filled[p.id]]} name={p.name} />
                  ) : (
                    <Photo urls={[p.headshot, p.headshotFallback]} name={p.name} />
                  )}
                  <span className="gps-text">
                    <strong>{p.name}</strong>
                    <small>{meta}</small>
                  </span>
                  <span className={"gps-tag " + (isCollege ? "ncaa" : "nfl")}>{isCollege ? "NCAA" : "NFL"}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
      <style>{`
      .gps-backdrop{position:fixed;inset:0;z-index:9000;background:rgba(2,8,18,.72);display:flex;justify-content:center;align-items:flex-start;padding:min(12vh,96px) 16px 16px}
      .gps-sheet{width:min(620px,100%);max-height:min(70vh,620px);display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line-strong,var(--line-strong));border-radius:var(--radius-lg);box-shadow:0 24px 60px rgba(0,0,0,.5);overflow:hidden}
      .gps-input-row{display:flex;align-items:center;gap:8px;padding:10px;border-bottom:1px solid var(--line)}
      .gps-input-row input{flex:1;min-width:0;font-size:16px;padding:11px 12px;border-radius:var(--radius-sm)}
      .gps-close{display:grid;place-items:center;width:40px;height:40px;flex:0 0 40px;padding:0;border-radius:var(--radius-sm);background:transparent;border:1px solid var(--line);color:var(--muted)}
      .gps-results{overflow-y:auto;padding:6px;-webkit-overflow-scrolling:touch}
      .gps-row{width:100%;display:flex;align-items:center;gap:11px;padding:8px 10px;border:0;border-radius:var(--radius-sm);background:transparent;color:var(--text);text-align:left;min-height:52px}
      .gps-row.active{background:var(--surface-hover)}
      .gps-photo{width:38px;height:38px;flex:0 0 38px;border-radius:var(--radius-sm);object-fit:cover;object-position:center top;background:var(--panel2)}
      .gps-initials{display:grid;place-items:center;font-size:12px;font-weight:900;color:var(--muted)}
      .gps-text{flex:1;min-width:0}.gps-text strong{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .gps-text small{display:block;margin-top:2px;color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .gps-tag{flex:0 0 auto;font-size:10px;font-weight:950;letter-spacing:.06em;padding:3px 7px;border-radius:6px;border:1px solid var(--line)}
      .gps-tag.ncaa{color:var(--cyan)}.gps-tag.nfl{color:var(--yellow)}
      .gps-empty{padding:22px 14px;color:var(--muted);font-size:13px;text-align:center;line-height:1.5}
      .gps-hint{display:block;margin-top:6px;font-size:11px;opacity:.75}
      @media(max-width:640px){.gps-backdrop{padding:10px 8px;align-items:stretch}.gps-sheet{max-height:none;height:min(100%,560px)}.gps-hint{display:none}}
    `}</style>
    </div>
  );
}
