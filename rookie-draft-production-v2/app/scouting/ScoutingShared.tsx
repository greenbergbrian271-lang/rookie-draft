"use client";
import ReturningTag from "@/components/ReturningTag";
import { capDecimals, grade2 } from "@/lib/format-number";
import { useReadOnly } from "./read-only";
import { useEffect, useMemo, useRef, useState } from "react";
import PlayerName from "@/components/PlayerName";
import PlayerImage from "@/components/PlayerImage";
import NflseBadge from "@/components/NflseBadge";
import { currentArchetype, OLD_PROJECTIONS, PROJECTIONS } from "@/lib/nflse";

export const DRAFT_PROJECTION_OPTIONS = PROJECTIONS;

export type DraftPick = {
  overall: number;
  round?: number;
  result?: string;
  pos: "QB" | "RB" | "WR" | "TE";
  name: string;
  team: string;
  college?: string;
  teamScore: number;
  draftCapitalScore: number;
};
const norm = (v: any) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
const NFL_LOGO_CODE: Record<string, string> = {
  "49ers": "sf",
  bears: "chi",
  bengals: "cin",
  bills: "buf",
  broncos: "den",
  browns: "cle",
  buccaneers: "tb",
  bucs: "tb",
  cardinals: "ari",
  chargers: "lac",
  chiefs: "kc",
  colts: "ind",
  commanders: "wsh",
  cowboys: "dal",
  dolphins: "mia",
  eagles: "phi",
  falcons: "atl",
  giants: "nyg",
  jaguars: "jax",
  jets: "nyj",
  lions: "det",
  packers: "gb",
  panthers: "car",
  patriots: "ne",
  raiders: "lv",
  rams: "lar",
  ravens: "bal",
  saints: "no",
  seahawks: "sea",
  steelers: "pit",
  texans: "hou",
  titans: "ten",
  vikings: "min",
};
const NFL_TEAM_BADGE: Record<string, { primary: string; secondary: string; color?: string }> = {
  "49ers": { primary: "#AA0000", secondary: "#B3995D" },
  bears: { primary: "#0B162A", secondary: "#C83803" },
  bengals: { primary: "#000000", secondary: "#FB4F14" },
  bills: { primary: "#00338D", secondary: "#C60C30" },
  broncos: { primary: "#002244", secondary: "#FB4F14" },
  browns: { primary: "#311D00", secondary: "#FF3C00" },
  buccaneers: { primary: "#D50A0A", secondary: "#FF7900" },
  bucs: { primary: "#D50A0A", secondary: "#FF7900" },
  cardinals: { primary: "#97233F", secondary: "#000000" },
  chargers: { primary: "#0080C6", secondary: "#FFC20E" },
  chiefs: { primary: "#E31837", secondary: "#FFB81C" },
  colts: { primary: "#002C5F", secondary: "#A2AAAD" },
  commanders: { primary: "#5A1414", secondary: "#FFB612" },
  cowboys: { primary: "#003594", secondary: "#869397" },
  dolphins: { primary: "#008E97", secondary: "#FC4C02" },
  eagles: { primary: "#004C54", secondary: "#A5ACAF" },
  falcons: { primary: "#A71930", secondary: "#000000" },
  giants: { primary: "#0B2265", secondary: "#A71930" },
  jaguars: { primary: "#006778", secondary: "#D7A22A" },
  jets: { primary: "#125740", secondary: "#FFFFFF" },
  lions: { primary: "#0076B6", secondary: "#B0B7BC" },
  packers: { primary: "#203731", secondary: "#FFB612" },
  panthers: { primary: "#101820", secondary: "#0085CA" },
  patriots: { primary: "#002244", secondary: "#C60C30" },
  raiders: { primary: "#000000", secondary: "#A5ACAF" },
  rams: { primary: "#003594", secondary: "#FFA300" },
  ravens: { primary: "#241773", secondary: "#9E7C0C" },
  saints: { primary: "#101820", secondary: "#D3BC8D" },
  seahawks: { primary: "#002244", secondary: "#69BE28" },
  steelers: { primary: "#101820", secondary: "#FFB612" },
  texans: { primary: "#03202F", secondary: "#A71930" },
  titans: { primary: "#0C2340", secondary: "#4B92DB" },
  vikings: { primary: "#4F2683", secondary: "#FFC62F" },
};
function nflTeamBadgeStyle(team: any): React.CSSProperties {
  const key = norm(team);
  const hit = Object.entries(NFL_TEAM_BADGE).find(([name]) => {
    const n = norm(name);
    return key === n || key.endsWith(n) || key.includes(n);
  })?.[1];
  return hit
    ? ({
        "--nfl-primary": hit.primary,
        "--nfl-secondary": hit.secondary,
        "--nfl-text": hit.color || "#fff",
        backgroundColor: hit.primary,
        borderColor: hit.secondary,
        color: hit.color || "#fff",
        boxShadow: "inset 0 0 0 1px " + hit.secondary + "55",
      } as React.CSSProperties)
    : {};
}
export function nflTeamLogo(team: any) {
  const raw = String(team ?? "").trim(),
    key = norm(raw);
  const direct = Object.entries(NFL_LOGO_CODE).find(([name]) => {
    const n = norm(name);
    return key === n || key.endsWith(n) || key.includes(n);
  });
  return direct
    ? "https://a.espncdn.com/i/teamlogos/nfl/500/" + direct[1] + ".png"
    : "https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png";
}

type DraftFeedCache = { picks: DraftPick[]; updatedAt: string | null; sig: string; at: number };
const draftFeedCache = new Map<number, DraftFeedCache>();
function draftCacheKey(draftClass: number) {
  return "rookie-draft-feed-cache:" + draftClass;
}
function parseDraftWindowTime(value: any): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value > 1e12) return value;
    if (value > 1e9) return value * 1000;
    if (value > 20000) return new Date(Date.UTC(1899, 11, 30) + value * 86400000).getTime();
    return null;
  }
  const raw = String(value).trim();
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (m) {
    let hour = Number(m[4] || 0);
    const minute = Number(m[5] || 0),
      second = Number(m[6] || 0),
      ampm = (m[7] || "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    const d = new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]), hour, minute, second);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}
function readDraftFeedCache(draftClass: number): DraftFeedCache | null {
  try {
    const raw = window.localStorage.getItem(draftCacheKey(draftClass));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.picks)) return null;
    const picks = parsed.picks as DraftPick[];
    return {
      picks,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
      sig: JSON.stringify(picks),
      at: Number(parsed.at) || 0,
    };
  } catch {
    return null;
  }
}
function writeDraftFeedCache(draftClass: number, cache: DraftFeedCache) {
  try {
    window.localStorage.setItem(draftCacheKey(draftClass), JSON.stringify(cache));
  } catch {}
}
function draftWindowValues(glossary: any[][]) {
  const get = (label: string) => glossary.find(row => Array.isArray(row) && norm(row[0]) === norm(label))?.[1];
  return { start: parseDraftWindowTime(get("Draft Start Time")), end: parseDraftWindowTime(get("Draft End Time")) };
}
export function useDraftFeed(draftClass = 2027, glossary: any[][] = []) {
  const seed = draftFeedCache.get(draftClass);
  const [picks, setPicks] = useState<DraftPick[]>(seed?.picks || []);
  const [updatedAt, setUpdatedAt] = useState<string | null>(seed?.updatedAt ?? null);
  const { start, end } = draftWindowValues(glossary || []);
  useEffect(() => {
    let live = true;
    const inDraftWindow = () =>
      draftClass >= 2027 && start != null && end != null && Date.now() >= start && Date.now() <= end;
    const apply = (next: DraftPick[], at: string) => {
      const sig = JSON.stringify(next),
        cur = draftFeedCache.get(draftClass),
        now = Date.now();
      if (cur && cur.sig === sig) {
        const same = { ...cur, at: now };
        draftFeedCache.set(draftClass, same);
        writeDraftFeedCache(draftClass, same);
        return;
      }
      const nextCache = { picks: next, updatedAt: at, sig, at: now };
      draftFeedCache.set(draftClass, nextCache);
      writeDraftFeedCache(draftClass, nextCache);
      if (live) {
        setPicks(next);
        setUpdatedAt(at);
      }
    };
    let cur = draftFeedCache.get(draftClass);
    if (!cur) {
      cur = readDraftFeedCache(draftClass) || undefined;
      if (cur) {
        draftFeedCache.set(draftClass, cur);
        setPicks(cur.picks);
        setUpdatedAt(cur.updatedAt);
      }
    }
    const load = () =>
      fetch("/api/nfl-draft-results?draftClass=" + encodeURIComponent(String(draftClass)), { cache: "no-store" })
        .then(r => {
          if (!r.ok) throw new Error("Draft feed request failed");
          return r.json();
        })
        .then(j => apply(Array.isArray(j?.picks) ? j.picks : [], String(j?.updatedAt || new Date().toISOString())))
        .catch(() => {
          if (live && !draftFeedCache.has(draftClass)) setPicks([]);
        });
    // Seed an empty cache once. Outside the glossary window, a populated cache remains static.
    if (!cur || inDraftWindow()) void load();
    // This timer only checks the clock; it never requests the feed while outside the window.
    const timer =
      draftClass >= 2027
        ? setInterval(() => {
            if (inDraftWindow()) void load();
          }, 60000)
        : null;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [draftClass, start, end]);
  return { picks, updatedAt };
}
export function useDraftPicks() {
  return useDraftFeed().picks;
}
export function GradeSlider({
  value,
  onCommit,
  className,
  style,
}: {
  value: number;
  onCommit: (value: number) => void | Promise<any>;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [draft, setDraft] = useState(value),
    current = useRef(value),
    committed = useRef(value),
    interacting = useRef(false),
    readOnly = useReadOnly();
  useEffect(() => {
    if (!interacting.current) {
      current.current = value;
      committed.current = value;
      setDraft(value);
    }
  }, [value]);
  const commit = () => {
    const next = current.current;
    interacting.current = false;
    if (next !== committed.current) {
      committed.current = next;
      void onCommit(next);
    }
  };
  return (
    <input
      className={className}
      style={style}
      type="range"
      min="0"
      max="100"
      step=".25"
      value={draft}
      disabled={readOnly}
      onPointerDown={() => {
        interacting.current = true;
      }}
      onChange={e => {
        const next = Number(e.currentTarget.value);
        current.current = next;
        setDraft(next);
      }}
      onPointerUp={commit}
      onPointerCancel={commit}
      onKeyUp={commit}
      onBlur={commit}
    />
  );
}
export function useGradeMemo(
  context: any,
  vals: Record<string, any>,
  sessions: Record<string, any>,
  overrides: Record<string, any>,
) {
  const cache = useRef(new Map<string, { signature: string; value: any }>()),
    contextRef = useRef(context);
  if (contextRef.current !== context) {
    cache.current.clear();
    contextRef.current = context;
  }
  return function memoGrade<T>(kind: string, p: any, calculate: () => T): T {
    const id = String(p.id),
      name = String(p.name || "");
    const relevant = Object.entries(vals)
      .filter(([key]) => key.startsWith(id + "|") || key.startsWith(name + "|"))
      .sort(([a], [b]) => a.localeCompare(b));
    const signature = JSON.stringify([
      relevant,
      Array.isArray(sessions[id]) ? sessions[id].length : 0,
      overrides[id] ?? overrides[name] ?? null,
    ]);
    const key = kind + ":" + id,
      previous = cache.current.get(key);
    if (previous && previous.signature === signature) return previous.value as T;
    const value = calculate();
    cache.current.set(key, { signature, value });
    return value;
  };
}
function nflPickLabel(overall: number, team: string, round?: number) {
  const r = round || Math.floor((overall - 1) / 32) + 1;
  return r + "." + String(overall).padStart(2, "0") + ", " + team;
}
function teamFromStoredResult(result: string) {
  const comma = result.lastIndexOf(",");
  if (comma >= 0) return result.slice(comma + 1).trim();
  const m = result.match(/(?:to|—|-)\s+([A-Za-z .'-]+)$/);
  return m?.[1]?.trim() || "";
}
export function resolveDraftContext(
  position: "QB" | "RB" | "WR" | "TE",
  playerName: string,
  picks: DraftPick[],
  fallback: { result?: any; teamScore?: any; draftCapitalScore?: any } = {},
) {
  const live = picks.find(x => x.pos === position && norm(x.name) === norm(playerName));
  const number = (v: any) => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const storedResult = String(fallback.result ?? "").trim(),
    storedTeam = number(fallback.teamScore),
    storedCapital = number(fallback.draftCapitalScore);
  const storedFinal = Boolean(
    storedResult &&
    !/^(pending|tbd|not drafted yet)$/i.test(storedResult) &&
    storedTeam != null &&
    storedCapital != null,
  );
  return {
    result: live ? live.result || nflPickLabel(live.overall, live.team, live.round) : storedResult || "Pending",
    team: live?.team || teamFromStoredResult(storedResult),
    teamScore: storedTeam ?? live?.teamScore ?? 5,
    draftCapitalScore: storedCapital ?? live?.draftCapitalScore ?? 5,
    automated: Boolean(live),
    finalized: Boolean(live) || storedFinal,
  };
}

export function DraftAdjustmentPanel({
  preDraft,
  finalGrade,
  draftResult,
  draftTeam,
  teamScore,
  draftCapital,
  teamAdj,
  capitalAdj,
  production = true,
  updatedAt,
}: {
  preDraft: number | null;
  finalGrade: number | null;
  draftResult: string;
  draftTeam?: string;
  teamScore: number;
  draftCapital: number;
  teamAdj: number | null;
  capitalAdj: number | null;
  production?: boolean;
  updatedAt?: string | null;
}) {
  const fmt = (v: number | null) => (v == null ? "—" : grade2(v)),
    finalized = Boolean(draftResult && !/^(pending|tbd|not drafted yet)$/i.test(draftResult.trim()));
  return (
    <div className="qb-tab-content">
      <div className="qb-section-head">
        <div>
          <span className="ey">Projection → Actual</span>
          <h2>Draft Adjustment</h2>
          <p>See exactly how landing spot and draft capital move the pre-draft grade after the NFL Draft.</p>
        </div>
        {updatedAt && <DataFreshness label="Draft feed" value={updatedAt} />}
      </div>
      <div className="qb-draft-grid">
        <div className="qb-draft-card current">
          <span>Pre-Draft Grade</span>
          <strong>{fmt(preDraft)}</strong>
          <small>{production ? "Scouting + production + analytics" : "Scouting + analytics"}</small>
        </div>
        <div className="qb-draft-arrow">→</div>
        <div className="qb-draft-card">
          <span>NFL Draft Result</span>
          <strong className="qb-draft-result-with-logo" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {draftResult}
            {draftTeam && (
              <img
                src={nflTeamLogo(draftTeam)}
                alt=""
                style={{ width: 28, height: 28, objectFit: "contain", flex: "0 0 auto" }}
              />
            )}
          </strong>
          <small>Auto-filled from the selected draft class</small>
        </div>
        <div className="qb-draft-arrow">→</div>
        <div className="qb-draft-card final">
          <span>Final Draft Grade</span>
          <strong>{fmt(finalGrade)}</strong>
          <small>
            {!finalized
              ? "Matches Pre-Draft until the NFL Draft"
              : preDraft != null && finalGrade != null
                ? (finalGrade - preDraft >= 0 ? "+" : "") + grade2(finalGrade - preDraft) + " total adjustment"
                : "Team fit + draft capital"}
          </small>
        </div>
      </div>
      <div className="qb-draft-detail">
        <div className="qb-draft-card">
          <span>Team Fit</span>
          <strong>{finalized ? grade2(teamScore) + " / 10" : "—"}</strong>
          <small>
            {!finalized
              ? "Populates after the NFL Draft"
              : teamAdj == null
                ? "Waiting for pre-draft grade"
                : (teamAdj >= 0 ? "+" : "") + grade2(teamAdj) + " grade points"}
          </small>
        </div>
        <div className="qb-draft-card">
          <span>Draft Capital</span>
          <strong>{finalized ? grade2(draftCapital) + " / 10" : "—"}</strong>
          <small>
            {!finalized
              ? "Populates after the NFL Draft"
              : capitalAdj == null
                ? "Waiting for pre-draft grade"
                : (capitalAdj >= 0 ? "+" : "") + grade2(capitalAdj) + " grade points"}
          </small>
        </div>
        <div className="qb-draft-card final">
          <span>Adjustment Math</span>
          <strong>
            {!finalized ? "0.00" : preDraft == null || finalGrade == null ? "—" : grade2(finalGrade - preDraft)}
          </strong>
          <small>
            {!finalized
              ? "No post-draft adjustment yet"
              : teamAdj == null || capitalAdj == null
                ? "Post-draft inputs populate this breakdown"
                : (teamAdj >= 0 ? "+" : "") +
                  grade2(teamAdj) +
                  " team fit · " +
                  (capitalAdj >= 0 ? "+" : "") +
                  grade2(capitalAdj) +
                  " draft capital"}
          </small>
        </div>
      </div>
    </div>
  );
}

function splitMulti(value: any) {
  return String(value ?? "")
    .split(/\s*[|,]\s*/)
    .map(x => x.trim())
    .filter(Boolean);
}
export type Nflse = {
  rank: number | null;
  projection: string | null;
  archetype: string | null;
  replaces?: string | null;
  replacesArchetype?: string | null;
};
const nflseCache = new Map<number, Promise<Record<string, Nflse>>>();
/** NFLSE's projection and archetype per player id. Kept apart from the saved scouting values, so it can't reach a grade or be saved. */
export function useNflse(draftClass: number) {
  const [values, setValues] = useState<Record<string, Nflse>>({});
  useEffect(() => {
    let live = true;
    setValues({});
    if (!nflseCache.has(draftClass))
      nflseCache.set(
        draftClass,
        fetch("/api/nflse?draftClass=" + draftClass)
          .then(async r => {
            if (!r.ok) throw new Error();
            return (await r.json())?.values || {};
          })
          .catch(() => {
            nflseCache.delete(draftClass);
            return {};
          }),
      );
    nflseCache.get(draftClass)!.then(v => {
      if (live) setValues(v);
    });
    return () => {
      live = false;
    };
  }, [draftClass]);
  return values;
}
/** Brian's own pick if there is one, otherwise NFLSE's. `source` is the small tag beside the field label. */
export function scoutInput(
  manual: any,
  nflse: Nflse | undefined,
  field: "projection" | "archetype",
): { value: string; source: string } {
  const saved = String(manual ?? "").trim(),
    own = field === "archetype" ? currentArchetype(saved) : saved,
    auto = nflse?.[field];
  const replaced = Boolean(auto) && saved === (field === "projection" ? nflse?.replaces : nflse?.replacesArchetype);
  if (own && !replaced) return { value: own, source: field === "archetype" && own === auto ? "NFLSE" : "Scout" };
  if (auto) return { value: auto, source: field === "projection" ? "NFLSE #" + nflse!.rank : "NFLSE" };
  return {
    value: "",
    source: field === "projection" && nflse && nflse.rank == null ? "Not on NFLSE's board" : "Scout",
  };
}
/** Call before saving a value Brian just picked, so it counts as his even if it equals the old one NFLSE replaced. */
export function keepOwnProjection(nflse: Nflse | undefined) {
  if (nflse) nflse.replaces = null;
}
export function keepOwnArchetype(nflse: Nflse | undefined) {
  if (nflse) nflse.replacesArchetype = null;
}
/** "Scout" for Brian's own value. NFLSE's badge for theirs: with the overall rank on a projection, without it on an archetype. */
function SourceTag({ source }: { source: string }) {
  if (!source.startsWith("NFLSE")) return <em>{source}</em>;
  const rank = source.split("#")[1];
  return (
    <NflseBadge
      rank={rank}
      title={
        rank
          ? "Filled in from NFLSE's big board (overall rank shown). Pick a value to use your own."
          : "NFLSE's archetype. Pick a different one to use your own."
      }
    />
  );
}

export function ConstrainedField({
  label,
  value,
  options,
  onCommit,
  source = "Scout",
}: {
  label: string;
  value: string;
  options: readonly string[];
  onCommit: (v: string) => void | Promise<any>;
  source?: string;
}) {
  const [typing, setTyping] = useState(false),
    readOnly = useReadOnly();
  const old = OLD_PROJECTIONS.includes(value) && !options.includes(value),
    custom = Boolean(value) && !old && !options.includes(value),
    other = typing || custom;
  return (
    <label className="qb-field">
      <span>
        {label}
        <SourceTag source={source} />
      </span>
      <div className="qb-constrained">
        <select
          disabled={readOnly}
          value={other ? "Other" : value}
          onChange={e => {
            const v = e.target.value;
            if (v === "Other") {
              setTyping(true);
              return;
            }
            setTyping(false);
            void onCommit(v);
          }}
        >
          <option value="">Select…</option>
          {options.map(x => (
            <option key={x}>{x}</option>
          ))}
          {old && <option value={value}>{value} (old label)</option>}
          <option>Other</option>
        </select>
        {other && (
          <input
            key={custom ? value : "new"}
            defaultValue={custom ? value : ""}
            readOnly={readOnly}
            autoFocus={typing}
            onBlur={e => {
              const v = e.target.value.trim();
              setTyping(false);
              if (v !== (custom ? value : "")) void onCommit(v);
            }}
            placeholder={"Other " + label.toLowerCase() + "…"}
          />
        )}
      </div>
    </label>
  );
}

export function MultiSelectField({
  label,
  value,
  options,
  onCommit,
  source = "Scout",
}: {
  label: string;
  value: any;
  options: readonly string[];
  onCommit: (v: string) => void | Promise<any>;
  source?: string;
}) {
  const [open, setOpen] = useState(false),
    readOnly = useReadOnly();
  const selected = useMemo(() => splitMulti(value), [value]);
  const toggle = (option: string) => {
    const next = selected.includes(option) ? selected.filter(x => x !== option) : [...selected, option];
    onCommit(next.join(" | "));
  };
  return (
    <label className="qb-field qb-multi-field">
      <span>
        {label}
        <SourceTag source={source} />
      </span>
      <div className="qb-multi-select">
        <button
          type="button"
          className="qb-multi-trigger"
          disabled={readOnly}
          onClick={e => {
            e.preventDefault();
            setOpen(x => !x);
          }}
        >
          {selected.length ? selected.join(", ") : "Select…"}
          <b>▾</b>
        </button>
        {open && (
          <div className="qb-multi-menu">
            {options.map(option => (
              <button
                type="button"
                key={option}
                className={selected.includes(option) ? "selected" : ""}
                onClick={e => {
                  e.preventDefault();
                  toggle(option);
                }}
              >
                <span>{selected.includes(option) ? "✓" : ""}</span>
                {option}
              </button>
            ))}
          </div>
        )}
      </div>
    </label>
  );
}

function mockSlug(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
export function MockDraftablePanel({
  playerName,
  position,
  data,
}: {
  playerName: string;
  position: "QB" | "RB" | "WR" | "TE";
  data: any;
}) {
  const measurements = [
    ["Wingspan", data?.Wingspan],
    ["Arm Length", data?.["Arm Length"]],
    ["Hand Size", data?.["Hand Size"]],
  ].filter(([, v]) => v !== null && v !== undefined && v !== "");
  const url = String(data?.["MockDraftable URL"] || data?.MockDraftable || "").trim();
  const available = Boolean(url || measurements.length);
  if (!available)
    return (
      <div className="mockdraftable-unavailable">
        <span className="ey">MockDraftable</span>
        <strong>MockDraftable data not available yet</strong>
        <p>
          The spider chart and supplemental measurements will appear automatically once the player has MockDraftable
          data.
        </p>
        <DataFreshness label="Combine data" value={data?.["Combine Refreshed At"]} />
      </div>
    );
  return (
    <>
      <div className="qb-section-head compact">
        <div>
          <span className="ey">MockDraftable</span>
          <h2>Spider + Additional Measurements</h2>
          <p>Supplemental measurements and the position-relative spider chart.</p>
        </div>
        <DataFreshness label="Combine data" value={data?.["Combine Refreshed At"]} />
      </div>
      {measurements.length > 0 && (
        <div className="qb-analytics-grid mockdraftable-metrics mockdraftable-unique-metrics">
          {measurements.map(([label, value]) => (
            <div className="qb-metric" key={String(label)}>
              <div className="qb-metric-top">
                <div>
                  <span>{label}</span>
                  <small>MockDraftable measurement</small>
                </div>
                <b>{capDecimals(value)}</b>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="mockdraftable-frame-card mockdraftable-frame-full">
        <div className="mockdraftable-frame-head">
          <div>
            <span className="ey">MockDraftable</span>
            <strong>
              {playerName} · {position}
            </strong>
          </div>
          <a
            href={url || "https://www.mockdraftable.com/player/" + mockSlug(playerName)}
            target="_blank"
            rel="noreferrer"
          >
            Open profile ↗
          </a>
        </div>
        <iframe
          title={playerName + " MockDraftable spider chart"}
          src={"https://www.mockdraftable.com/embed/" + mockSlug(playerName) + "?position=" + position + "&page=GRAPH"}
          loading="lazy"
        />
      </div>
    </>
  );
}

export function earlyDeclareStatus(classLabel: any, override: any) {
  const value = String(override ?? "").trim();
  const label = String(classLabel ?? "").trim();
  if (/^yes$/i.test(value)) return { yes: true, source: "override" as const, classLabel: label };
  if (/^no$/i.test(value)) return { yes: false, source: "override" as const, classLabel: label };
  const token = label.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/(JR|SO|FR)$/.test(token)) return { yes: true, source: "auto" as const, classLabel: label };
  if (/SR$/.test(token)) return { yes: false, source: "auto" as const, classLabel: label };
  return { yes: false, source: "unknown" as const, classLabel: label };
}
export function EarlyDeclareField({
  classLabel,
  value,
  onCommit,
}: {
  classLabel: any;
  value: any;
  onCommit: (v: string) => void | Promise<any>;
}) {
  const status = earlyDeclareStatus(classLabel, value),
    readOnly = useReadOnly();
  return (
    <label className="qb-field">
      <span>
        Early Declare<em>Scout</em>
      </span>
      <div className="rb-early-control">
        <select
          disabled={readOnly}
          value={String(value || "Auto")}
          onChange={e => onCommit(e.target.value === "Auto" ? "" : e.target.value)}
        >
          <option>Auto</option>
          <option>Yes</option>
          <option>No</option>
        </select>
        <small>
          {status.source === "auto"
            ? "Auto · " + (status.classLabel || "class") + " → " + (status.yes ? "Yes" : "No")
            : status.source === "override"
              ? "Override · " + (status.yes ? "Yes" : "No")
              : "Auto · Class unavailable"}
        </small>
      </div>
    </label>
  );
}
export function DataFreshness({ label, value }: { label: string; value: any }) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const d = new Date(raw),
    shown = Number.isNaN(d.getTime())
      ? raw
      : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <span className="scouting-freshness">
      {label} · {shown}
    </span>
  );
}
export function PercentileMetricCard({
  label,
  detail,
  value,
  percentile,
  inverse = false,
}: {
  label: string;
  detail?: string;
  value: any;
  percentile: number | null;
  inverse?: boolean;
}) {
  const p = percentile == null ? null : Math.max(0, Math.min(1, percentile));
  return (
    <div className="qb-metric">
      <div className="qb-metric-top">
        <div>
          <span>{label}</span>
          <small>{detail || (inverse ? "Lower raw is better" : "Higher raw is better")}</small>
        </div>
        <b>{value == null ? "—" : capDecimals(value)}</b>
      </div>
      <div className="qb-percentile heat">
        <i style={{ left: (p ?? 0) * 100 + "%", background: `hsl(${Math.round((p ?? 0) * 120)} 72% 48%)` }} />
      </div>
      <div className="qb-metric-foot">
        <span>Quality percentile</span>
        <strong>{p == null ? "—" : Math.round(p * 100)}</strong>
      </div>
    </div>
  );
}

function explainFmt(v: any) {
  return v == null || !Number.isFinite(Number(v)) ? "—" : grade2(Number(v));
}
function ScoutingGradeExplainModal({ data, onClose }: { data: any; onClose: () => void }) {
  const steps = Array.isArray(data?.steps) ? data.steps : [],
    film = Array.isArray(data?.film?.inputs) ? data.film.inputs : [];
  return (
    <div className="profile-override-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div className="profile-override-modal grade-explain-modal">
        <div className="profile-override-head">
          <div>
            <small>GRADE DEPENDENCY TRACE</small>
            <h2>{data?.player?.name || "Explain Grade"}</h2>
            <p>
              {data?.frozen ? data.summary : "Recalculated from the same centralized grade engine used by the board."}
            </p>
          </div>
          <button type="button" onClick={onClose}>
            ×
          </button>
        </div>
        {data?.provisionalNote && (
          <div className="notice grade-explain-provisional">
            <b>Provisional scouting grade</b>
            <div>{data.provisionalNote}</div>
          </div>
        )}
        {!data?.frozen && (
          <>
            <div className="grade-explain-chain">
              {steps.map((s: any) => (
                <div
                  className={
                    "grade-explain-step " +
                    (s.status === "missing" ? "missing" : s.status === "provisional" ? "provisional" : "")
                  }
                  key={s.key}
                >
                  <div>
                    <span>{s.label}</span>
                    <strong>{explainFmt(s.value)}</strong>
                  </div>
                  <p>{s.formula}</p>
                  <small>Depends on: {(s.dependsOn || []).join(" · ")}</small>
                </div>
              ))}
            </div>
            <div className="grade-explain-summary">
              <div>
                <span>Authoritative</span>
                <strong>{explainFmt(data.authoritativeGrade)}</strong>
              </div>
              <div>
                <span>Grade source</span>
                <strong>{data.gradeSource || "—"}</strong>
              </div>
              <div>
                <span>Player UID</span>
                <strong>{data?.player?.uid || "—"}</strong>
              </div>
            </div>
            <details className="grade-explain-details">
              <summary>Film contribution detail</summary>
              <div className="grade-explain-film">
                {film.map((x: any) => (
                  <div key={x.label}>
                    <span>{x.label}</span>
                    <b>{explainFmt(x.value)}</b>
                    <small>
                      {x.weight != null ? "Weight " + (Number(x.weight) * 100).toFixed(1) + "%" : "No weight"} ·
                      Contribution {explainFmt(x.weightedContribution)}
                    </small>
                  </div>
                ))}
              </div>
              {data?.film?.missing?.length ? (
                <p className="profile-transfer-error">Missing film inputs: {data.film.missing.join(", ")}</p>
              ) : null}
            </details>
            <details className="grade-explain-details">
              <summary>Adjustments / draft inputs</summary>
              <pre>{JSON.stringify(data.adjustments || {}, null, 2)}</pre>
            </details>
            <div className="profile-override-note">
              Engine: {data.engine} · recalculated{" "}
              {data.recalculatedAt ? new Date(data.recalculatedAt).toLocaleString() : "now"}
            </div>
          </>
        )}
        <div className="profile-transfer-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
export function ExplainGradeButton({ playerId }: { playerId: string | number }) {
  const [data, setData] = useState<any>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  async function open() {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/grades/explain?playerId=" + encodeURIComponent(String(playerId)), {
          cache: "no-store",
        }),
        j = await r.json();
      if (!r.ok) throw new Error(j?.error || "Could not explain grade");
      setData(j);
    } catch (e: any) {
      setError(e?.message || "Could not explain grade");
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="ghost scouting-explain-grade-button"
        onClick={() => void open()}
        disabled={loading}
      >
        {loading ? "Recalculating…" : "Explain Grade"}
      </button>
      {error && <span className="scouting-explain-error">{error}</span>}
      {data && <ScoutingGradeExplainModal data={data} onClose={() => setData(null)} />}
    </>
  );
}

function sharedNum(v: any) {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(/[%,$]/g, "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}
function rasFromData(data: any) {
  const score =
    sharedNum(data?.RAS) ?? sharedNum(data?.["Raw Athletic Score"]) ?? sharedNum(data?.["Relative Athletic Score"]);
  const url = String(data?.["RAS URL"] || "");
  const specs = [
    ["Height", data?.Height, data?.["Height RAS"] ?? data?.["Height Score"]],
    ["Weight", data?.Weight, data?.["Weight RAS"] ?? data?.["Weight Score"]],
    ["40 Yard Dash", data?.["40 Yard Dash"], data?.["40 RAS"] ?? data?.["40 Yard Dash RAS"] ?? data?.["40 Score"]],
    ["20 Yard Split", data?.["20 Yard Split"], data?.["20 Yard Split RAS"] ?? data?.["20 Split Score"]],
    ["10 Yard Split", data?.["10 Yard Split"], data?.["10 Yard Split RAS"] ?? data?.["10 Split Score"]],
    ["Bench Press", data?.["Bench Reps"] ?? data?.["Bench Press"], data?.["Bench RAS"] ?? data?.["Bench Score"]],
    ["Vertical", data?.Vertical ?? data?.["Vertical Jump"], data?.["Vertical RAS"] ?? data?.["Vertical Score"]],
    ["Broad Jump", data?.["Broad Jump"], data?.["Broad Jump RAS"] ?? data?.["Broad Score"]],
  ] as const;
  const metrics = specs
    .map(([label, value, s]) => ({
      label,
      value: value == null || value === "" ? "—" : capDecimals(value),
      score: sharedNum(s),
    }))
    .filter(x => x.score != null);
  return { score, url, metrics };
}
export function ScoutingPlayerHero({
  player,
  position,
  rank,
  style,
  age,
  classLabel,
  gamesWatched,
  draftTeam,
  draftResult,
  draftAutomated,
  saveState,
  demoMode = false,
  archiveMode = false,
  onOpen,
  extraMeta,
}: {
  player: any;
  position: "QB" | "RB" | "WR" | "TE";
  rank: number;
  style?: React.CSSProperties;
  age?: any;
  classLabel?: any;
  gamesWatched: number;
  draftTeam?: string;
  draftResult?: string;
  draftAutomated?: boolean;
  saveState: "saved" | "saving" | "error";
  demoMode?: boolean;
  archiveMode?: boolean;
  onOpen?: () => void;
  extraMeta?: React.ReactNode;
}) {
  return (
    <header className="qb-player-hero" style={style}>
      <div className="qb-player-photo">
        <PlayerImage player={player} alt={String(player.name || "")} />
      </div>
      <div className="qb-player-title">
        <div className="qb-kicker">
          {position} {rank} · {player.college || "College TBD"}
          {player.jersey_number ? " · #" + player.jersey_number : ""}
        </div>
        <h1>{onOpen ? <PlayerName id={player.id}>{player.name}</PlayerName> : player.name}</h1>
        <ReturningTag id={player.id} />
        <div className="qb-hero-meta">
          <span>{age ? "Age " + age : "Age —"}</span>
          <span>{classLabel || "Class —"}</span>
          {extraMeta}
          <span>
            {gamesWatched} game{gamesWatched === 1 ? "" : "s"} watched
          </span>
          <span
            className="qb-draft-result-badge qb-draft-result-badge-v2"
            style={nflTeamBadgeStyle(draftTeam)}
            title={draftAutomated ? "Auto-filled from the NFL Draft feed" : "NFL draft team"}
          >
            <b>{draftResult && draftResult !== "Pending" ? String(draftResult).trim() : draftTeam || "TBD"}</b>
            <img src={nflTeamLogo(draftTeam)} alt="" aria-hidden="true" />
          </span>
        </div>
      </div>
      <div className="qb-hero-actions">
        <div className={"qb-save-state " + saveState}>
          {archiveMode
            ? "Historical snapshot"
            : demoMode
              ? "Preview data"
              : saveState === "saving"
                ? "Saving…"
                : saveState === "error"
                  ? "Save failed"
                  : "✓ Saved"}
        </div>
        {!archiveMode && !demoMode && <ExplainGradeButton playerId={player.id} />}
      </div>
    </header>
  );
}
export function CombineTestingSection({
  playerName,
  position,
  data,
  grade,
  children,
}: {
  playerName: string;
  position: "QB" | "RB" | "WR" | "TE";
  data: any;
  grade: number | null;
  children?: React.ReactNode;
}) {
  const ras = rasFromData(data);
  return (
    <div className="qb-tab-content">
      <div className="qb-section-head">
        <div>
          <span className="ey">Combine / Pro Day</span>
          <h2>Testing Profile</h2>
          <p>RAS first when available, followed by position testing and MockDraftable data.</p>
        </div>
        <div className="qb-grade-pill">
          <span>Grade</span>
          <b>{grade == null ? "—" : grade2(grade)}</b>
        </div>
      </div>
      {ras.score != null && (
        <>
          <div className="qb-section-head compact">
            <div>
              <span className="ey">Relative Athletic Score</span>
              <h2>RAS Breakdown</h2>
              <p>Overall RAS plus position-relative 0–10 component scores available in Player Data.</p>
            </div>
            {ras.url && (
              <a className="ghost" href={ras.url} target="_blank" rel="noreferrer">
                Open RAS profile ↗
              </a>
            )}
          </div>
          <div className="qb-analytics-grid">
            <div className="qb-metric">
              <div className="qb-metric-top">
                <div>
                  <span>RAS Score</span>
                  <small>Overall Relative Athletic Score</small>
                </div>
                <b>{grade2(ras.score)}</b>
              </div>
              <div className="qb-percentile heat">
                <i
                  style={{
                    left: ras.score * 10 + "%",
                    background: `hsl(${Math.round((ras.score / 10) * 120)} 72% 48%)`,
                  }}
                />
              </div>
              <div className="qb-metric-foot">
                <span>Overall {position} score</span>
                <strong>{grade2(ras.score)} / 10</strong>
              </div>
            </div>
            {ras.metrics.map(m => (
              <div className="qb-metric" key={"ras-" + m.label}>
                <div className="qb-metric-top">
                  <div>
                    <span>{m.label}</span>
                    <small>RAS component score</small>
                  </div>
                  <b>{m.value}</b>
                </div>
                <div className="qb-percentile heat">
                  <i
                    style={{
                      left: (m.score ?? 0) * 10 + "%",
                      background: `hsl(${Math.round(((m.score ?? 0) / 10) * 120)} 72% 48%)`,
                    }}
                  />
                </div>
                <div className="qb-metric-foot">
                  <span>{position} score</span>
                  <strong>{grade2(m.score)} / 10</strong>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      {children}
      <MockDraftablePanel playerName={playerName} position={position} data={data} />
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: any }) {
  return (
    <div className="qb-readonly">
      <span>
        {label}
        <em>Data</em>
      </span>
      <strong>{value == null || value === "" ? "—" : capDecimals(value)}</strong>
    </div>
  );
}

export function useRankLock<T extends { id: string | number }>(live: T[]) {
  const [lockedOrder, setLockedOrder] = useState<string[] | null>(null);
  const ordered = useMemo(() => {
    if (!lockedOrder) return live;
    const frozen = new Map(lockedOrder.map((id, i) => [id, i] as [string, number])),
      liveIdx = new Map(live.map((p, i) => [String(p.id), i] as [string, number]));
    return [...live].sort((a, b) => {
      const ia = frozen.get(String(a.id)),
        ib = frozen.get(String(b.id));
      if (ia == null && ib == null) return (liveIdx.get(String(a.id)) || 0) - (liveIdx.get(String(b.id)) || 0);
      if (ia == null) return 1;
      if (ib == null) return -1;
      return ia - ib;
    });
  }, [live, lockedOrder]);
  const pending = useMemo(
    () => (lockedOrder ? ordered.filter((p, i) => String(live[i]?.id) !== String(p.id)).length : 0),
    [ordered, live, lockedOrder],
  );
  const locked = lockedOrder != null;
  function toggle(focusElementId?: string) {
    if (locked) {
      setLockedOrder(null);
      if (focusElementId)
        window.setTimeout(
          () => document.getElementById(focusElementId)?.scrollIntoView({ behavior: "auto", block: "start" }),
          60,
        );
    } else setLockedOrder(live.map(p => String(p.id)));
  }
  return { ordered, locked, pending, toggle };
}
export function RankLockBar({ locked, pending, onToggle }: { locked: boolean; pending: number; onToggle: () => void }) {
  return (
    <div className={"rank-lock-bar" + (locked ? " locked" : "")}>
      <button
        type="button"
        className="rank-lock-btn"
        onClick={onToggle}
        aria-pressed={locked}
        title={
          locked
            ? "Rankings are frozen. Grades still update, but players will not move until you unlock."
            : "Freeze the current order so players stay put while you adjust grades."
        }
      >
        {locked ? "🔒 Ranking locked" : "🔓 Lock ranking"}
      </button>
      {locked && (
        <span className="rank-lock-note">
          {pending > 0
            ? pending + " player" + (pending === 1 ? "" : "s") + " will move on unlock"
            : "Order unchanged so far"}
        </span>
      )}
    </div>
  );
}
export function ScrollToTopButton() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 500);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      className="scroll-top-btn"
      aria-label="Back to top"
      title="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
    >
      ↑
    </button>
  );
}

/* Compact position tabs: appear above the left prospect rail once the full "QB Scouting / RB Scouting…" tab row has scrolled out of view. */
export function CompactPositionTabs({
  positions,
  pos,
  onChange,
}: {
  positions: readonly ("QB" | "RB" | "WR" | "TE")[];
  pos: string;
  onChange: (p: any) => void;
}) {
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  useEffect(() => {
    const update = () => {
      const tabs = document.querySelector(".scouting-position-tabs") as HTMLElement | null;
      const rail = document.querySelector(".qb-prospect-rail") as HTMLElement | null;
      const mobile = window.matchMedia("(max-width:850px)").matches;
      const tabsGone = !!tabs && tabs.getBoundingClientRect().bottom < 58;
      if (!tabsGone || !rail || mobile) {
        document.body.classList.remove("scouting-compact-tabs");
        setBox(b => (b ? null : b));
        return;
      }
      const r = rail.getBoundingClientRect();
      document.body.classList.add("scouting-compact-tabs");
      setBox(b =>
        b && Math.abs(b.left - r.left) < 0.5 && Math.abs(b.width - r.width) < 0.5
          ? b
          : { left: r.left, width: r.width },
      );
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.body.classList.remove("scouting-compact-tabs");
    };
  }, [pos]);
  if (!box) return null;
  return (
    <div
      className="scouting-compact-tabs-bar"
      style={{ left: box.left, width: box.width }}
      role="tablist"
      aria-label="Position"
    >
      {positions.map(x => (
        <button
          key={x}
          type="button"
          role="tab"
          aria-selected={x === pos}
          className={`scouting-position-tab pos-${x.toLowerCase()} ${x === pos ? "active" : "ghost"}`}
          onClick={() => onChange(x)}
        >
          {x}
        </button>
      ))}
    </div>
  );
}
