"use client";
import {
  cfbSeasonStart,
  dateKey,
  footballSeasonYear,
  inNflSeason,
  nflSeasonStart,
  weeksSince,
} from "@/lib/season-dates";
import { JERSEY_OVERRIDES } from "@/lib/jersey-overrides";
import { grade2 } from "@/lib/format-number";
import { useEffect, useMemo, useRef, useState } from "react";
import { schoolStyle } from "@/lib/school-colors";
import styles from "./home.module.css";
import { useDraftClassState } from "@/lib/use-draft-class";
import { usePlayerProfile } from "@/components/PlayerProfile";
import { useNflPlayerCard } from "@/components/NflPlayerCard";
import NextInQueueSection from "@/components/NextInQueueSection";
import StillWatchingPanel from "@/components/StillWatchingPanel";
import DraftDeclarationsPanel, { inDeclarationSeason } from "@/components/DraftDeclarationsPanel";
const ALIAS: Record<string, string> = {
  "miami fl": "miami florida",
  "miami hurricanes": "miami florida",
  mia: "miami florida",
  "miami oh": "miami ohio",
  "miami redhawks": "miami ohio",
  mizzou: "missouri",
  "missouri tigers": "missouri",
  uconn: "connecticut",
  "connecticut huskies": "connecticut",
  umass: "massachusetts",
  "massachusetts minutemen": "massachusetts",
  "nc state": "north carolina state",
  "n c state": "north carolina state",
  "north carolina state wolfpack": "north carolina state",
  usc: "southern california",
  "usc trojans": "southern california",
  "southern california trojans": "southern california",
  "ole miss": "mississippi",
  "ole miss rebels": "mississippi",
  "mississippi rebels": "mississippi",
  "sam houston": "sam houston state",
  "sam houston bearkats": "sam houston state",
  "ul monroe": "louisiana monroe",
  ulm: "louisiana monroe",
  "louisiana monroe warhawks": "louisiana monroe",
  "louisiana ragin cajuns": "louisiana",
  cal: "california",
  "california golden bears": "california",
  "byu cougars": "byu",
  "smu mustangs": "smu",
  "utep miners": "utep",
  "utsa roadrunners": "utsa",
  "fiu panthers": "fiu",
  "uab blazers": "uab",
  "ucf knights": "ucf",
  "south florida bulls": "south florida",
  usf: "south florida",
  "texas a and m": "texas aandm",
  "texas a m": "texas aandm",
  "texas aggies": "texas aandm",
  "app state": "appalachian state",
  "appalachian state mountaineers": "appalachian state",
  "western kentucky hilltoppers": "western kentucky",
  wku: "western kentucky",
};
const norm = (s: string) => {
  const x = String(s || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  return ALIAS[x] || x;
};
const POS_ORDER: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3 };
const NFL_TEAM_PALETTE: Record<string, { primary: string; secondary: string; text: string }> = {
  ARI: { primary: "#97233F", secondary: "#FFB612", text: "#FFFFFF" },
  ATL: { primary: "#A71930", secondary: "#000000", text: "#FFFFFF" },
  BAL: { primary: "#241773", secondary: "#9E7C0C", text: "#FFFFFF" },
  BUF: { primary: "#00338D", secondary: "#C60C30", text: "#FFFFFF" },
  CAR: { primary: "#0085CA", secondary: "#000000", text: "#FFFFFF" },
  CHI: { primary: "#0B162A", secondary: "#C83803", text: "#FFFFFF" },
  CIN: { primary: "#FB4F14", secondary: "#000000", text: "#101820" },
  CLE: { primary: "#311D00", secondary: "#FF3C00", text: "#FFFFFF" },
  DAL: { primary: "#003594", secondary: "#041E42", text: "#FFFFFF" },
  DEN: { primary: "#FB4F14", secondary: "#002244", text: "#101820" },
  DET: { primary: "#0076B6", secondary: "#B0B7BC", text: "#FFFFFF" },
  GB: { primary: "#203731", secondary: "#FFB612", text: "#FFFFFF" },
  HOU: { primary: "#03202F", secondary: "#A71930", text: "#FFFFFF" },
  IND: { primary: "#002C5F", secondary: "#A2AAAD", text: "#FFFFFF" },
  JAX: { primary: "#101820", secondary: "#D7A22A", text: "#FFFFFF" },
  KC: { primary: "#E31837", secondary: "#FFB81C", text: "#FFFFFF" },
  LAC: { primary: "#0080C6", secondary: "#FFC20E", text: "#FFFFFF" },
  LAR: { primary: "#003594", secondary: "#FFA300", text: "#FFFFFF" },
  LV: { primary: "#000000", secondary: "#A5ACAF", text: "#FFFFFF" },
  MIA: { primary: "#008E97", secondary: "#FC4C02", text: "#FFFFFF" },
  MIN: { primary: "#4F2683", secondary: "#FFC62F", text: "#FFFFFF" },
  NE: { primary: "#002244", secondary: "#C60C30", text: "#FFFFFF" },
  NO: { primary: "#D3BC8D", secondary: "#10181F", text: "#101820" },
  NYG: { primary: "#0B2265", secondary: "#A71930", text: "#FFFFFF" },
  NYJ: { primary: "#125740", secondary: "#000000", text: "#FFFFFF" },
  PHI: { primary: "#004C54", secondary: "#A5ACAF", text: "#FFFFFF" },
  PIT: { primary: "#FFB612", secondary: "#101820", text: "#101820" },
  SEA: { primary: "#002244", secondary: "#69BE28", text: "#FFFFFF" },
  SF: { primary: "#AA0000", secondary: "#AD995D", text: "#FFFFFF" },
  TB: { primary: "#D50A0A", secondary: "#FF7900", text: "#FFFFFF" },
  TEN: { primary: "#0C2340", secondary: "#4B92DB", text: "#FFFFFF" },
  WAS: { primary: "#5A1414", secondary: "#FFB612", text: "#FFFFFF" },
};

const CACHE_VERSION = "v4";
const ck = (k: string) => `${CACHE_VERSION}-${k}`;
const readCache = (k: string, fallback: any) => {
  try {
    const raw = localStorage.getItem(ck(k));
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const FBS_SCHOOLS = new Set(
  [
    "Penn State",
    "Georgia",
    "Ole Miss",
    "Texas",
    "LSU",
    "Oregon",
    "Auburn",
    "Illinois",
    "Kentucky",
    "Louisville",
    "Miami (FL)",
    "Mizzou",
    "Oklahoma",
    "Texas Tech",
    "Arizona State",
    "Duke",
    "Houston",
    "Indiana",
    "Iowa",
    "Northwestern",
    "Ohio State",
    "TCU",
    "Tennessee",
    "Texas A&M",
    "Alabama",
    "Arkansas",
    "California",
    "Florida",
    "Florida State",
    "Georgia Tech",
    "Kansas State",
    "Mississippi State",
    "NC State",
    "Notre Dame",
    "Oklahoma State",
    "SMU",
    "South Carolina",
    "USC",
    "Vanderbilt",
    "BYU",
    "Clemson",
    "Colorado",
    "Colorado State",
    "Fresno State",
    "Memphis",
    "Minnesota",
    "Nebraska",
    "North Dakota State",
    "North Texas",
    "Rutgers",
    "Syracuse",
    "UCLA",
    "UNLV",
    "Utah",
    "UTSA",
    "Virginia",
    "Virginia Tech",
    "Washington",
    "West Virginia",
    "Wisconsin",
    "Arizona",
    "Baylor",
    "Bowling Green",
    "Cincinnati",
    "Delaware",
    "Iowa State",
    "Kansas",
    "Liberty",
    "Louisiana Tech",
    "Michigan",
    "Michigan State",
    "Navy",
    "Purdue",
    "San Diego State",
    "South Florida",
    "Stanford",
    "Temple",
    "Texas State",
    "Tulsa",
    "UCF",
    "UConn",
    "Washington State",
    "Western Michigan",
    "Air Force",
    "Akron",
    "Appalachian State",
    "Arkansas State",
    "Army",
    "Ball State",
    "Boise State",
    "Boston College",
    "Buffalo",
    "Central Michigan",
    "Charlotte",
    "Coastal Carolina",
    "East Carolina",
    "Eastern Michigan",
    "FIU",
    "Florida Atlantic",
    "Georgia Southern",
    "Georgia State",
    "Hawaii",
    "Jacksonville State",
    "James Madison",
    "Kennesaw State",
    "Kent State",
    "Louisiana",
    "Marshall",
    "Maryland",
    "Massachusetts",
    "Miami (OH)",
    "Middle Tennessee",
    "Missouri State",
    "Nevada",
    "New Mexico",
    "New Mexico State",
    "North Carolina",
    "Northern Illinois",
    "Ohio",
    "Old Dominion",
    "Oregon State",
    "Pittsburgh",
    "Rice",
    "Sacramento State",
    "Sam Houston State",
    "San Jose State",
    "South Alabama",
    "Southern Miss",
    "Toledo",
    "Troy",
    "Tulane",
    "UAB",
    "UL Monroe",
    "Utah State",
    "UTEP",
    "Wake Forest",
    "Western Kentucky",
    "Wyoming",
  ].map(norm),
);
function teamKeys(c: any) {
  return new Set(
    [c.team?.location, c.team?.displayName, c.team?.shortDisplayName, c.team?.name, c.team?.abbreviation]
      .filter(Boolean)
      .map((x: string) => norm(x)),
  );
}
function label(c: any) {
  return c.team?.displayName || c.team?.location || c.team?.name || c.team?.shortDisplayName || "Team";
}
function logo(c: any) {
  return c.team?.logo || c.team?.logos?.[0]?.href || "";
}
function dayKey(d: string) {
  return new Date(d).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
}
function easternHour(d: string) {
  return (
    Number(
      new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(
        new Date(d),
      ),
    ) % 24
  );
}
function windowKey(d: string) {
  const h = easternHour(d);
  return h < 15 ? "Early Afternoon" : h < 19 ? "Mid-Afternoon" : h < 22 ? "Evening" : "Late Night";
}
function networkName(e: any) {
  const comp = e.competitions?.[0] || {};
  const b = (comp.broadcasts || []).flatMap((x: any) => x.names || x.media?.shortName || []).filter(Boolean);
  return b[0] || comp.geoBroadcasts?.[0]?.media?.shortName || comp.broadcast || "TBD";
}
function rankingById(rankings: any[]) {
  const has = (r: any) => Array.isArray(r?.ranks) && r.ranks.length > 0,
    poll =
      rankings.find(r => has(r) && /college football playoff/i.test(r.name || r.shortName || "")) ||
      rankings.find(r => has(r) && /AP Top 25/i.test(r.name || r.shortName || "")) ||
      rankings.find(has);
  const m: Record<string, number> = {};
  for (const x of poll?.ranks || []) {
    const id = String(x.team?.id || ""),
      n = Number(x.current || x.rank || x.ranking);
    if (id && n >= 1 && n <= 25) m[id] = n;
  }
  return m;
}
function seasonAnchor(mode: "NFL" | "CFB" | "Auto" | "Split", year = footballSeasonYear()) {
  return mode === "NFL" ? nflSeasonStart(year) : cfbSeasonStart(year);
}
// Enough weeks to reach the Super Bowl.
const SEASON_WEEKS = 25;
function currentWeekOffset(mode: "NFL" | "CFB" | "Auto" | "Split") {
  return weeksSince(seasonAnchor(mode), new Date(), SEASON_WEEKS);
}
function weekStart(offset = 0, mode: "NFL" | "CFB" | "Auto" | "Split" = "CFB", year?: number) {
  const d = seasonAnchor(mode, year);
  d.setDate(d.getDate() + Math.max(0, offset) * 7);
  return d;
}
function weekRange(offset: number, mode: "NFL" | "CFB" | "Auto" | "Split" = "CFB", year?: number) {
  const start = weekStart(offset, mode, year),
    end = new Date(start);
  end.setDate(start.getDate() + 6);
  const fmt = (d: Date) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return { start, end, startKey: fmt(start), endKey: fmt(end) };
}
function weekLabel(offset: number, mode: "NFL" | "CFB" | "Auto" | "Split" = "CFB", year?: number) {
  const { start, end } = weekRange(offset, mode, year),
    f = (d: Date) => `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
  return { title: `Week ${Math.max(0, offset) + (mode === "NFL" ? 1 : 0)}`, dates: `${f(start)} - ${f(end)}` };
}
export default function Home() {
  const { draftClass, isLocked } = useDraftClassState();
  const { openPlayer } = usePlayerProfile();
  const { openNflPlayer } = useNflPlayerCard();
  const [declSeason, setDeclSeason] = useState(false);
  useEffect(() => {
    setDeclSeason(inDeclarationSeason());
  }, []);
  const [todayLeagueGames, setTodayLeagueGames] = useState<{ nfl: boolean; cfb: boolean; loaded: boolean }>({
    nfl: false,
    cfb: false,
    loaded: false,
  });
  const [userMode, setUserMode] = useState<"Split" | "NFL" | "CFB" | null>(null);
  const [userWeek, setUserWeek] = useState<number | null>(null);
  const autoMode: "Split" | "NFL" | "CFB" = !todayLeagueGames.loaded
    ? "Split"
    : todayLeagueGames.nfl && todayLeagueGames.cfb
      ? "Split"
      : todayLeagueGames.nfl
        ? "NFL"
        : "CFB";
  // A locked class shows the college season its players were scouted in (2024 class -> 2023 games), starting at Week 1.
  const season = isLocked ? draftClass - 1 : undefined;
  const homeMode = isLocked ? "CFB" : (userMode ?? autoMode);
  const week = userWeek ?? (isLocked ? 1 : currentWeekOffset(homeMode === "Split" ? "Auto" : homeMode));
  useEffect(() => {
    setUserWeek(null);
    setDay("All");
  }, [season]);
  const setHomeMode = setUserMode;
  const setWeek = setUserWeek;
  const [nflEvents, setNflEvents] = useState<any[]>([]);
  const [nflFantasyPoints, setNflFantasyPoints] = useState<Record<string, number>>({});
  const [ownedNflPlayers, setOwnedNflPlayers] = useState<any[]>([]);
  const [nflLoading, setNflLoading] = useState(false);
  const [events, setEvents] = useState<any[]>(() => readCache("scouting-events", [])),
    [players, setPlayers] = useState<any[]>(() => readCache("scouting-players", [])),
    [rankings, setRankings] = useState<any[]>(() => readCache("scouting-rankings", [])),
    [rosters, setRosters] = useState<Record<string, any[]>>(() => readCache("scouting-rosters", {})),
    [day, setDay] = useState(() => {
      try {
        return localStorage.getItem("scouting-day") || "All";
      } catch {
        return "All";
      }
    }),
    [window, setWindow] = useState(() => {
      try {
        return localStorage.getItem("scouting-window") || "All";
      } catch {
        return "All";
      }
    }),
    [level, setLevel] = useState(() => {
      try {
        return localStorage.getItem("scouting-level") || "Both";
      } catch {
        return "Both";
      }
    }),
    [network, setNetwork] = useState(() => {
      try {
        return localStorage.getItem("scouting-network") || "All";
      } catch {
        return "All";
      }
    }),
    [minPlayers, setMinPlayers] = useState(() => {
      try {
        return Number(localStorage.getItem("scouting-min-players") || 0);
      } catch {
        return 0;
      }
    }),
    [dashboard, setDashboard] = useState<{ notes: any[]; watch: any[]; board: any[] }>({
      notes: [],
      watch: [],
      board: [],
    }),
    [dashboardLoading, setDashboardLoading] = useState(true),
    [scheduleRefreshing, setScheduleRefreshing] = useState(false),
    [scheduleRefreshMessage, setScheduleRefreshMessage] = useState(""),
    [watchToast, setWatchToast] = useState<{ text: string; error?: boolean } | null>(null),
    [addedWatchIds, setAddedWatchIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!todayLeagueGames.loaded && !season) return;
    let stale = false;
    const { startKey, endKey } = weekRange(week, homeMode, season);
    const cacheKey = `scouting-events-${startKey}`;
    try {
      const ev = readCache(cacheKey, []),
        pl = readCache("scouting-players", []),
        rk = readCache("scouting-rankings", []);
      if (ev.length || season) setEvents(ev);
      if (pl.length) setPlayers(pl);
      if (rk.length) setRankings(rk);
    } catch {}
    setNflLoading(true);
    const start = weekRange(week, homeMode, season).start;
    const dates = season
      ? []
      : Array.from({ length: 7 }, (_, i) => {
          const d = new Date(start);
          d.setDate(d.getDate() + i);
          return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
        }).filter(inNflSeason);
    Promise.all([
      fetch(`/api/college-football?start=${startKey}&end=${endKey}`, { cache: "no-store" }).then(r => r.json()),
      fetch("/api/players", { cache: "no-store" }).then(r => r.json()),
      Promise.all(
        dates.map(d =>
          fetch(`/api/nfl-football?date=${d}`, { cache: "no-store" }).then(r => (r.ok ? r.json() : { events: [] })),
        ),
      ).then(xs => xs.flatMap(x => x.events || [])),
      season
        ? { rosters: [] }
        : fetch("/api/dynasty-rosters", { cache: "no-store" })
            .then(r => r.json())
            .catch(() => ({ rosters: [] })),
    ])
      .then(([g, p, nfl, rosterData]) => {
        if (stale) return;
        const ev = g.events || [],
          rk = g.rankings || [],
          pl = Array.isArray(p) ? p : [];
        setEvents(ev);
        setRankings(rk);
        setPlayers(pl);
        setRosters({});
        setNflEvents(nfl);
        const all = Array.isArray(rosterData?.rosters) ? rosterData.rosters : [];
        const seen = new Set<string>();
        const owned = all
          .flatMap((league: any) =>
            Array.isArray(league.players)
              ? league.players.map((player: any) => ({ ...player, league: league.label || league.league }))
              : [],
          )
          .filter((player: any) => {
            const key = String(player.name || "")
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "");
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        setOwnedNflPlayers(owned);
        try {
          localStorage.setItem(ck(cacheKey), JSON.stringify(ev));
          localStorage.setItem(ck("scouting-rankings"), JSON.stringify(rk));
          localStorage.setItem(ck("scouting-players"), JSON.stringify(pl));
          localStorage.setItem("scouting-week", String(week));
        } catch {}
      })
      .finally(() => {
        if (!stale) setNflLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [week, homeMode, season, todayLeagueGames.loaded]);
  useEffect(() => {
    let cancelled = false;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const part = (type: string) => parts.find(p => p.type === type)?.value || "";
    const key = part("year") + part("month") + part("day");
    Promise.all([
      fetch(`/api/nfl-football?date=${key}`, { cache: "no-store" })
        .then(r => (r.ok ? r.json() : { events: [] }))
        .catch(() => ({ events: [] })),
      fetch(`/api/college-football?start=${key}&end=${key}`, { cache: "no-store" })
        .then(r => (r.ok ? r.json() : { events: [] }))
        .catch(() => ({ events: [] })),
    ]).then(([nfl, cfb]) => {
      if (!cancelled)
        setTodayLeagueGames({
          nfl: Array.isArray(nfl?.events) && nfl.events.length > 0,
          cfb: Array.isArray(cfb?.events) && cfb.events.length > 0,
          loaded: true,
        });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!nflEvents.length || !ownedNflPlayers.length) return;
    const completed = nflEvents.filter((g: any) => g.status?.type?.completed),
      keys = [
        ...new Set(
          completed
            .map((g: any) => {
              const w = Number(g.week?.number || g.competitions?.[0]?.week?.number || 0),
                season = Number(g.season?.year || new Date(g.date).getFullYear());
              return w > 0 ? `${season}:${w}` : null;
            })
            .filter(Boolean),
        ),
      ] as string[];
    if (!keys.length) return;
    let cancelled = false;
    Promise.all(
      keys.map(async key => {
        const [season, week] = key.split(":");
        const r = await fetch(`/api/nfl-fantasy-points?season=${season}&week=${week}`, { cache: "no-store" });
        if (!r.ok) return {};
        const data = await r.json();
        return data.points || {};
      }),
    )
      .then(rows => {
        if (!cancelled) setNflFantasyPoints(Object.assign({}, ...rows));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [nflEvents, ownedNflPlayers]);
  useEffect(() => {
    try {
      localStorage.setItem("scouting-day", day);
      localStorage.setItem("scouting-window", window);
      localStorage.setItem("scouting-level", level);
      localStorage.setItem("scouting-network", network);
      localStorage.setItem("scouting-min-players", String(minPlayers));
    } catch {}
  }, [day, window, level, network, minPlayers]);
  useEffect(() => {
    setDashboardLoading(true);
    Promise.all([
      fetch(`/api/game-notes?draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => r.json())
        .catch(() => []),
      fetch(`/api/watch-list?draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => r.json())
        .catch(() => []),
      fetch(`/api/final-board/live?view=base&draftClass=${draftClass}`, { cache: "no-store" })
        .then(r => r.json())
        .catch(() => ({ rows: [] })),
    ])
      .then(([notes, watch, board]) =>
        setDashboard({
          notes: Array.isArray(notes) ? notes : [],
          watch: Array.isArray(watch) ? watch : [],
          board: Array.isArray(board?.rows) ? board.rows : [],
        }),
      )
      .finally(() => setDashboardLoading(false));
  }, [draftClass]);
  const pollRanks = useMemo(() => rankingById(rankings), [rankings]),
    hasPoll = Object.keys(pollRanks).length > 0;
  const games = useMemo(
    () =>
      events
        .map(e => {
          const competitors = e.competitions?.[0]?.competitors || [];
          const kickoffMs = Date.parse(e.date || e.competitions?.[0]?.date || ""),
            gameState = e.status?.type?.state || e.competitions?.[0]?.status?.type?.state,
            useCurrentPoll = gameState === "pre" && Number.isFinite(kickoffMs) && kickoffMs - Date.now() < 8 * 86400000;
          const sides = competitors.map((c: any) => {
            const keys = teamKeys(c),
              prospects = players
                .filter(p => p.draft_class === draftClass && p.college && keys.has(norm(p.college)))
                .sort(
                  (a: any, b: any) =>
                    (POS_ORDER[a.position] ?? 99) - (POS_ORDER[b.position] ?? 99) ||
                    String(a.name).localeCompare(String(b.name)),
                );
            const eventRank = Number(c.curatedRank?.current ?? c.curatedRank?.rank ?? c.rank ?? 0),
              curated = Number.isInteger(eventRank) && eventRank >= 1 && eventRank <= 25 ? eventRank : null,
              polled = pollRanks[String(c.team?.id || "")],
              fbsTeam = [c.team?.location, c.team?.displayName, c.team?.shortDisplayName, c.team?.name]
                .filter(Boolean)
                .some((n: any) => FBS_SCHOOLS.has(norm(String(n)))),
              rank = useCurrentPoll ? (polled ?? (hasPoll && fbsTeam ? null : curated)) : curated,
              roster = rosters[String(c.team?.id || "")] || [];
            const withJersey = prospects.map((p: any) => {
              const target = norm(p.name),
                unwrap = (x: any) => x?.athlete || x?.player || x,
                a = roster
                  .map(unwrap)
                  .find((x: any) =>
                    [x?.fullName, x?.displayName, x?.name, [x?.firstName, x?.lastName].filter(Boolean).join(" ")]
                      .filter(Boolean)
                      .some((n: any) => norm(String(n)) === target),
                  );
              const override = JERSEY_OVERRIDES[target];
              return { ...p, jersey: p.jersey_number || override || a?.jersey || a?.uniform || a?.number || "" };
            });
            return {
              id: c.id || label(c),
              teamId: c.team?.id,
              name: label(c),
              abbreviation: c.team?.abbreviation || c.team?.shortDisplayName || label(c),
              logo: logo(c),
              rank,
              score: c.score ?? null,
              homeAway: c.homeAway,
              prospects: withJersey,
            };
          });
          const competition = e.competitions?.[0] || {};
          const rawSides = competition.competitors || [];
          const fbs = rawSides.some((x: any) =>
            [x.team?.location, x.team?.displayName, x.team?.shortDisplayName, x.team?.name]
              .filter(Boolean)
              .some((n: any) => FBS_SCHOOLS.has(norm(String(n)))),
          );
          return {
            ...e,
            sides,
            prospects: sides.flatMap((s: any) => s.prospects),
            network: networkName(e),
            level: fbs ? "FBS" : "Non-FBS",
          };
        })
        .filter(e => e.prospects.length)
        .sort((a: any, b: any) => +new Date(a.date) - +new Date(b.date)),
    [events, players, pollRanks, hasPoll, rosters, draftClass],
  );
  const days = useMemo(
    () => [
      "All",
      ...Array.from(new Set([...games.map((g: any) => dayKey(g.date)), ...nflEvents.map((g: any) => dayKey(g.date))])),
    ],
    [games, nflEvents],
  );
  const networks = useMemo(
    () => [
      "All",
      ...Array.from(new Set(games.map((g: any) => g.network).filter((x: string) => x && x !== "TBD"))).sort(),
    ],
    [games],
  );
  const maxProspects = useMemo(() => Math.max(1, ...games.map((g: any) => g.prospects.length)), [games]);
  const selectedIsSaturday = day.startsWith("Saturday");
  let visible = day === "All" ? games : games.filter((g: any) => dayKey(g.date) === day);
  if (selectedIsSaturday && window !== "All") visible = visible.filter((g: any) => windowKey(g.date) === window);
  if (level === "Top 25 Teams")
    visible = visible.filter((g: any) => g.sides.some((s: any) => Number(s.rank) >= 1 && Number(s.rank) <= 25));
  else if (level !== "Both") visible = visible.filter((g: any) => g.level === level);
  if (network !== "All") visible = visible.filter((g: any) => g.network === network);
  if (minPlayers > 0) visible = visible.filter((g: any) => g.prospects.length >= minPlayers);
  async function refreshSchedule() {
    if (scheduleRefreshing) return;
    setScheduleRefreshing(true);
    setScheduleRefreshMessage("");
    try {
      const { startKey, endKey } = weekRange(week, homeMode, season),
        cacheKey = `scouting-events-${startKey}`;
      const r = await fetch(`/api/college-football?start=${startKey}&end=${endKey}&fresh=1&t=${Date.now()}`, {
          cache: "no-store",
        }),
        g = await r.json();
      if (!r.ok) throw new Error(g?.error || g?.detail || "Could not refresh schedule.");
      const ev = Array.isArray(g?.events) ? g.events : [],
        rk = Array.isArray(g?.rankings) ? g.rankings : [];
      setEvents(ev);
      setRankings(rk);
      setRosters({});
      try {
        localStorage.setItem(ck(cacheKey), JSON.stringify(ev));
        localStorage.setItem(ck("scouting-rankings"), JSON.stringify(rk));
      } catch {}
      const ch = g?.changes,
        bits: string[] = [];
      if (ch) {
        bits.push(
          ch.kickoff
            ? ch.kickoff + " kickoff time" + (ch.kickoff === 1 ? "" : "s") + " updated"
            : "kickoff times unchanged",
        );
        bits.push(
          (g?.poll || "rankings") +
            (ch.rankChanges
              ? ": " + ch.rankChanges + " rank change" + (ch.rankChanges === 1 ? "" : "s")
              : " unchanged"),
        );
      }
      // Jersey numbers are only filled in here and in the weekly job, so opening the page never saves anything.
      if (!isLocked) {
        const saved = await fetch("/api/player-media/jerseys", { method: "POST" })
          .then(x => (x.ok ? x.json() : null))
          .then(x => (Array.isArray(x?.saved) ? x.saved : []))
          .catch(() => []);
        if (saved.length) {
          const byId = new Map<number, string>(saved.map((x: any) => [Number(x.id), String(x.jersey)]));
          setPlayers((old: any[]) =>
            old.map(p => (byId.has(Number(p.id)) ? { ...p, jersey_number: byId.get(Number(p.id)) } : p)),
          );
          bits.push(saved.length + " jersey number" + (saved.length === 1 ? "" : "s") + " added");
        }
      }
      setScheduleRefreshMessage(
        "Updated from ESPN at " +
          new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) +
          (bits.length ? " · " + bits.join(" · ") : ""),
      );
    } catch (e: any) {
      setScheduleRefreshMessage("Refresh failed: " + (e?.message || "Could not reach ESPN."));
    } finally {
      setScheduleRefreshing(false);
    }
  }
  const refreshScheduleRef = useRef(refreshSchedule);
  refreshScheduleRef.current = refreshSchedule;
  useEffect(() => {
    const onPlatformRefresh = () => void refreshScheduleRef.current();
    globalThis.addEventListener("platform-refresh", onPlatformRefresh);
    return () => globalThis.removeEventListener("platform-refresh", onPlatformRefresh);
  }, []);
  function showWatchToast(text: string, error = false) {
    setWatchToast({ text, error });
    globalThis.setTimeout(() => setWatchToast(null), 2200);
  }
  async function watchLater(g: any) {
    if (isLocked) return;
    const home = g.sides.find((s: any) => s.homeAway === "home"),
      away = g.sides.find((s: any) => s.homeAway === "away");
    try {
      const r = await fetch("/api/watch-list", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: g.id, kickoff: g.date, homeTeam: home?.name, awayTeam: away?.name, draftClass }),
      });
      if (!r.ok) throw new Error();
      setAddedWatchIds(old => new Set(old).add(String(g.id)));
      showWatchToast("Added to Watch List");
    } catch {
      showWatchToast("Could not add that game to the Watch List.", true);
    }
  }
  async function watchNow(g: any) {
    if (isLocked) return;
    const home = g.sides.find((s: any) => s.homeAway === "home"),
      away = g.sides.find((s: any) => s.homeAway === "away"),
      date = new Date(g.date).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
    const section = (s: any) =>
      s.name +
      "\n" +
      (s.prospects.length
        ? s.prospects
            .map((p: any) => "• " + (p.jersey ? "#" + p.jersey + " " : "") + p.position + " " + p.name)
            .join("\n")
        : "• No Draft Eligible Players");
    const title = (away?.name || "Team A") + " vs " + (home?.name || "Team B") + " - " + date,
      notes = section(away || g.sides[0]) + "\n\n" + section(home || g.sides[1]);
    await fetch("/api/game-notes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: g.id,
        kickoff: g.date,
        homeTeam: home?.name,
        awayTeam: away?.name,
        title,
        notes,
        draftClass,
      }),
    });
    location.href = "/game-notes";
  }
  const activeProspects = players.filter(p => p.draft_class === draftClass && p.scouting_status !== "FINISHED").length,
    watchedCount = players.filter(p => p.draft_class === draftClass && p.scouting_status === "WATCHED").length,
    needGrade = dashboard.notes.filter(n => n.need_to_grade).length,
    watchCount = dashboard.watch.filter(g => new Date(g.kickoff).getTime() >= Date.now() - 86400000).length,
    boardTop = dashboard.board.filter(r => r.overallRank != null).slice(0, 4);
  const weekOptions = Array.from({ length: isLocked ? 20 : SEASON_WEEKS }, (_, i) => i);
  const fmtWeek = (i: number) => {
    const w = weekLabel(i, homeMode, season);
    return `${homeMode === "Split" ? "" : w.title + " · "}${w.dates}${i === week && !season ? " · Current" : ""}`;
  };
  const nflGames = useMemo(
    () =>
      nflEvents
        .filter((e: any) => inNflSeason(dateKey(new Date(e.date))))
        .map((e: any) => {
          const sides = (e.competitions?.[0]?.competitors || []).map((c: any) => {
            const t = c.team || {},
              teamName = t.displayName || t.name || t.location || t.abbreviation || "Team",
              aliases = [teamName, t.location, t.shortDisplayName, t.abbreviation]
                .filter(Boolean)
                .map((x: any) => norm(String(x)));
            const rosterPlayers = ownedNflPlayers
              .filter((p: any) => {
                const rawTeam = norm(String(p.team || "")),
                  pt = rawTeam === "bucs" ? "buccaneers" : rawTeam;
                return pt && aliases.some((a: string) => a === pt);
              })
              .sort(
                (a: any, b: any) =>
                  String(a.position).localeCompare(String(b.position)) || String(a.name).localeCompare(String(b.name)),
              );
            return {
              id: t.id || t.abbreviation || teamName,
              abbreviation: String(t.abbreviation || "").toUpperCase(),
              name: teamName,
              logo: t.logo || t.logos?.[0]?.href || "",
              score: c.score ?? null,
              homeAway: c.homeAway,
              teamColor: t.color ? `#${String(t.color).replace(/^#/, "")}` : null,
              teamAlternateColor: t.alternateColor ? `#${String(t.alternateColor).replace(/^#/, "")}` : null,
              players: rosterPlayers,
            };
          });
          return {
            ...e,
            sides,
            shortName: e.name || e.shortName || sides.map((s: any) => s.name).join(" vs "),
            network: networkName(e),
          };
        })
        .sort((a: any, b: any) => +new Date(a.date) - +new Date(b.date)),
    [nflEvents, ownedNflPlayers],
  );
  const visibleNfl = useMemo(() => {
    const filtered = day === "All" ? nflGames : nflGames.filter((g: any) => dayKey(g.date) === day);
    return minPlayers > 0
      ? filtered.filter((g: any) => g.sides.reduce((n: number, s: any) => n + s.players.length, 0) >= minPlayers)
      : filtered;
  }, [nflGames, day, minPlayers]);
  const effectiveMode = homeMode;
  const nflCard = (g: any) => {
    const completed = !!g.status?.type?.completed,
      espnUrl =
        g.links?.find((x: any) => x.rel?.includes("summary"))?.href || `https://www.espn.com/nfl/game/_/gameId/${g.id}`,
      away = g.sides.find((s: any) => s.homeAway === "away") || g.sides[0],
      home = g.sides.find((s: any) => s.homeAway === "home") || g.sides[1],
      dateLabel = new Date(g.date).toLocaleString("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    return (
      <article className={styles.game} key={"nfl-" + g.id}>
        <header className={styles.gameHeader}>
          <div className={styles.gameTitle}>
            <div className="ey">{dateLabel}</div>
            <h2>
              {completed ? (
                <>
                  {away?.name || "Away"} <span className={styles.completedScore}>{away?.score ?? "—"}</span> at{" "}
                  {home?.name || "Home"} <span className={styles.completedScore}>{home?.score ?? "—"}</span>
                </>
              ) : (
                g.shortName
              )}
            </h2>
            <div className={styles.broadcast}>
              NFL{!completed && g.status?.type?.shortDetail ? " · " + g.status.type.shortDetail : ""}
              {g.network ? " · " + g.network : ""}
              {completed && (
                <>
                  {" "}
                  ·{" "}
                  <a
                    className={styles.espnInline}
                    href={espnUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open ESPN box score"
                  >
                    <img src="https://a.espncdn.com/favicon.ico" alt="ESPN" />
                  </a>
                </>
              )}
            </div>
          </div>
        </header>
        <div className={styles.matchup}>
          {g.sides.map((s: any) => (
            <section className={styles.team} key={s.id}>
              <div className={styles.teamHead}>
                <div className={styles.gameNoteTeam}>
                  {s.logo && <img src={s.logo} alt="" />}
                  <strong>{s.name}</strong>
                </div>
                <span>
                  {s.players.length} rostered player{s.players.length === 1 ? "" : "s"}
                </span>
              </div>
              {s.players.length ? (
                <div className={styles.prospects}>
                  {s.players.map((p: any) => (
                    <span
                      key={p.name}
                      className="player-badge"
                      style={{
                        backgroundColor:
                          NFL_TEAM_PALETTE[String(s.abbreviation || "").toUpperCase()]?.primary || "#263445",
                        border: `1px solid ${NFL_TEAM_PALETTE[String(s.abbreviation || "").toUpperCase()]?.secondary || "#718096"}`,
                        color: NFL_TEAM_PALETTE[String(s.abbreviation || "").toUpperCase()]?.text || "#FFFFFF",
                        padding: "4px 9px",
                        borderRadius: 999,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      {p.jersey || p.jersey_number || p.number ? `#${p.jersey || p.jersey_number || p.number} · ` : ""}
                      {p.position} ·{" "}
                      <button
                        type="button"
                        className="player-name-link"
                        style={{
                          color: "inherit",
                          textShadow: "none",
                          fontWeight: 700,
                          fontFamily: "inherit",
                          fontSize: "inherit",
                          letterSpacing: "inherit",
                          background: "transparent",
                          border: 0,
                          padding: 0,
                          lineHeight: "inherit",
                        }}
                        onClick={e => {
                          e.stopPropagation();
                          openNflPlayer({ name: p.name, position: p.position, team: p.team, sleeperId: p.playerId });
                        }}
                        aria-label={`Open ${p.name} NFL player card`}
                      >
                        {p.name}
                      </button>
                      {completed && nflFantasyPoints[p.playerId] != null ? (
                        <b className={styles.fantasyPoints} style={{ color: "inherit" }}>
                          {" "}
                          · {nflFantasyPoints[p.playerId].toFixed(1)} pts
                        </b>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : (
                <div className={styles.none}>No players from your rosters on this team</div>
              )}
            </section>
          ))}
        </div>
      </article>
    );
  };
  const weekNav = (
    <div className={styles.scheduleWeekBar}>
      <label>
        <span>SCHEDULE WEEK</span>
        <select
          value={week}
          onChange={e => {
            setWeek(Number(e.target.value));
            setDay("All");
            setWindow("All");
            setScheduleRefreshMessage("");
          }}
        >
          {weekOptions.map(i => {
            const w = weekLabel(i, homeMode);
            return (
              <option key={i} value={i}>
                {fmtWeek(i)}
              </option>
            );
          })}
        </select>
      </label>
      <div className={styles.scheduleRefreshControls}>
        <button type="button" className="ghost" onClick={() => void refreshSchedule()} disabled={scheduleRefreshing}>
          {scheduleRefreshing ? "Refreshing ESPN…" : "↻ Refresh Schedule"}
        </button>
        <small>{scheduleRefreshMessage || "Checks ESPN for updated kickoff times + rankings"}</small>
      </div>
    </div>
  );
  const onWatchList = new Set<string>([...dashboard.watch.map((w: any) => String(w.espn_event_id)), ...addedWatchIds]);
  return (
    <>
      {watchToast && (
        <div
          role="status"
          aria-live="polite"
          className={styles.nextQueueToast}
          style={watchToast.error ? { background: "#b4233b" } : undefined}
        >
          {watchToast.error ? "" : "✓ "}
          {watchToast.text}
        </div>
      )}
      {!isLocked && (
        <div className={styles.homeLeagueToggle} role="group" aria-label="Football league view">
          <button
            type="button"
            className={homeMode === "Split" ? "ghost active" : "ghost"}
            aria-pressed={homeMode === "Split"}
            aria-label="Split NFL and college football"
            title="Split view"
            onClick={() => {
              setHomeMode("Split");
              setWeek(currentWeekOffset("Auto"));
            }}
          >
            <span className={styles.splitIcon} aria-hidden="true">
              <img src="/nfl-logos/nfl.svg" alt="" />
              <i />
              <img src="/ncaa-logo.svg" alt="" />
            </span>
          </button>
          <button
            type="button"
            className={homeMode === "NFL" ? "ghost active" : "ghost"}
            aria-label="NFL"
            title="NFL"
            aria-pressed={homeMode === "NFL"}
            onClick={() => {
              setHomeMode("NFL");
              setWeek(currentWeekOffset("NFL"));
            }}
          >
            <img src="/nfl-logos/nfl.svg" alt="NFL" />
          </button>
          <button
            type="button"
            className={homeMode === "CFB" ? "ghost active" : "ghost"}
            aria-label="College football"
            title="College football"
            aria-pressed={homeMode === "CFB"}
            onClick={() => {
              setHomeMode("CFB");
              setWeek(currentWeekOffset("CFB"));
            }}
          >
            <img src="/ncaa-logo.svg" alt="College football" />
          </button>
        </div>
      )}
      <div className="page-head">
        <div>
          <div className="ey">COMMAND CENTER</div>
          <h1>Command Center</h1>
          <p className="muted">
            {homeMode === "NFL"
              ? "NFL schedule and players across your dynasty rosters."
              : isLocked
                ? `${season} college season, with the ${draftClass} class. View only.`
                : homeMode === "CFB"
                  ? "College football scouting schedule and workload."
                  : "Your football scouting and game-day hub."}
          </p>
        </div>
      </div>
      {homeMode !== "NFL" && (
        <>
          <section className={styles.dashboard}>
            <article>
              <span>Active prospects</span>
              <strong>{dashboardLoading ? "—" : activeProspects}</strong>
              <small>{dashboardLoading ? "Loading…" : watchedCount + " watched"}</small>
            </article>
            <article>
              <span>Need to Grade</span>
              <strong>{dashboardLoading ? "—" : needGrade}</strong>
              <small>
                {dashboardLoading ? "Loading…" : needGrade ? "Game notes waiting for follow-up" : "You're caught up"}
              </small>
            </article>
            <article>
              <span>Watch List</span>
              <strong>{dashboardLoading ? "—" : watchCount}</strong>
              <small>{dashboardLoading ? "Loading…" : "Upcoming saved games"}</small>
            </article>
            <article className={styles.boardSnapshot}>
              <span>Final Board snapshot</span>
              {boardTop.length ? (
                <div>
                  {boardTop.map((p: any) => (
                    <b key={p.id}>
                      #{p.overallRank} {p.position} · {p.name}
                      <em>{p.boardGrade == null ? "—" : grade2(Number(p.boardGrade))}</em>
                    </b>
                  ))}
                </div>
              ) : (
                <small>{dashboardLoading ? "Loading board…" : "No graded board yet"}</small>
              )}
            </article>
          </section>
          {declSeason && !isLocked && <DraftDeclarationsPanel players={players} draftClass={draftClass} />}
          {!isLocked && <StillWatchingPanel draftClass={draftClass} />}
          {!isLocked && <NextInQueueSection players={players} draftClass={draftClass} isLocked={isLocked} />}
        </>
      )}
      {weekNav}
      <div className={styles.filterBar}>
        <div className={styles.filters}>
          {days.map(d => (
            <button
              key={d}
              className={day === d ? "ghost active" : "ghost"}
              onClick={() => {
                setDay(d);
                setWindow("All");
              }}
            >
              {d === "All" ? "All games" : d}
            </button>
          ))}
        </div>
        <div className={styles.dropdowns}>
          {homeMode !== "NFL" && (
            <>
              <label>
                Competition
                <select value={level} onChange={e => setLevel(e.target.value)}>
                  <option>Both</option>
                  <option>Top 25 Teams</option>
                  <option>FBS</option>
                  <option>Non-FBS</option>
                </select>
              </label>
              <label>
                Network
                <select value={network} onChange={e => setNetwork(e.target.value)}>
                  {networks.map(x => (
                    <option key={x} value={x}>
                      {x === "All" ? "All networks" : x}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className={styles.miniSlider}>
            <span>
              {homeMode === "NFL" ? "Players" : "Min. prospects"}{" "}
              <strong>{minPlayers === 0 ? "Off" : minPlayers + "+"}</strong>
            </span>
            <input
              type="range"
              min="0"
              max={
                homeMode === "NFL"
                  ? Math.max(
                      1,
                      ...nflGames.map((g: any) => g.sides.reduce((n: number, s: any) => n + s.players.length, 0)),
                    )
                  : maxProspects
              }
              value={minPlayers}
              onChange={e => setMinPlayers(Number(e.target.value))}
            />
          </label>
        </div>
      </div>
      {selectedIsSaturday && (
        <div className={styles.filters}>
          {["All", "Early Afternoon", "Mid-Afternoon", "Evening", "Late Night"].map(w => (
            <button key={w} className={window === w ? "ghost active" : "ghost"} onClick={() => setWindow(w)}>
              {w === "All" ? "All Saturday" : w}
            </button>
          ))}
        </div>
      )}
      <div className={effectiveMode === "Split" ? styles.homeSplit : ""}>
        {(effectiveMode === "NFL" || effectiveMode === "Split") && (
          <section className={styles.homeLeagueSection}>
            <h2 className={styles.homeSectionTitle}>NFL</h2>
            <div className={styles.schedule}>
              {visibleNfl.map(nflCard)}
              {!visibleNfl.length && (
                <div className="card muted">
                  {nflLoading ? "Loading NFL schedule…" : "No NFL games for this selected day/week."}
                </div>
              )}
            </div>
          </section>
        )}
        {(effectiveMode === "CFB" || effectiveMode === "Split") && (
          <section className={styles.homeLeagueSection}>
            {effectiveMode === "Split" && <h2 className={styles.homeSectionTitle}>College Football</h2>}
            <div className={styles.schedule}>
              {visible.map(g => (
                <article className={styles.game} key={g.id}>
                  <header className={styles.gameHeader}>
                    <div className={styles.gameTitle}>
                      <div className="ey">
                        {new Date(g.date).toLocaleString([], {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </div>
                      <h2>
                        {g.status?.type?.completed
                          ? (() => {
                              const away = g.sides.find((s: any) => s.homeAway === "away"),
                                home = g.sides.find((s: any) => s.homeAway === "home");
                              return (
                                <>
                                  {away?.abbreviation || away?.name || "Away"}{" "}
                                  <span className={styles.completedScore}>{away?.score ?? "—"}</span> at{" "}
                                  {home?.abbreviation || home?.name || "Home"}{" "}
                                  <span className={styles.completedScore}>{home?.score ?? "—"}</span>
                                </>
                              );
                            })()
                          : g.shortName || g.name}
                      </h2>
                      <div className={styles.broadcast}>
                        {g.status?.type?.completed ? "Final" : g.status?.type?.shortDetail || "Watch on " + g.network} ·{" "}
                        {g.level}
                        {g.status?.type?.completed && g.network && g.network !== "TBD" ? " · " + g.network : ""}
                      </div>
                      {g.status?.type?.completed && (
                        <div className={styles.pastGameMeta}>
                          <a
                            href={
                              g.links?.find((x: any) => x.rel?.includes("summary"))?.href ||
                              `https://www.espn.com/college-football/game/_/gameId/${g.id}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Open ESPN box score"
                          >
                            <img className={styles.espnLogo} src="https://www.espn.com/favicon.ico" alt="ESPN" />
                          </a>
                        </div>
                      )}
                    </div>
                    <div className={styles.gameActions}>
                      {g.status?.type?.completed ? (
                        <span className="status">Final</span>
                      ) : isLocked ? (
                        <span className="status">Read-only archive</span>
                      ) : (
                        <>
                          <button className="success" onClick={() => watchNow(g)}>
                            Watch Now
                          </button>
                          {onWatchList.has(String(g.id)) ? (
                            <button className="ghost" disabled>
                              ✓ On Watch List
                            </button>
                          ) : (
                            <button className="ghost" onClick={() => watchLater(g)}>
                              Watch Later
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </header>
                  <div className={styles.matchup}>
                    {g.sides.map((s: any) => (
                      <section className={styles.team} key={s.id}>
                        <div className={styles.teamHead}>
                          <div className={styles.gameNoteTeam}>
                            {s.logo && <img src={s.logo} alt="" />}
                            {s.rank && <sup>{s.rank}</sup>}
                            <strong>{s.name}</strong>
                          </div>
                          <span>
                            {s.prospects.length} prospect{s.prospects.length === 1 ? "" : "s"}
                          </span>
                        </div>
                        {s.prospects.length ? (
                          <div className={styles.prospects}>
                            {s.prospects.map((p: any) => (
                              <button
                                key={p.id}
                                type="button"
                                className={styles.prospectButton}
                                onClick={() => openPlayer(p.id)}
                                aria-label={`Open ${p.name} player card`}
                              >
                                <span data-player-id={p.id} className="player-badge" style={schoolStyle(p.college)}>
                                  {p.jersey && <>#{p.jersey} · </>}
                                  {p.position} · {p.name}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className={styles.none}>No Draft Eligible Players</div>
                        )}
                      </section>
                    ))}
                  </div>
                </article>
              ))}
            </div>
            {!visible.length && (
              <div className="card muted">No college games currently match the {draftClass} scouting pool.</div>
            )}
          </section>
        )}
      </div>
    </>
  );
}
