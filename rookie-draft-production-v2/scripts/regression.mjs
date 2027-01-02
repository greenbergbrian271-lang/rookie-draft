import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
const checks = [
  [
    "lib/draft-declarations-priority.ts",
    /to \(enter\|declare for\) the \(20\\d\\d \)\?\(nfl \)\?draft/,
    "'plans to enter' only means declaring when the draft follows (not the portal)",
  ],
  [
    "lib/draft-declarations-priority.ts",
    /transfer_\?portal/,
    "@TransferPortal / #TransferPortal posts count as the transfer portal",
  ],
  [
    "lib/draft-declarations-auto.ts",
    /if\(isPortalEntry\(findingText\(r\)\)\)return null/,
    "a finding that mentions the portal is never auto-declared",
  ],
  [
    "app/api/draft-declarations/priority-sources/route.ts",
    /searchBackSource/,
    "priority sources can search back through older posts",
  ],
  [
    "lib/draft-declarations-auto.ts",
    /priorityMatches\(draftClass/,
    "overnight check reads the user's priority sources before the web search",
  ],
  [
    "app/api/draft-declarations/scan/route.ts",
    /priorityMatches\(/,
    "popup scan reads the user's priority sources before the web search",
  ],
  [
    "vercel.json",
    /"\/api\/cron\/all-star-invites",\s*"schedule": "30 7 \* 12,1,2 \*"/,
    "nightly all-star invite check scheduled Dec–Feb, before declarations",
  ],
  [
    "app/api/all-star-games/check/route.ts",
    /runAllStarCheck/,
    "button and nightly all-star check share one implementation",
  ],
  ["lib/all-star-check.ts", /parseInviteTables/, "invite check reads the bowl's player table row by row"],
  ["lib/all-star-check.ts", /if\(!dryRun\)await saveInvite/, "invite dry run never writes"],
  [
    "vercel.json",
    /"\/api\/cron\/draft-declarations",\s*"schedule": "0 8 \* 12,1 \*"/,
    "overnight declarations check scheduled nightly Dec–Jan",
  ],
  [
    "vercel.json",
    /declaration-sources\?slot=14"[\s\S]*declaration-sources\?slot=17"[\s\S]*declaration-sources\?slot=20"[\s\S]*declaration-sources\?slot=23"/,
    "Automatic Search's quick version runs through the day",
  ],
  [
    "lib/draft-declarations-auto.ts",
    /searchCutoff\(state\.startedAt\)/,
    "every Automatic Search covers everyone, not just players unsearched for a day",
  ],
  [
    "components/DraftDeclarationsModal.tsx",
    /draft-declarations\/recheck/,
    "returning players can be re-checked on demand",
  ],
  [
    "app/api/draft-declarations/scan/route.ts",
    /draft-declarations-scan/,
    "popup scan and overnight check share one rule set",
  ],
  [
    "lib/draft-declarations-auto.ts",
    /searchHeadlines\(draftClass, day\(HEADLINE_DAYS\)/,
    "daytime searches use a fixed number of news requests, not one per player",
  ],
  ["lib/draft-declarations-auto.ts", /draft_declaration_pending/, "overnight findings are queued for review"],
  ["lib/backup-data.ts", /historical_rankings/, "backup covers historical rankings"],
  ["lib/backup-data.ts", /archived_players/, "backup covers archived players"],
  ["lib/backup-data.ts", /pff_player_records/, "backup covers PFF import data"],
  ["lib/backup-data.ts", /SETTINGS_EXCLUDED_KEYS=\[[^\]]*"integrations"/, "backup excludes integrations settings"],
  ["lib/backup-data.ts", /no such table/, "backup tolerates lazily created tables"],
  [
    "app/api/cron/critical-backup/route.ts",
    /readTables\(q,CORE_TABLES,true\)/,
    "nightly backup reads the full core table list",
  ],
  [
    "app/api/cron/critical-backup/route.ts",
    /status:500/,
    "nightly backup reports partial or unstored backups as failures",
  ],
  ["proxy.ts", /Cross-site write blocked/, "same-origin write protection"],
  ["proxy.ts", /Owner authentication required/, "owner authentication protection"],
  ["lib/turso.ts", /create table if not exists audit_log/i, "audit schema"],
  ["lib/turso.ts", /create table if not exists draft_class_context/i, "draft-class season context schema"],
  ["lib/turso.ts", /create table if not exists player_identity_aliases/i, "canonical identity schema"],
  ["lib/turso.ts", /player_uid/i, "stable player UID"],
  ["app/api/data-health/route.ts", /buildBoardGradeRows/, "data health uses centralized grade engine"],
  ["components/PlayerImage.tsx", /player-headshot/, "resilient player image fallback"],
  ["lib/player-comps.ts", /draft capital is NOT a matching feature/, "player comps never match on draft capital"],
  ["lib/player-comps.ts", /e\.draftClass<t\.draftClass/, "player comps only use earlier classes"],
  ["app/scouting-glossary/page.tsx", /<CompWeightsPanel\/>/, "comp weights editor on the scouting glossary"],
  ["app/api/player-comps/weights/route.ts", /Weights must add up to 100%/, "comp weights validated to 100%"],
  [
    "lib/player-comps.ts",
    /MISSING_PRIOR/,
    "comps shrink thin candidates instead of letting them win on fewer features",
  ],
  ["lib/player-comps.ts", /allCompProfiles/, "analytics-only comp profiles feed the comp pool"],
  ["lib/comp-profiles/index.ts", /compProfiles2025/, "2025 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2021/, "2021 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2020/, "2020 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2019/, "2019 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2018/, "2018 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2017/, "2017 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2016/, "2016 analytics-only profiles registered"],
  [
    "lib/player-comps.ts",
    /THIN_GAMES=6,THIN_FACTOR=\.8/,
    "comps with a player under 6 college games are loosened and labelled thin sample",
  ],
  [
    "scripts/build-comp-profiles.py",
    /copy_cols/,
    "comp profile builder can replace junk PFF values from another column",
  ],
  ["lib/comp-profiles/index.ts", /compProfiles2024/, "2024 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2023/, "2023 analytics-only profiles registered"],
  ["lib/comp-profiles/index.ts", /compProfiles2022/, "2022 analytics-only profiles registered"],
  ["lib/comp-profiles/overlays/index.ts", /compOverlays2022/, "2022 analytics overlay registered (comp-only)"],
  ["lib/player-comps.ts", /overlayIndex/, "comp overlays fill missing labels without overriding site data"],
  ["components/PlayerComps.tsx", /Analytics-only profile/, "analytics-only comps are labeled on the card"],
  ["app/nav.tsx", /\/comps-database/, "Comps Database in the navigation"],
  ["app/comps-database/page.tsx", /<CompsDatabase\/>/, "Comps Database page"],
  ["app/api/comps-database/matches/route.ts", /buildMatches/, "comps database: all possible comps for a player"],
  ["lib/player-comps.ts", /export function findCompsForKey/, "comps for players already in the pool"],
  [
    "app/api/comps-database/reverse/route.ts",
    /buildReverse/,
    "comps database: later-class players that remind you of a pool player",
  ],
  ["components/CompsDatabase.tsx", /DEFAULT_MIN=70/, "reverse-match minimum defaults to 70% (adjustable)"],
  ["lib/player-comps-server.ts", /loadProspectTargets/, "2027+ prospects load in bulk for reverse matching"],
  [
    "lib/player-comps.ts",
    /LOWER_IS_BETTER=new Set\(\["drop","twp","int_rate","forty"\]\)/,
    "comp trait labels treat a lower 40-yard dash as better",
  ],
  ["lib/comp-outcomes.ts", /pass_yd:\.04.*rec:1/, "player comp outcomes score standard PPR"],
  ["app/api/player-comps/route.ts", /saveOverride/, "player comp pin/exclude overrides"],
  [
    "components/PlayerProfile.tsx",
    /tab==="Pro Comps"&&<div className="profile-pane"><PlayerComps/,
    "Pro Comps tab on the player card",
  ],
  [
    "app/globals.css",
    /Player card: contain everything except the tab bar/,
    "player card mobile containment (only the tab bar scrolls sideways)",
  ],
  ["components/PlayerProfile.tsx", /profile-tabs button\.active/, "active card tab scrolls into view"],
  ["components/PlayerComps.tsx", /sleepercdn\.com\/content\/nfl\/players/, "NFL headshots next to each comp"],
  ["app/scouting/QBScoutingWorkspace.tsx", /tab==="Comps"&&<PlayerComps/, "player comps tab in QB scouting"],
  ["app/scouting/RBScoutingWorkspace.tsx", /tab==="Comps"&&<PlayerComps/, "player comps tab in RB scouting"],
  ["app/scouting/WRScoutingWorkspace.tsx", /tab==="Comps"&&<PlayerComps/, "player comps tab in WR scouting"],
  ["app/scouting/TEScoutingWorkspace.tsx", /tab==="Comps"&&<PlayerComps/, "player comps tab in TE scouting"],
  ["components/NextInQueueSection.tsx", /Next in Queue by Position/, "homepage next-in-queue section"],
  ["app/page.tsx", /NextInQueueSection/, "homepage renders next-in-queue section"],
  ["app/page.tsx", /Refresh Schedule/, "homepage has live schedule refresh control"],
  [
    "app/page.tsx",
    /"\/api\/player-media\/jerseys",\{method:"POST"\}/,
    "homepage Refresh fills in missing jersey numbers",
  ],
  [
    "app/api/cron/college-football-weekly/route.ts",
    /fillMissingJerseys/,
    "weekly schedule job fills in missing jersey numbers",
  ],
  [
    "app/api/college-football/route.ts",
    /fresh\?\[\]:\(await cacheGet/,
    "college-football refresh bypasses schedule cache",
  ],
  [
    "app/api/college-football/route.ts",
    /rankings=fresh\?\[\]:\(await cacheGet/,
    "college-football refresh bypasses rankings cache",
  ],
  ["components/PlayerProfile.tsx", /Timeline/, "prospect timeline tab"],
  ["components/PlayerProfile.tsx", /Refresh Summary/, "AI summary freshness control"],
  ["app/api/player-profile/route.ts", /buildTimeline/, "player profile timeline backend"],
  ["app/api/player-profile/route.ts", /refresh-summary/, "AI summary refresh backend"],
  [
    "app/api/data-health/route.ts",
    /provisional-scouting-grade/,
    "data health flags provisional zero-game scouting grades",
  ],
  ["app/api/grades/explain/route.ts", /buildBoardGradeRows/, "Explain Grade uses centralized grade engine"],
  ["app/api/grades/explain/route.ts", /Zero-game fallback/, "Explain Grade documents universal zero-game fallback"],
  ["app/scouting/QBScoutingWorkspace.tsx", /zeroGamesOnly/, "QB scouting has zero-games filter"],
  ["app/scouting/RBScoutingWorkspace.tsx", /zeroGamesOnly/, "RB scouting has zero-games filter"],
  ["app/scouting/WRScoutingWorkspace.tsx", /zeroGamesOnly/, "WR scouting has zero-games filter"],
  ["app/scouting/TEScoutingWorkspace.tsx", /zeroGamesOnly/, "TE scouting has zero-games filter"],
  ["app/scouting/ScoutingShared.tsx", /ExplainGradeButton/, "Explain Grade is available on scouting player cards"],
  ["app/scouting/page.tsx", /playerId/, "Scouting supports direct player deep links"],
  ["app/data-health/page.tsx", /Open in Scouting/, "Data Health links issues to scouting players"],
  ["app/api/evaluations/route.ts", /recordAudit/, "evaluation audit"],
  ["app/api/players/route.ts", /syncPlayerIdentity/, "player identity synchronization"],
  ["app/api/players/archive/route.ts", /archive_player/, "archive undo support"],
  ["app/api/draft-class/route.ts", /draft_class_transition/, "draft-class transition undo support"],
  ["app/api/pff-process/route.ts", /player_id/, "PFF canonical player linkage"],
  ["app/api/pff-process/route.ts", /setDraftClassAnalysisSeason/, "PFF analysis-season assignment"],
  ["components/PlayerProfile.tsx", /Explain Grade/, "Explain Grade UI"],
  ["app/nav.tsx", /data-health/, "Data Health navigation"],
  ["app/page.tsx", /Added to Watch List/, "Homepage Watch Later confirmation toast"],
  ["app/page.tsx", /On Watch List/, "Homepage Watch Later already-on-list state"],
  ["app/layout.tsx", /GlobalPlayerSearch/, "Site-wide player search is mounted"],
  ["app/tool-menus.tsx", /openPlayerSearch/, "Toolbar player search button"],
  ["lib/final-board.ts", /FINAL_BOARD_MAX_TIER_SIZE/, "Final board splits oversized tiers"],
  ["app/final-draft-board/page.tsx", /showHandcuff\?\[\{key:"handcuff"/, "Handcuff column only on league boards"],
  ["app/final-draft-board/page.tsx", /handcuff-info/, "Handcuff bonus info icon names the roster player"],
  ["app/api/auth/login/route.ts", /MAX_FAILS_PER_IP/, "Sign-in limits failed attempts"],
  ["proxy.ts", /previewPublicRead\(path\)/, "Preview reads are private unless allowlisted"],
  ["app/nav.tsx", /href===here/, "Desktop nav highlights only the most specific page"],
  ["app/data-health/page.tsx", /DataSourcesPanel/, "Data Health shows the data sources panel"],
  ["app/api/cron/critical-backup/route.ts", /withSourceRun\("backup"/, "Backup job records each run"],
  ["app/api/cron/dynasty-market-daily/route.ts", /withSourceRun\("ktc"/, "KTC job records each run"],
  ["app/api/cron/board-history/route.ts", /withSourceRun\("board-history"/, "Board history job records each run"],
  [
    "app/api/cron/board-history/route.ts",
    /!process\.env\.CRON_SECRET \|\|[\s\S]*VERCEL_ENV === "preview"/,
    "Board history job needs the cron secret and never saves from a preview",
  ],
  [
    "vercel.json",
    /"\/api\/cron\/board-history",\s*"schedule": "0 6 \* \* \*"/,
    "Board history is saved nightly, before the 9:00 UTC backup",
  ],
  [
    "app/api/cron/college-football-weekly/route.ts",
    /withSourceRun\("college-football"/,
    "College schedule job records each run",
  ],
  ["app/api/nfl-players/route.ts", /loadPlayerDb/, "Player search covers every NFL player"],
  [
    "components/GlobalPlayerSearch.tsx",
    /nflKeys\.has/,
    "Player search shows NFL players once (NFL card has the college toggle)",
  ],
  ["lib/nfl-headshots.ts", /headshots\/nfl\/players/, "NFL cards use the ESPN NFL headshot"],
];

// The patterns look for code, not its layout: each is also tried with line breaks and spacing around symbols removed.
const compact = source =>
  source
    .replace(/\s+/g, " ")
    .replace(/ ?([{}()[\];,:=<>+\-*/?|&!]) ?/g, "$1")
    .replace(/,([}\])])/g, "$1")
    .replace(/;}/g, "}")
    .replace(/&&\(</g, "&&<")
    .replace(/\b0\./g, ".");
let passed = 0;
for (const [path, re, label] of checks) {
  const source = await read(path);
  assert.ok(re.test(source) || re.test(compact(source)), label + " is missing from " + path);
  passed++;
}

const rawBase = String(process.env.ROOKIE_DRAFT_TEST_BASE_URL || "");
const base = rawBase.endsWith("/") ? rawBase.slice(0, -1) : rawBase;
if (base) {
  const gets = [
    ["/api/auth/status", 200],
    ["/api/draft-class", 200],
    ["/api/players", 200],
    ["/api/grades?draftClass=2027", 200],
    ["/api/data-health?draftClass=2027", 200],
    ["/data-health", 200],
  ];
  for (const [path, status] of gets) {
    const response = await fetch(base + path, { redirect: "manual" });
    assert.equal(response.status, status, path + " expected " + status + ", got " + response.status);
    passed++;
  }
  const write = await fetch(base + "/api/workflow-tags", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://example.invalid" },
    body: JSON.stringify({ playerId: 0, tag: "REGRESSION_TEST" }),
  });
  assert.ok(
    [401, 403].includes(write.status),
    "unauthenticated/cross-site write must be rejected, got " + write.status,
  );
  passed++;
}
console.log("Regression checks passed: " + passed + (base ? " (including HTTP smoke tests)" : ""));
