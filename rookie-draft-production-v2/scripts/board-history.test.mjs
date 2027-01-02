// Board history: the nightly save over several days, on a throwaway database. Players are made up.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { buildFinalBoardRows } from "../lib/final-board.ts";
import {
  arrivals,
  historyDay,
  historyDays,
  historyProblem,
  historyStatus,
  playerHistory,
  recordVisit,
  saveBoardHistory,
  savedBoard,
  unpackPlayers,
} from "../lib/board-history.ts";

// 1 AM belongs to the day that just ended, in winter and summer time; a daytime save belongs to today.
assert.equal(historyDay(new Date("2027-01-03T06:10:00Z")), "2027-01-02");
assert.equal(historyDay(new Date("2027-01-03T06:59:00Z")), "2027-01-02");
assert.equal(historyDay(new Date("2027-07-03T06:30:00Z")), "2027-07-02");
assert.equal(historyDay(new Date("2027-01-03T19:00:00Z")), "2027-01-03");
assert.equal(historyDay(new Date("2027-01-01T06:30:00Z")), "2026-12-31");

const dir = mkdtempSync(join(tmpdir(), "rd-history-"));
try {
  const c = createClient({ url: "file:" + join(dir, "t.db") });
  await c.execute("create table settings(key text primary key,value text not null,updated_at text)");
  const pos = ["QB", "RB", "WR", "TE"];
  const player = (id, grade) => ({
    id,
    name: "Player " + id,
    position: pos[id % 4],
    college: "Testing State",
    draft_class: 2027,
    scoutingGrade: grade,
    finalGrade: grade,
    preDraftGrade: grade,
    gradeSource: "Pre-Draft",
  });
  let players = Array.from({ length: 20 }, (_, i) => player(i + 1, 90 - i * 1.37));
  const broken = new Set(),
    board = tep => () => {
      if (broken.has(tep)) throw new Error("Turso timed out");
      return Promise.resolve(buildFinalBoardRows(players, { tePremium: tep }, undefined, undefined));
    };
  const boards = (league = {}) => [
    { key: "base", label: "Base", tePremium: false, load: async () => board(false)() },
    { key: "tep", label: "TE Premium", tePremium: true, load: async () => board(true)() },
    {
      key: "league:x",
      label: "League X",
      tePremium: false,
      load: async () => board(false)(),
      rosterPlayers: 30,
      ...league,
    },
  ];
  const save = (iso, opts = {}) =>
    saveBoardHistory(c, {
      draftClass: 2027,
      boards: boards(opts.league),
      glossary: opts.glossary ?? { 4: 1 },
      now: new Date(iso),
      confirm: opts.confirm,
    });
  const stored = async (key, day) => {
    const r = (await c.execute({ sql: "select * from board_history where board_key=? and day=?", args: [key, day] }))
      .rows[0];
    return r && { ...r, players: unpackPlayers(String(r.players)) };
  };
  const count = async (t = "board_history") => Number((await c.execute("select count(*) n from " + t)).rows[0].n);

  // Before anything is saved, reading works and says so.
  assert.deepEqual(await historyDays(c, 2027, "base"), []);
  assert.equal(await savedBoard(c, 2027, "base", "2027-01-02"), null);
  assert.deepEqual(await playerHistory(c, 2027, "base", 1), []);
  assert.deepEqual((await historyStatus(c, 2027)).boards, []);

  // Night 1: every board, with exactly the ranks the page shows.
  let run = await save("2027-01-03T06:10:00Z");
  assert.equal(run.ok, true);
  assert.equal(await count(), 3);
  const shown = await board(true)(),
    kept = (await stored("tep", "2027-01-02")).players;
  assert.deepEqual(
    kept.map(p => [p.id, p.overallRank, p.positionRank, p.tier, p.boardGrade.toFixed(2)]),
    shown.map(p => [p.id, p.overallRank, p.positionRank, p.tier, p.boardGrade.toFixed(2)]),
  );

  // The same night again: no duplicates, and the newer grades replace the older ones.
  players[4] = player(5, 99);
  run = await save("2027-01-03T06:40:00Z");
  assert.equal(await count(), 3);
  assert.equal((await stored("base", "2027-01-02")).players[0].id, 5);

  // Night 2: one board fails. The others are saved, and the failure is named.
  broken.add(true);
  run = await save("2027-01-04T06:10:00Z");
  assert.equal(run.ok, false);
  assert.match(historyProblem(run), /^Not saved: TE Premium \(Turso timed out\)$/);
  assert.equal(await stored("tep", "2027-01-03"), undefined);
  assert.ok(await stored("base", "2027-01-03"));
  broken.clear();

  // Night 3: a player is added.
  players.push(player(21, 95));
  run = await save("2027-01-05T06:10:00Z");
  assert.equal(run.ok, true);
  assert.equal((await stored("base", "2027-01-04")).player_count, 21);
  assert.equal((await stored("base", "2027-01-04")).players[1].id, 21);

  // Night 4: one player leaves the class. That is normal, and earlier nights still have him.
  players = players.filter(p => p.id !== 1);
  run = await save("2027-01-06T06:10:00Z");
  assert.equal(run.ok, true);
  assert.equal(
    (await stored("base", "2027-01-05")).players.some(p => p.id === 1),
    false,
  );
  assert.equal(
    (await stored("base", "2027-01-04")).players.some(p => p.id === 1),
    true,
  );

  // Night 5: the board comes back empty, then much smaller. Neither is saved.
  const full = players;
  players = [];
  run = await save("2027-01-07T06:10:00Z");
  assert.match(historyProblem(run), /Base, TE Premium, League X \(the board came back empty\)/);
  assert.equal(run.boards[0].canConfirm, undefined, "an empty board can never be confirmed");
  players = full.slice(0, 12);
  run = await save("2027-01-07T06:20:00Z");
  assert.match(historyProblem(run), /graded players fell from 20 to 12/);
  assert.equal(await stored("base", "2027-01-06"), undefined);
  // Everyone is still there but most grades vanished (a failed PFF import, say).
  players = full.map((p, i) => (i < 12 ? p : { ...player(p.id, null) }));
  run = await save("2027-01-07T06:30:00Z");
  assert.match(historyProblem(run), /graded players fell from 20 to 12/);

  // A daytime good save is kept when the nightly run for that day then fails.
  players = full;
  await save("2027-01-07T20:00:00Z");
  players = [];
  await save("2027-01-08T06:10:00Z");
  assert.equal((await stored("base", "2027-01-07")).player_count, 20);

  // Brian confirms a big drop is right, for one board only. An even smaller board is held again.
  players = full.slice(0, 12);
  run = await save("2027-01-08T15:00:00Z", { confirm: { base: 12 } });
  assert.deepEqual(
    run.boards.map(b => b.saved),
    [true, false, false],
  );
  players = full.slice(0, 5);
  run = await save("2027-01-08T15:05:00Z", { confirm: { tep: 12 } });
  assert.equal(run.boards[1].saved, false);
  players = full;

  // A league with a bad Sleeper roster is held. The others are saved.
  run = await save("2027-01-10T06:10:00Z", {
    league: { rosterProblem: "its Sleeper roster is empty", rosterPlayers: 0 },
  });
  assert.equal(historyProblem(run), "Not saved: League X (its Sleeper roster is empty)");
  run = await save("2027-01-10T06:10:00Z", { league: { rosterPlayers: 4 } });
  assert.match(historyProblem(run), /Sleeper roster fell from 30 players to 4/);

  // The glossary is stored once per version, and each save points at the one it used.
  const before = await count("board_history_glossary");
  await save("2027-01-11T06:10:00Z", { glossary: { 4: 1.05 } });
  await save("2027-01-12T06:10:00Z", { glossary: { 4: 1.05 } });
  assert.equal(await count("board_history_glossary"), before + 1);

  // A new active class starts its own history, whatever its size.
  const next = [player(50, 80)].map(p => ({ ...p, draft_class: 2028 }));
  run = await saveBoardHistory(c, {
    draftClass: 2028,
    boards: [
      {
        key: "base",
        label: "Base",
        tePremium: false,
        load: async () => buildFinalBoardRows(next, { tePremium: false }, undefined, undefined),
      },
    ],
    glossary: {},
    now: new Date("2027-05-05T06:10:00Z"),
  });
  assert.equal(run.ok, true);
  assert.equal((await historyStatus(c, 2028)).boards[0].days, 1);
  const base = (await historyStatus(c, 2027)).boards.find(b => b.key === "base");
  assert.equal(base.firstDay, "2027-01-02");
  assert.equal(base.lastDay, "2027-01-11");

  // One player's line: a point per saved day, and no point made up for the night nothing was saved (Jan 6).
  const line = await playerHistory(c, 2027, "base", 1);
  assert.deepEqual(
    line.slice(0, 5).map(x => [x.day, x.rank]),
    [
      ["2027-01-02", 2],
      ["2027-01-03", 2],
      ["2027-01-04", 3],
      ["2027-01-05", null],
      ["2027-01-07", null],
    ],
  );
  const came = await arrivals(c, 2027, "base", "2027-01-03", [21, 1, 99]);
  assert.deepEqual(came.get("21"), { firstDay: "2027-01-04", earlier: false });
  assert.equal(came.get("1").earlier, true);
  assert.deepEqual(came.get("99"), { firstDay: null, earlier: false });
  assert.deepEqual((await savedBoard(c, 2027, "base", "2027-01-11")).glossary, { 4: 1.05 });

  // A visit lasts until four hours pass. Reloading doesn't reset what "last visit" compares with.
  const visit = iso => recordVisit(c, new Date(iso));
  assert.equal((await visit("2027-01-10T15:00:00Z")).previous, null);
  assert.equal((await visit("2027-01-10T16:00:00Z")).previous, null);
  assert.equal((await visit("2027-01-11T15:00:00Z")).previous, "2027-01-10T16:00:00.000Z");
  assert.equal((await visit("2027-01-11T15:30:00Z")).previous, "2027-01-10T16:00:00.000Z");
  c.close();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("Board history tests passed");
