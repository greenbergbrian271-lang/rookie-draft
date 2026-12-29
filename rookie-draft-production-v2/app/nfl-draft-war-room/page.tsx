"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useDraftClass } from "@/lib/use-draft-class";
import {
  buildModel,
  latestGradedSeason,
  mergeWeights,
  norm,
  type GradeRow,
  type ManualInput,
  type ModelWeights,
} from "@/lib/war-room/model";
import { DraftView } from "./draft-view";
import { EnvironmentsView } from "./environments-view";
import { DepthView } from "./depth-view";
import { CapitalView } from "./capital-view";
import { SettingsView } from "./settings-view";
import type { Feed, GradeData, Pick, Prospect } from "./types";
import styles from "./war-room.module.css";

const VIEWS = [
  ["draft", "Draft Results"],
  ["environments", "Team Environments"],
  ["depth", "Depth Charts"],
  ["capital", "Draft Capital"],
  ["settings", "Grades & Model"],
] as const;
type View = (typeof VIEWS)[number][0];
// Same storage keys the standalone page used, so saved inputs and weights carry over.
const WEIGHTS_KEY = "nflDraftEnvironmentModel",
  MANUAL_KEY = "nflDraftManualInputs";
const read = (key: string) => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};
const isSkill = (p: unknown) => ["QB", "RB", "WR", "TE"].includes(String(p));

function WarRoom() {
  const draftClass = useDraftClass(),
    router = useRouter(),
    params = useSearchParams();
  const view = (VIEWS.find(v => v[0] === params.get("view"))?.[0] || "draft") as View;
  const [prospects, setProspects] = useState<Prospect[]>([]),
    [boardError, setBoardError] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]),
    [feed, setFeed] = useState<Feed>({ state: "loading", checkedAt: null });
  const [grades, setGrades] = useState<GradeData>({ state: "loading", dataset: null, rows: [], history: [] });
  const [weights, setWeights] = useState<ModelWeights>(() => mergeWeights(null)),
    [manual, setManual] = useState<Record<string, ManualInput>>({});
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }, []);

  useEffect(() => {
    setWeights(mergeWeights(read(WEIGHTS_KEY)));
    setManual(read(MANUAL_KEY) || {});
  }, []);

  useEffect(() => {
    let live = true;
    setProspects([]);
    setBoardError("");
    fetch("/api/final-board/live?view=base&draftClass=" + draftClass, { cache: "no-store" })
      .then(async r => {
        const data = await r.json();
        if (!r.ok) throw new Error(data?.error);
        if (!live) return;
        setProspects(
          (Array.isArray(data?.rows) ? data.rows : [])
            .filter((p: any) => isSkill(p.position))
            .map((p: any, i: number) => {
              const rank = Number(p.overallRank),
                raw = p.boardGrade ?? p.finalGrade ?? p.preDraftGrade,
                grade = raw == null || raw === "" ? null : Number(raw);
              return {
                id: String(p.id),
                pos: p.position,
                rank: Number.isFinite(rank) && rank > 0 ? rank : i + 1,
                name: p.name,
                college: p.college || "",
                grade: grade != null && Number.isFinite(grade) ? grade : null,
              };
            })
            .sort((a: Prospect, b: Prospect) => a.rank - b.rank),
        );
      })
      .catch(() => {
        if (live) setBoardError("Your Final Draft Board couldn't be loaded, so grades and best available are missing.");
      });
    return () => {
      live = false;
    };
  }, [draftClass]);

  const syncing = useRef(false);
  const sync = useCallback(
    async (live: () => boolean = () => true) => {
      if (syncing.current) return;
      syncing.current = true;
      setFeed(f => ({ ...f, state: "loading" }));
      try {
        const r = await fetch("/api/nfl-draft-results?draftClass=" + draftClass, { cache: "no-store" }),
          j = await r.json();
        if (!r.ok) throw new Error(j?.error);
        if (!live()) return;
        setPicks((Array.isArray(j?.picks) ? j.picks : []).slice().sort((a: Pick, b: Pick) => a.overall - b.overall));
        setFeed({ state: "ok", checkedAt: new Date() });
      } catch {
        if (live()) setFeed({ state: "error", checkedAt: new Date() });
      } finally {
        syncing.current = false;
      }
    },
    [draftClass],
  );
  useEffect(() => {
    let alive = true;
    const live = () => alive;
    syncing.current = false;
    setPicks([]);
    void sync(live);
    const timer =
      draftClass >= 2027
        ? setInterval(() => {
            if (!document.hidden) void sync(live);
          }, 60_000)
        : null;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
  }, [draftClass, sync]);

  const loadGrades = useCallback(
    async (season?: number) => {
      try {
        const r = await fetch("/api/nfl-player-grades" + (season ? "?season=" + season : ""), { cache: "no-store" }),
          j = await r.json();
        if (!r.ok) throw new Error(j?.error || "Could not load NFL grades");
        setGrades({
          state: "ok",
          dataset: j?.dataset || null,
          rows: Array.isArray(j?.rows) ? (j.rows as GradeRow[]) : [],
          history: Array.isArray(j?.history) ? j.history : [],
        });
      } catch (e: any) {
        setGrades(g => ({ ...g, state: "error" }));
        say(e?.message || "Could not load NFL grades");
      }
    },
    [say],
  );
  useEffect(() => {
    void loadGrades();
  }, [loadGrades]);

  const [importing, setImporting] = useState(false),
    [season, setSeason] = useState(() => latestGradedSeason());
  const fileInput = useRef<HTMLInputElement>(null);
  const importGrades = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setImporting(true);
      try {
        const body = new FormData();
        files.forEach(f => body.append("files", f));
        body.set("season", String(season));
        const r = await fetch("/api/nfl-player-grades", { method: "POST", body }),
          j = await r.json();
        if (!r.ok) throw new Error(j?.error || "NFL grade import failed");
        say(`Saved ${j.rowCount} NFL grades for ${j.season}`);
        await loadGrades(j.season);
      } catch (e: any) {
        say(e?.message || "NFL grade import failed");
      } finally {
        setImporting(false);
      }
    },
    [season, loadGrades, say],
  );

  const model = useMemo(() => buildModel({ rows: grades.rows, weights, manual }), [grades.rows, weights, manual]);
  const updateManual = useCallback(
    (team: string, change: ManualInput) => {
      setManual(m => {
        const next = { ...m, [team]: { ...m[team], ...change } };
        write(MANUAL_KEY, next);
        return next;
      });
      say(team + " QB environment updated");
    },
    [say],
  );
  const updateWeight = useCallback(
    (pos: keyof ModelWeights, key: string, value: number) => {
      setWeights(w => {
        const next = { ...w, [pos]: { ...w[pos], [key]: value } };
        write(WEIGHTS_KEY, next);
        return next;
      });
      say(pos + " model updated");
    },
    [say],
  );

  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = tabs.current,
      on = bar?.querySelector<HTMLElement>("[aria-selected=true]");
    if (bar && on) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  }, [view]);
  // Arrow keys move between tabs, as screen readers expect.
  const onTabKey = (e: React.KeyboardEvent) => {
    const i = Array.from(tabs.current?.children || []).indexOf(e.target as Element),
      n = VIEWS.length,
      to =
        e.key === "ArrowRight"
          ? (i + 1) % n
          : e.key === "ArrowLeft"
            ? (i + n - 1) % n
            : e.key === "Home"
              ? 0
              : e.key === "End"
                ? n - 1
                : -1;
    if (to < 0) return;
    e.preventDefault();
    open(VIEWS[to][0]);
    (tabs.current?.children[to] as HTMLElement | undefined)?.focus();
  };
  const open = (next: View) =>
    router.replace(next === "draft" ? "/nfl-draft-war-room" : "/nfl-draft-war-room?view=" + next, { scroll: false });
  const drafted = useMemo(() => new Set(picks.map(p => norm(p.name))), [picks]);
  const gradeLabel = grades.dataset
    ? `PFF ${grades.dataset.season} · ${model.matched}/${model.total} matched`
    : "Built-in grades";

  return (
    <div className={styles.page}>
      <div className="page-head">
        <div>
          <div className="ey">{draftClass} NFL Draft</div>
          <h1>NFL Draft War Room</h1>
          <p className="muted">Draft results, landing spots and depth charts for fantasy positions.</p>
        </div>
        {view === "draft" && (
          <button type="button" onClick={() => void sync()} disabled={feed.state === "loading"}>
            {feed.state === "loading" ? "Syncing…" : "Sync draft results"}
          </button>
        )}
        {view === "depth" && (
          <button type="button" className="ghost" disabled={importing} onClick={() => fileInput.current?.click()}>
            {importing ? "Importing…" : "Import PFF grades"}
          </button>
        )}
      </div>
      <div className="segmented" ref={tabs} onKeyDown={onTabKey} role="tablist" aria-label="War Room sections">
        {VIEWS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            tabIndex={view === key ? 0 : -1}
            aria-selected={view === key}
            className={view === key ? "active" : ""}
            onClick={() => open(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "draft" && (
        <DraftView
          draftClass={draftClass}
          prospects={prospects}
          boardError={boardError}
          picks={picks}
          drafted={drafted}
          feed={feed}
        />
      )}
      {view === "environments" && <EnvironmentsView model={model} onManual={updateManual} />}
      {view === "depth" && <DepthView model={model} gradeLabel={gradeLabel} />}
      {view === "capital" && <CapitalView />}
      {view === "settings" && (
        <SettingsView
          model={model}
          grades={grades}
          weights={weights}
          season={season}
          importing={importing}
          onSeason={setSeason}
          onImport={importGrades}
          onPickFiles={() => fileInput.current?.click()}
          onLoadSeason={loadGrades}
          onWeight={updateWeight}
          onResetWeights={() => {
            write(WEIGHTS_KEY, null);
            setWeights(mergeWeights(null));
            say("Model weights reset");
          }}
          onResetManual={() => {
            write(MANUAL_KEY, null);
            setManual({});
            say("QB inputs reset");
          }}
        />
      )}
      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        multiple
        hidden
        onChange={e => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          void importGrades(files);
        }}
      />
      {toast && (
        <div className={styles.toast} role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <WarRoom />
    </Suspense>
  );
}
