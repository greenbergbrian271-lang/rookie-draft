"use client";

import { useEffect, useMemo, useState } from "react";
import NflPlayerName from "@/components/NflPlayerName";
import TradeCalculator from "./trade-calculator";
import RosterTradeIdeas from "./trade-ideas-launcher";
import MyTeamInsights from "./my-team-insights";
import ShopPlayerButton from "./shop-player-button";

type Player = { name: string; position: string; team: string; age: string; ktc: string; ktcStatus?: string };
type TradeAsset = {
  id: string;
  type: "player" | "pick";
  name: string;
  detail: string;
  value: number | null;
  valueLabel?: string;
  position?: string;
  team?: string;
  status?: string;
};
type TradePreference = "actively-shopping" | "open" | "neutral" | "reluctant" | "untouchable";
type HandcuffItem = { slot: string; name: string; team: string };
type RosterView = {
  key: string;
  label: string;
  league: string;
  leagueId: string;
  updated: string;
  source: string;
  ktcUpdatedAt?: string;
  ktcSource?: string;
  players: Player[];
  totalKtc: number;
  avgAge: number;
  starters: HandcuffItem[];
  benchPlayers: HandcuffItem[];
  startingCoverage: HandcuffItem[];
  benchCoverage: HandcuffItem[];
  bonus: HandcuffItem[];
};
type SortKey = "name" | "position" | "team" | "age" | "ktc";
type SortState = { key: SortKey; dir: "asc" | "desc" } | null;

const POS_ORDER: Record<string, number> = { QB: 1, RB: 2, WR: 3, TE: 4 };
const TRADE_PREF_OPTIONS: { value: TradePreference; label: string; short: string }[] = [
  { value: "actively-shopping", label: "Actively Shopping", short: "Shopping" },
  { value: "open", label: "Open to Trade", short: "Open" },
  { value: "neutral", label: "Neutral", short: "Neutral" },
  { value: "reluctant", label: "Reluctant", short: "Reluctant" },
  { value: "untouchable", label: "Untouchable", short: "Untouchable" },
];
function tradePrefKey(name: string) {
  return String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function posClass(pos: string) {
  const key = pos.toLowerCase().replace(/\s+/g, "-");
  return ["qb", "rb", "wr", "te", "bench"].includes(key) ? key : "other";
}
function fmtKtc(value: string) {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("en-US").format(n) : value || "—";
}
function fmtTimestamp(value?: string) {
  if (!value) return "Not refreshed";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function WrtBadge() {
  return (
    <span className="slot-icon slot-wrt" title="WR / RB / TE flex">
      <span className="slot-w">W</span>
      <span className="slot-r">R</span>
      <span className="slot-t">T</span>
    </span>
  );
}

function QwrtBadge() {
  return (
    <span className="slot-icon slot-qwrt" title="QB / WR / RB / TE superflex">
      <span className="slot-w">W</span>
      <span className="slot-r">R</span>
      <span className="slot-t">T</span>
      <span className="slot-q">Q</span>
    </span>
  );
}

function PositionBadge({ position }: { position: string }) {
  const normalized = position.toLowerCase();
  if (normalized === "flex") return <WrtBadge />;
  if (normalized === "super") return <QwrtBadge />;
  return <span className={"dynasty-pos " + posClass(position)}>{position}</span>;
}

function HandcuffList({
  title,
  items,
  coverage = false,
  note,
}: {
  title: string;
  items: HandcuffItem[];
  coverage?: boolean;
  note?: string;
}) {
  return (
    <section className="dynasty-panel">
      <div className="dynasty-panel-title">
        <div className="dynasty-panel-title-main">
          <div>
            <span className="dynasty-panel-name">{title}</span>
            {note && <em className="dynasty-panel-note">{note}</em>}
          </div>
        </div>
        <span>{items.length}</span>
      </div>
      {items.length ? (
        <div className="dynasty-handcuff-list">
          {items.map((item, i) => (
            <div className="dynasty-handcuff-row" key={title + "-" + i}>
              <PositionBadge position={item.slot || "Bench"} />
              <div className="dynasty-handcuff-copy">
                <strong>
                  <NflPlayerName name={item.name} />
                </strong>
                {!coverage && item.team && <span>{item.team}</span>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="dynasty-empty">No entries.</div>
      )}
    </section>
  );
}

function HandcuffBonusList({ items }: { items: HandcuffItem[] }) {
  const players = items.filter(item => !/^no handcuffs? found$/i.test(String(item.name || "").trim()));
  return (
    <section className="dynasty-panel dynasty-bonus-panel">
      <div className="dynasty-panel-title">
        <div className="dynasty-panel-title-main">
          <div>
            <span className="dynasty-panel-name">Handcuff Bonus Players</span>
            <em className="dynasty-panel-note">
              Extra handcuff targets that qualify beyond the core starter and bench lists
            </em>
          </div>
        </div>
        <span>{players.length} players</span>
      </div>
      {players.length ? (
        <div className="dynasty-handcuff-list dynasty-bonus-list">
          {players.map((item, i) => (
            <div className="dynasty-handcuff-row dynasty-bonus-row" key={"bonus-" + i}>
              <PositionBadge position={item.slot || "Bench"} />
              <div className="dynasty-handcuff-copy">
                <strong>
                  <NflPlayerName name={item.name} />
                </strong>
                {item.team && <span>{item.team}</span>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="dynasty-empty">No bonus handcuff targets found.</div>
      )}
    </section>
  );
}

export default function Page() {
  const [rosters, setRosters] = useState<RosterView[]>([]);
  const [tab, setTab] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"ok" | "warn">("warn");
  const [tradePreferences, setTradePreferences] = useState<Record<string, TradePreference>>({});
  const [savingPreference, setSavingPreference] = useState("");
  const [applyAllPreferences, setApplyAllPreferences] = useState<Record<string, boolean>>({});
  const [tradeAssets, setTradeAssets] = useState<{ players: TradeAsset[]; picks: TradeAsset[] }>({
    players: [],
    picks: [],
  });
  const [loadingTradeAssets, setLoadingTradeAssets] = useState(false);
  const [strengthRefreshToken, setStrengthRefreshToken] = useState(0);

  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!tab) return;
    void loadTradePreferences(tab);
    void loadTradeAssets(tab);
  }, [tab]);

  function applyRosters(next: RosterView[]) {
    setRosters(next);
    setTab(current => (next.some(r => r.key === current) ? current : next[0]?.key || ""));
  }

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/dynasty-rosters", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not load rosters");
      applyRosters((data?.rosters || []) as RosterView[]);
      if (data?.errors?.length) {
        setMessageTone("warn");
        setMessage(data.errors.join(" • "));
      }
    } catch (e: any) {
      setMessageTone("warn");
      setMessage(e?.message || "Could not load rosters");
    } finally {
      setLoading(false);
    }
  }

  async function loadTradePreferences(leagueKey: string) {
    try {
      const res = await fetch("/api/dynasty-rosters/trade-preferences?leagueKey=" + encodeURIComponent(leagueKey), {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok) setTradePreferences(data?.preferences || {});
    } catch {}
  }

  async function loadTradeAssets(leagueKey: string) {
    setLoadingTradeAssets(true);
    try {
      const res = await fetch(
        "/api/dynasty-rosters/trade?leagueKey=" + encodeURIComponent(leagueKey) + "&mineAssets=1",
        { cache: "no-store" },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not load trade assets");
      setTradeAssets(data?.myTeam?.assets || { players: [], picks: [] });
    } catch (e: any) {
      setTradeAssets({ players: [], picks: [] });
      setMessageTone("warn");
      setMessage(e?.message || "Could not load draft picks");
    } finally {
      setLoadingTradeAssets(false);
    }
  }

  async function saveTradePreference(playerName: string, preference: TradePreference, applyAllOverride?: boolean) {
    if (!tab) return;
    const key = tradePrefKey(playerName);
    const applyAllLeagues = applyAllOverride ?? Boolean(applyAllPreferences[key]);
    const previous = tradePreferences[key] || "neutral";
    setTradePreferences(current => {
      const next = { ...current };
      if (preference === "neutral") delete next[key];
      else next[key] = preference;
      return next;
    });
    setSavingPreference(key);
    try {
      const res = await fetch("/api/dynasty-rosters/trade-preferences", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leagueKey: tab, playerName, preference, applyAllLeagues }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not save trade preference");
      setTradePreferences(data?.preferences || {});
      if ((data?.appliedLeagueKeys || []).length > 1) {
        setMessageTone("ok");
        setMessage("Trade preference applied across " + data.appliedLeagueKeys.length + " leagues.");
      }
    } catch (e: any) {
      setTradePreferences(current => {
        const next = { ...current };
        if (previous === "neutral") delete next[key];
        else next[key] = previous;
        return next;
      });
      setMessageTone("warn");
      setMessage(e?.message || "Could not save trade preference");
    } finally {
      setSavingPreference(current => (current === key ? "" : current));
    }
  }

  async function refresh() {
    setRefreshing(true);
    setMessage("");
    try {
      const rosterRes = await fetch("/api/dynasty-rosters", { method: "POST" });
      const rosterData = await rosterRes.json();
      if (!rosterRes.ok && !rosterData?.rosters?.length)
        throw new Error(rosterData?.error || rosterData?.detail || "Could not refresh rosters");

      let finalData = rosterData;
      let ktcWarning = "";
      try {
        const ktcRes = await fetch("/api/dynasty-rosters/ktc", { method: "POST" });
        const ktcData = await ktcRes.json();
        if (!ktcRes.ok) throw new Error(ktcData?.error || ktcData?.detail || "Could not refresh KTC values");
        finalData = ktcData;
      } catch (e: any) {
        ktcWarning = e?.message || "KTC refresh failed";
      }

      applyRosters((finalData?.rosters || rosterData?.rosters || []) as RosterView[]);
      if (tab) void loadTradeAssets(tab);
      setStrengthRefreshToken(value => value + 1);

      const warnings = [...(rosterData?.errors || [])];
      if (ktcWarning) warnings.push("KTC: " + ktcWarning);
      const summary = finalData?.ktcMatchSummary;
      if (summary?.unmatched) warnings.push(summary.unmatched + " KTC player matches unresolved");

      setMessageTone(warnings.length ? "warn" : "ok");
      setMessage(
        warnings.length
          ? "Refresh completed with warnings: " + warnings.join(" • ")
          : "Sleeper rosters and KTC values refreshed.",
      );
    } catch (e: any) {
      setMessageTone("warn");
      setMessage(e?.message || "Could not refresh rosters + KTC");
    } finally {
      setRefreshing(false);
    }
  }

  function chooseSort(key: SortKey) {
    setSort(current =>
      current?.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" },
    );
  }

  const roster = rosters.find(r => r.key === tab) || rosters[0];
  const playerLeagueExposure = useMemo(() => {
    const map = new Map<string, { name: string; count: number; leagues: string[] }>();
    for (const item of rosters) {
      const seen = new Set<string>();
      for (const player of item.players || []) {
        const key = tradePrefKey(player.name);
        if (seen.has(key)) continue;
        seen.add(key);
        const row = map.get(key) || { name: player.name, count: 0, leagues: [] };
        row.count++;
        row.leagues.push(item.label);
        map.set(key, row);
      }
    }
    return map;
  }, [rosters]);
  const playerLeagueCounts = useMemo(
    () => Object.fromEntries([...playerLeagueExposure.entries()].map(([key, row]) => [key, row.count])),
    [playerLeagueExposure],
  );
  const currentExposure = useMemo(
    () =>
      roster
        ? (roster.players || [])
            .map(player => playerLeagueExposure.get(tradePrefKey(player.name)))
            .filter((row): row is { name: string; count: number; leagues: string[] } => Boolean(row && row.count > 1))
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
        : [],
    [roster, playerLeagueExposure],
  );
  const handcuffTag = (name: string) => {
    const key = tradePrefKey(name);
    if ((roster?.starters || []).some(i => tradePrefKey(i.name) === key)) return "Starter";
    if ((roster?.benchPlayers || []).some(i => tradePrefKey(i.name) === key)) return "Bench";
    return "";
  };
  const totalPickValue = useMemo(
    () => tradeAssets.picks.reduce((sum, p) => sum + (Number(p.value) || 0), 0),
    [tradeAssets.picks],
  );
  const tradeAssetByName = useMemo(
    () => new Map((tradeAssets.players || []).map(asset => [tradePrefKey(asset.name), asset])),
    [tradeAssets.players],
  );
  const sortedPlayers = useMemo(() => {
    if (!roster) return [];
    if (!sort) return roster.players;
    const list = [...roster.players];
    const factor = sort.dir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      if (sort.key === "age" || sort.key === "ktc") {
        const av = Number(a[sort.key]),
          bv = Number(b[sort.key]);
        const aValid = Number.isFinite(av),
          bValid = Number.isFinite(bv);
        if (aValid !== bValid) return aValid ? -1 : 1;
        if (aValid && bValid) return (av - bv) * factor;
        return a.name.localeCompare(b.name);
      }
      if (sort.key === "position") {
        const av = POS_ORDER[a.position] || 99,
          bv = POS_ORDER[b.position] || 99;
        return av === bv ? a.name.localeCompare(b.name) : (av - bv) * factor;
      }
      return (
        String(a[sort.key] || "").localeCompare(String(b[sort.key] || ""), undefined, {
          numeric: true,
          sensitivity: "base",
        }) * factor
      );
    });
    return list;
  }, [roster, sort]);

  const SortHeader = ({ label, col, center = false }: { label: string; col: SortKey; center?: boolean }) => (
    <th className={center ? "center" : ""}>
      <button
        className={"sort-header " + (sort?.key === col ? "active" : "")}
        onClick={() => chooseSort(col)}
        type="button"
      >
        <span>{label}</span>
        <span className="sort-arrow">{sort?.key === col ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  return (
    <div className="dynasty-page">
      <div className="page-head dynasty-page-head">
        <div>
          <div className="ey">Dynasty roster reference</div>
          <h1>Dynasty Rosters</h1>
          <p className="muted">
            Your team, your assets and your roster construction across each connected dynasty league.
          </p>
        </div>
        <div className="dynasty-refresh-actions">
          <button className="refresh-rosters" type="button" onClick={refresh} disabled={refreshing}>
            {refreshing ? "Refreshing rosters + KTC…" : "↻ Refresh Rosters + KTC"}
          </button>
          <RosterTradeIdeas
            leagueKey={roster?.key || tab}
            assets={tradeAssets}
            preferences={tradePreferences}
            loading={loadingTradeAssets}
          />
        </div>
      </div>

      {message && <div className={"dynasty-message " + messageTone}>{message}</div>}

      {loading && !roster ? (
        <div className="dynasty-loading">Loading roster data…</div>
      ) : (
        <>
          <div className="dynasty-tabs" role="tablist" aria-label="Dynasty leagues">
            {rosters.map(item => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={tab === item.key ? "active" : ""}
                onClick={() => {
                  setTab(item.key);
                  setSort(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {roster && (
            <>
              <div className="dynasty-meta-grid">
                <div className="dynasty-meta league">
                  <span>League</span>
                  <strong>{roster.league || roster.label}</strong>
                </div>
                <div className="dynasty-meta">
                  <span>Rostered Players</span>
                  <strong>{roster.players.length}</strong>
                </div>
                <div className="dynasty-meta">
                  <span>Total KTC Value</span>
                  <strong>{new Intl.NumberFormat("en-US").format(roster.totalKtc)}</strong>
                </div>
                <div className="dynasty-meta">
                  <span>Average Age</span>
                  <strong>{roster.avgAge ? roster.avgAge.toFixed(1) : "—"}</strong>
                </div>
                <div className="dynasty-meta updated">
                  <span>Roster Updated · {roster.source}</span>
                  <strong>{roster.updated || "—"}</strong>
                </div>
                <div className="dynasty-meta updated">
                  <span>KTC Last Updated · {roster.ktcSource || "KeepTradeCut"}</span>
                  <strong>{fmtTimestamp(roster.ktcUpdatedAt)}</strong>
                </div>
              </div>

              <MyTeamInsights leagueKey={roster.key} refreshToken={strengthRefreshToken} exposure={currentExposure} />

              <div className="dynasty-layout">
                <div className="dynasty-main-stack">
                  <section className="dynasty-panel dynasty-roster-panel">
                    <div className="dynasty-panel-title">
                      <div className="dynasty-panel-title-main">
                        <div>
                          <span className="dynasty-panel-name">Roster</span>
                          <em className="dynasty-panel-note">
                            Handcuff column: Starter or Bench (2,500+ KTC) means a rookie on that NFL team boosts that
                            player. ⇄ syncs a trade preference to every league you own that player in
                          </em>
                        </div>
                      </div>
                      <span>
                        {roster.players.length} players · click any column to sort · preferences feed Trade Ideas
                      </span>
                    </div>
                    <div className="dynasty-table-wrap">
                      <table className="dynasty-roster-table">
                        <thead>
                          <tr>
                            <SortHeader label="Player Name" col="name" />
                            <SortHeader label="Position" col="position" center />
                            <SortHeader label="Team" col="team" />
                            <SortHeader label="Age" col="age" center />
                            <SortHeader label="KTC Value" col="ktc" center />
                            <th className="center trade-pref-head">Handcuff</th>
                            <th className="center trade-pref-head">Trade Preference</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sortedPlayers.map((p, i) => {
                            const hasKtc = Number.isFinite(Number(p.ktc));
                            return (
                              <tr key={p.name + "-" + i}>
                                <td>
                                  <strong>
                                    <NflPlayerName name={p.name} position={p.position} />
                                  </strong>
                                  {tradeAssetByName.get(tradePrefKey(p.name)) && (
                                    <ShopPlayerButton
                                      leagueKey={roster.key}
                                      asset={tradeAssetByName.get(tradePrefKey(p.name))!}
                                    />
                                  )}
                                </td>
                                <td>
                                  <PositionBadge position={p.position} />
                                </td>
                                <td>{p.team || "—"}</td>
                                <td>{p.age || "—"}</td>
                                <td className="ktc">
                                  {hasKtc ? (
                                    fmtKtc(p.ktc)
                                  ) : (
                                    <span
                                      className="ktc-missing"
                                      title="No KTC match found after the latest KTC refresh. The player name was checked using normalized names, aliases, and first/last-name matching."
                                    >
                                      N/A <span className="ktc-help">?</span>
                                    </span>
                                  )}
                                </td>
                                <td>
                                  {handcuffTag(p.name) ? (
                                    <span className={"dynasty-tag " + handcuffTag(p.name).toLowerCase()}>
                                      {handcuffTag(p.name)}
                                    </span>
                                  ) : (
                                    <span className="dynasty-dash">—</span>
                                  )}
                                </td>
                                <td className="trade-pref-cell">
                                  <div className="trade-pref-stack">
                                    <select
                                      className={
                                        "trade-pref-select pref-" +
                                        (tradePreferences[tradePrefKey(p.name)] || "neutral")
                                      }
                                      value={tradePreferences[tradePrefKey(p.name)] || "neutral"}
                                      disabled={savingPreference === tradePrefKey(p.name)}
                                      onChange={e =>
                                        void saveTradePreference(p.name, e.target.value as TradePreference)
                                      }
                                      aria-label={"Trade preference for " + p.name}
                                    >
                                      {TRADE_PREF_OPTIONS.map(option => (
                                        <option key={option.value} value={option.value}>
                                          {option.label}
                                        </option>
                                      ))}
                                    </select>
                                    {(playerLeagueCounts[tradePrefKey(p.name)] || 0) > 1 && (
                                      <button
                                        type="button"
                                        className={
                                          "trade-pref-sync " +
                                          (applyAllPreferences[tradePrefKey(p.name)] ? "active" : "")
                                        }
                                        aria-pressed={Boolean(applyAllPreferences[tradePrefKey(p.name)])}
                                        aria-label={"Apply " + p.name + "'s trade preference to all leagues"}
                                        title={"Apply to all " + playerLeagueCounts[tradePrefKey(p.name)] + " leagues"}
                                        onClick={() => {
                                          const key = tradePrefKey(p.name);
                                          const next = !applyAllPreferences[key];
                                          setApplyAllPreferences(current => ({ ...current, [key]: next }));
                                          if (next)
                                            void saveTradePreference(p.name, tradePreferences[key] || "neutral", true);
                                        }}
                                      >
                                        ⇄
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="dynasty-panel dynasty-picks-panel">
                    <div className="dynasty-panel-title">
                      Draft Picks
                      <span>
                        {tradeAssets.picks.length} picks · {new Intl.NumberFormat("en-US").format(totalPickValue)} total
                        KTC value
                      </span>
                    </div>
                    <div className="dynasty-table-wrap dynasty-picks-wrap">
                      <table className="dynasty-roster-table dynasty-picks-table">
                        <thead>
                          <tr>
                            <th>Pick</th>
                            <th>Ownership</th>
                            <th className="center">KTC Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {loadingTradeAssets ? (
                            <tr>
                              <td colSpan={3} className="dynasty-picks-empty">
                                Loading picks…
                              </td>
                            </tr>
                          ) : tradeAssets.picks.length ? (
                            tradeAssets.picks.map(p => (
                              <tr key={p.id}>
                                <td>
                                  <strong>{p.name}</strong>
                                </td>
                                <td>{p.detail || "Own pick"}</td>
                                <td className="ktc">{p.value == null ? "N/A" : fmtKtc(String(p.value))}</td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={3} className="dynasty-picks-empty">
                                No valued future picks found.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <HandcuffBonusList items={roster.bonus} />
                </div>

                <aside className="dynasty-side">
                  <HandcuffList title="Starters to Handcuff" items={roster.starters} />
                  <HandcuffList title="Bench Players to Handcuff" items={roster.benchPlayers} />
                  <HandcuffList
                    title="Starting Handcuffs"
                    items={roster.startingCoverage}
                    coverage
                    note="NFL teams covered by your starters"
                  />
                  <HandcuffList
                    title="Bench Handcuffs"
                    items={roster.benchCoverage}
                    coverage
                    note="NFL teams covered by 2,500+ KTC bench players"
                  />
                </aside>
              </div>

              <TradeCalculator leagueKey={roster.key} />
            </>
          )}
        </>
      )}

      <style jsx global>{`
      .dynasty-page{max-width:1500px;margin:0 auto}
      .dynasty-page-head{margin-bottom:10px;align-items:center}
      .dynasty-page-head p{max-width:760px;margin:4px 0 0}
      .dynasty-refresh-actions{display:flex;gap:8px;align-items:center}
      .refresh-rosters{min-width:168px;white-space:nowrap}
      
      .refresh-ktc{background:#193d6a;border-color:#315f95}
      .refresh-rosters:disabled,.refresh-ktc:disabled{opacity:.65;cursor:wait}
      .dynasty-message{margin:0 0 12px;padding:9px 12px;border-radius:var(--radius-sm);font-size:12px;font-weight:800}
      .dynasty-message.ok{background:#123b2c;border:1px solid #247a55;color:#bff4d7}
      .dynasty-message.warn{background:#33291a;border:1px solid #725b2d;color:#f8dfaa}
      .dynasty-loading{padding:34px;text-align:center;color:var(--muted);background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-md)}
      .dynasty-tabs{display:flex;gap:8px;overflow:auto;padding:3px 0 12px;margin-bottom:8px}
      .dynasty-tabs button{flex:0 0 auto;background:var(--panel2);border:1px solid var(--line-strong);color:#b9c9df;border-radius:var(--radius-sm);padding:9px 13px}
      .dynasty-tabs button:hover{background:var(--surface-hover);color:#fff}
      .dynasty-tabs button.active{background:var(--surface-hover);border:1px solid var(--cyan);color:var(--text);box-shadow:none}
      .dynasty-meta-grid{display:grid;grid-template-columns:minmax(220px,1.35fr) repeat(3,minmax(125px,.68fr)) repeat(2,minmax(205px,1fr));gap:10px;margin-bottom:14px}
      .dynasty-meta{min-width:0;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:var(--radius-md);padding:12px 14px}
      .dynasty-meta span{display:block;color:var(--muted);font-size:10px;font-weight:950;letter-spacing:.08em;text-transform:uppercase;margin-bottom:5px}
      .dynasty-meta strong{display:block;font-size:18px;line-height:1.2;overflow:hidden;text-overflow:ellipsis}
      .dynasty-meta.updated strong{font-size:13px;color:var(--text);white-space:nowrap}
      .dynasty-layout{display:grid;grid-template-columns:minmax(620px,1.55fr) minmax(320px,.8fr);gap:14px;align-items:start}
      .dynasty-main-stack{display:grid;gap:14px;min-width:0}
      .dynasty-panel{overflow:hidden;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-md)}
      .dynasty-panel-title{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#4285f4;color:#fff;padding:10px 12px;font-size:13px;font-weight:950;letter-spacing:.02em}
      .dynasty-panel-title span{font-size:11px;font-weight:850;color:var(--text)}
      .dynasty-roster-panel{position:relative}
      .dynasty-table-wrap{max-height:calc(100vh - 255px);overflow:auto}
      .dynasty-roster-table{width:100%;border-collapse:separate;border-spacing:0;font-family:Calibri,Arial,sans-serif;font-size:13px}
      .dynasty-roster-table th{position:sticky;top:0;z-index:2;background:var(--panel2);color:#b9c9df;text-align:left;padding:0;border-bottom:1px solid var(--line-strong);font-size:10px;letter-spacing:.06em;text-transform:uppercase}
      .dynasty-roster-table th.center .sort-header{justify-content:center}
      .sort-header{width:100%;display:flex;align-items:center;justify-content:flex-start;gap:6px;background:transparent!important;border:0!important;border-radius:0!important;color:#b9c9df!important;padding:9px 11px;font-size:10px;letter-spacing:.06em;text-transform:uppercase}
      .sort-header:hover,.sort-header.active{color:#fff!important;background:var(--line)!important}
      .sort-arrow{font-size:10px;opacity:.8}
      .dynasty-roster-table th:nth-child(2),.dynasty-roster-table th:nth-child(4),.dynasty-roster-table th:nth-child(5),.dynasty-roster-table th:nth-child(6),
      .dynasty-roster-table td:nth-child(2),.dynasty-roster-table td:nth-child(4),.dynasty-roster-table td:nth-child(5),.dynasty-roster-table td:nth-child(6),.dynasty-roster-table th:nth-child(7),.dynasty-roster-table td:nth-child(7){text-align:center}
      .dynasty-roster-table td{padding:8px 11px;border-bottom:1px solid #18304f;color:var(--text)}
      .dynasty-roster-table tbody tr:nth-child(odd) td{background:var(--panel)}
      .dynasty-roster-table tbody tr:nth-child(even) td{background:var(--panel2)}
      .dynasty-roster-table tbody tr:hover td{background:var(--surface-hover)}
      .dynasty-roster-table tbody tr:last-child td{border-bottom:0}
      .dynasty-roster-table td:first-child strong{font-size:13px}
      .dynasty-roster-table .ktc{font-weight:950;font-variant-numeric:tabular-nums;color:#fff}
      .trade-pref-head{padding:9px 11px!important;white-space:nowrap}
      .trade-pref-cell{min-width:160px}
      .trade-pref-stack{display:flex;align-items:center;justify-content:center;gap:6px}
      .trade-pref-select{width:142px;height:30px;border-radius:var(--radius-sm);border:1px solid var(--line-strong);background:var(--panel2);color:var(--text);padding:0 8px;font-size:10px;font-weight:900;outline:none}
      .trade-pref-select:disabled{opacity:.6}
      .trade-pref-select.pref-actively-shopping{border-color:#2c946d;background:#103b30;color:#98f0c8}
      .trade-pref-select.pref-open{border-color:#2d7190;background:var(--surface-hover);color:#94dcff}
      .trade-pref-select.pref-neutral{border-color:var(--line-strong);background:var(--panel2);color:var(--text)}
      .trade-pref-select.pref-reluctant{border-color:#8a6c25;background:#352d18;color:var(--yellow)}
      .trade-pref-select.pref-untouchable{border-color:#854355;background:#3b1d29;color:#ffb4c1}
      .trade-pref-sync{display:grid;place-items:center;width:30px;height:30px;padding:0;border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--panel2);color:var(--muted);font-size:15px;font-weight:950;line-height:1}
      .trade-pref-sync:hover{border-color:#5b7fa9;color:#fff;background:var(--surface-hover)}
      .trade-pref-sync.active{background:var(--surface-hover);border:1px solid var(--cyan);color:var(--text);box-shadow:none}
      .dynasty-panel-title-main{display:flex;align-items:center;gap:10px;min-width:0}
      .dynasty-panel-name{font-size:13px!important;color:#fff!important}
      .trade-pref-legend{font-size:10px!important;color:#d7e7ff!important;font-weight:800!important;letter-spacing:0!important;text-transform:none!important;white-space:normal}
      .dynasty-picks-wrap{max-height:none}
      .dynasty-bonus-panel{min-height:170px}
      .dynasty-bonus-list{display:grid;grid-template-columns:1fr}
      .dynasty-bonus-row{grid-template-columns:68px minmax(0,1fr);min-height:52px;padding:8px 12px}
      .dynasty-bonus-row .dynasty-pos,.dynasty-bonus-row .slot-icon{justify-self:start}
      .dynasty-picks-table th{padding:9px 11px}
      .dynasty-picks-table th:nth-child(3),.dynasty-picks-table td:nth-child(3){text-align:center}
      .dynasty-picks-empty{text-align:center!important;color:var(--muted)!important;padding:18px!important}
      .ktc-missing{display:inline-flex;align-items:center;gap:5px;color:#b9c9df;cursor:help}
      .ktc-help{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border:1px solid #557297;border-radius:50%;font-size:10px;color:var(--muted)}
      .dynasty-side{display:grid;gap:12px}
      .dynasty-handcuff-list{display:grid}
      .dynasty-handcuff-row{display:grid;grid-template-columns:68px minmax(0,1fr);gap:10px;align-items:center;min-height:48px;padding:7px 10px;border-bottom:1px solid #18304f}
      .dynasty-handcuff-row:nth-child(even){background:var(--panel2)}
      .dynasty-handcuff-row:last-child{border-bottom:0}
      .dynasty-handcuff-copy{min-width:0;display:flex;align-items:baseline;justify-content:space-between;gap:10px}
      .dynasty-handcuff-copy strong{font-size:13px;white-space:normal}
      .dynasty-handcuff-copy span{flex:0 0 auto;color:var(--muted);font-size:11px;font-weight:800}
      .dynasty-pos{display:inline-flex;min-width:45px;justify-content:center;align-items:center;border-radius:6px;padding:5px 7px;color:var(--sidebar);font-size:11px;font-weight:950;line-height:1}
      .dynasty-pos.qb{background:var(--pos-qb);color:#fff}
      .dynasty-pos.rb{background:var(--pos-rb)}
      .dynasty-pos.wr{background:var(--pos-wr)}
      .dynasty-pos.te{background:var(--pos-te)}
      .dynasty-pos.bench{background:var(--pos-rb)}
      .dynasty-pos.other{background:#4595d2;color:#fff}
      .slot-icon{display:grid;overflow:hidden;border-radius:var(--radius-sm);border:1px solid rgba(255,255,255,.08);box-shadow:0 0 0 1px rgba(4,18,35,.18);color:#08213d;font-size:12px;font-weight:950;line-height:1}
      .slot-icon span{display:flex;align-items:center;justify-content:center}
      .slot-wrt{grid-template-columns:repeat(3,1fr);width:60px;height:32px}
      .slot-qwrt{grid-template-columns:repeat(2,1fr);grid-template-rows:repeat(2,1fr);width:60px;height:44px}
      .slot-w{background:var(--pos-wr)}
      .slot-r{background:var(--pos-rb)}
      .slot-t{background:var(--pos-te)}
      .slot-q{background:var(--pos-qb);color:#08213d}
      .dynasty-empty{padding:16px;color:var(--muted);font-size:12px}
      @media(max-width:1280px){
        .dynasty-meta-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
        .dynasty-meta.league{grid-column:span 2}
      }
      @media(max-width:1180px){
        .dynasty-layout{grid-template-columns:1fr}
        .dynasty-roster-panel{position:static}
        .dynasty-table-wrap{max-height:none}
        .dynasty-side{grid-template-columns:repeat(2,minmax(0,1fr))}
      }
      @media(max-width:780px){
        .dynasty-page-head{display:block}
        .dynasty-refresh-actions{margin-top:12px;flex-wrap:wrap}
        .refresh-rosters{flex:1 1 180px}
        .dynasty-meta-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
        .dynasty-meta.league,.dynasty-meta.updated{grid-column:1/-1}
        .dynasty-side{grid-template-columns:1fr}
        .dynasty-table-wrap{overflow-x:auto}
        .dynasty-roster-table{min-width:780px}
        .dynasty-handcuff-copy{display:block}
        .dynasty-handcuff-copy span{display:block;margin-top:2px}
      }

      .dynasty-page .dynasty-panel{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius-sm)}
      .dynasty-panel-title{background:var(--panel2)!important;border-bottom:1px solid var(--line);color:#fff!important;padding:9px 12px!important}
      .dynasty-panel-title>span{color:var(--muted)!important;font-size:10px!important;font-weight:700!important;white-space:nowrap}
      .dynasty-panel-name{font-size:12px!important;text-transform:uppercase;letter-spacing:.05em;font-weight:900!important;color:#fff!important}
      .dynasty-panel-note{display:block;margin-top:2px;color:var(--muted);font-size:10px;font-style:normal;font-weight:600;letter-spacing:0;text-transform:none}
      .dynasty-tabs button{padding:8px 12px;font-size:11px}
      .dynasty-meta{background:var(--panel2);border:1px solid var(--line);border-radius:var(--radius-sm);padding:8px 10px}
      .dynasty-meta span{color:var(--muted);font-size:10px;letter-spacing:.05em;font-weight:700;margin-bottom:3px}
      .dynasty-meta strong{font-size:14px}
      .dynasty-meta.updated strong{font-size:12px}
      .dynasty-roster-table{font-family:inherit;font-size:12px}
      .dynasty-roster-table th{background:var(--panel);color:var(--muted);border-bottom:1px solid #18304f;font-size:10px;letter-spacing:0}
      .sort-header{color:var(--muted)!important;font-size:10px;letter-spacing:0;padding:7px 10px}
      .sort-header:hover,.sort-header.active{color:var(--cyan)!important;background:transparent!important}
      .dynasty-roster-table td{padding:7px 10px}
      .dynasty-roster-table td:first-child strong{font-size:12px}
      .dynasty-roster-table .ktc{font-weight:700}
      .dynasty-pos{min-width:34px;border-radius:6px;padding:3px 6px;font-size:10px;font-weight:900;background:#1b2f4d;color:#cfe0f5}
      .dynasty-pos.qb{background:#5a2a3d;color:#ffc3d2}
      .dynasty-pos.rb,.dynasty-pos.bench{background:#1f4d3d;color:#a8f0d0}
      .dynasty-pos.wr{background:#1f3f6b;color:#b7d4ff}
      .dynasty-pos.te{background:#5a4620;color:#ffe0a0}
      .dynasty-pos.other{background:#33305a;color:#d4ceff}
      .slot-icon{border-radius:6px;color:var(--text);font-size:10px;width:44px!important;height:auto!important;min-height:26px;background:#33305a;border:0;box-shadow:none}
      .slot-wrt,.slot-qwrt{height:auto}
      .slot-w{background:#1f3f6b;color:#b7d4ff}.slot-r{background:#1f4d3d;color:#a8f0d0}.slot-t{background:#5a4620;color:#ffe0a0}.slot-q{background:#5a2a3d;color:#ffc3d2}
      .dynasty-tag{display:inline-block;padding:3px 8px;border-radius:999px;font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.05em}
      .dynasty-tag.starter{background:var(--line);color:#b9dcff;border:1px solid var(--line-strong)}
      .dynasty-tag.bench{background:#2d3a1c;color:#d6f0a0;border:1px solid #556b2e}
      .dynasty-dash{color:#4d6485}
      .dynasty-handcuff-row{grid-template-columns:44px minmax(0,1fr);min-height:42px;padding:6px 12px}
      .dynasty-bonus-row{grid-template-columns:44px minmax(0,1fr);min-height:42px;padding:6px 12px}
      .dynasty-handcuff-copy strong{font-size:12px}
      .dynasty-empty{padding:14px;font-size:11px;color:#6f89aa}
    `}</style>
    </div>
  );
}
