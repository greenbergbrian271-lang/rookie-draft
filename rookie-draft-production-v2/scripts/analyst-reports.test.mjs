import assert from "node:assert/strict";
import { beastHeadings, beastLayout, nameCase, parseAnalystCsv, parseBeast } from "../lib/beast-parse.ts";
import { cleanRead, clockSeconds, htmlToText, mergeReads, youtubeId } from "../lib/analyst-reader.ts";
import { isPrivateAddress } from "../lib/safe-fetch.ts";
import { checkAnalystUpload, findAnalystRow, xHandle } from "../lib/analyst-reports.ts";

// A made-up page in The Beast's layout.
let y = 0;
const line = (h, ...cells) => {
    y -= h > 10 ? 30 : 11;
    return cells.map((s, i) => ({ s, x: 50 + i * 90, y, h }));
  },
  gap = () => {
    y -= 12;
    return [];
  };
const page = (...l) => l.flat();
const p1 = page(
  line(20, "QUARTERBACKS"),
  line(7.5, "NAME", "SCHOOL", "GRADE"),
  line(7.5, "1.", "ABE TEST", "Army", "1st"),
  line(7.5, "2.", "BO SAMPLE JR.", "Navy", "FA"),
  line(18, "QB1", "Abe Test", "Army, 4SR"),
  line(8, "BACKGROUND:", "Grew up here."),
  line(7.5, "2025: (13/13)", "1-2"),
  line(8, "STRENGTHS:"),
  line(8, "SUMMARY:", "First part"),
  line(8, "continues."),
  line(7, "THE BEAST | BACK TO TABLE OF CONTENTS", "5"),
);
y = 800;
const p2 = page(
  line(8, "Second page."),
  gap(),
  line(8, "New paragraph."),
  line(8, "GRADE:", "1st round (No. 13 overall)"),
  line(18, "QB2", "Bo Sample Jr.", "Navy, 5SR"),
  line(8, "SUMMARY:", "Short."),
  line(8, "GRADE:", "FA"),
  line(7.5, "BEST OF THE REST", "SCHOOL"),
  line(7.5, "3", "Cy Extra", "Air Force", "6010"),
  line(20, "OFFENSIVE TACKLES"),
  line(18, "OT1", "Not Him", "Army, 4SR"),
);
const beast = parseBeast([p1, p2]);
assert.equal(beast.draftClass, 2026);
assert.deepEqual(beast.problems, []);
assert.deepEqual(beast.rows, [
  {
    name: "Abe Test",
    position: "QB",
    college: "Army",
    positionRank: 1,
    overallRank: 13,
    grade: "1st round",
    report: "First part continues. Second page.\n\nNew paragraph.",
  },
  {
    name: "Bo Sample Jr.",
    position: "QB",
    college: "Navy",
    positionRank: 2,
    overallRank: null,
    grade: "Free agent",
    report: "Short.",
  },
  {
    name: "Cy Extra",
    position: "QB",
    college: "Air Force",
    positionRank: 3,
    overallRank: null,
    grade: null,
    report: null,
  },
]);
// A ranked player whose write-up can't be found is reported, not dropped quietly.
assert.deepEqual(parseBeast([p1.filter(i => !/^QB1|^Abe Test/.test(i.s))]).problems, [
  "QB1 ABE TEST",
  "QB2 BO SAMPLE JR.",
]);

// The older layout (2024 and before): "1. NAME | School" write-ups, and stray spaces inside words that are closed up.
const old = rows => {
  let oy = 800;
  return rows
    .map(([h, gap, ...cells]) => {
      oy -= gap;
      let x = 36;
      return cells.flatMap(s => {
        const w = s.length * 4,
          i = { s, x, y: oy, h, w };
        x += w + (s === " " ? 0.5 : 30);
        return [i];
      });
    })
    .flat();
};
// Words the rest of the guide spells whole, on an earlier page.
const intro = ["three", "former", "concepts"].flatMap(w =>
  [1, 2, 3].map(n => ({ s: `a ${w} b`, x: 36, y: 700 - n * 10, h: 8.3, w: 40 })),
);
const q1 = [
  ...old([
    [12.8, 20, "QUARTERBACKS"],
    [8.3, 12, "PROSPECT", "SCHOOL", "GRADE", "YEAR"],
    [9, 11, "1.", "ABE TEST", "Army", "1st", "4SR"],
    [9, 11, "2.", "AJ SAMPLE JR.", "Navy", "PFA", "5SR"],
    [9.8, 40, "1.", "ABE TEST | Army", "6011 | 214 lbs. | 4SR", "Town (High)"],
    [8.3, 12, "BACKGROUND: Grew up here."],
    [8.3, 12, "2023: (13/13) 1-2"],
    [8.3, 12, "SUMMARY: A two-"],
    [8.3, 10, "year starter with thr ee"],
    [8.3, 10, "con", " ", "cepts and 20 -plus plays."],
    [8.3, 10, "BACK TO TABLE OF CONTENTS 4"],
  ]),
];
const q2 = old([
  [8.3, 20, "A for mer walk-on."],
  [8.3, 20, "New paragraph."],
  [8.3, 12, "GRADE", ": 1st Round (No. 13 overall)"],
  [9.8, 30, "2.", "AJ SAMPLE JR. | Navy", "6000 | 200 lbs. | 5SR"],
  [8.3, 12, "SUMMARY: Short."],
  [8.3, 12, "GRADE: Priority Free Agent"],
  [12.8, 30, "OFFENSIVE TACKLES"],
  [9.8, 30, "1.", "NOT HIM | Army", "6060 | 300 lbs. | 4SR"],
  [8.3, 12, "SUMMARY: No."],
  [8.3, 12, "GRADE: 1st Round"],
]);
assert.equal(beastLayout([intro, q1, q2]), "legacy");
assert.equal(beastLayout([p1]), "current");
assert.equal(beastLayout([[{ s: "Some PDF", x: 0, y: 0, h: 9 }]]), null);
const legacy = parseBeast([intro, q1, q2]);
assert.equal(legacy.draftClass, 2024);
assert.deepEqual(legacy.problems, []);
assert.deepEqual(legacy.rows, [
  {
    name: "Abe Test",
    position: "QB",
    college: "Army",
    positionRank: 1,
    overallRank: 13,
    grade: "1st Round",
    report: "A two-year starter with three concepts and 20-plus plays. A former walk-on.\n\nNew paragraph.",
  },
  {
    name: "AJ Sample Jr.",
    position: "QB",
    college: "Navy",
    positionRank: 2,
    overallRank: null,
    grade: "Priority Free Agent",
    report: "Short.",
  },
]);
assert.deepEqual(parseBeast([intro, q1.filter(i => !/^ABE TEST \|/.test(i.s)), q2]).problems, ["QB1 ABE TEST"]);
assert.equal(nameCase("J.J. MCCARTHY"), "J.J. McCarthy");
assert.equal(nameCase("JA’TAVION SANDERS"), "Ja’Tavion Sanders");
assert.equal(nameCase("JOE MILTON III"), "Joe Milton III");
assert.equal(nameCase("Already Fine"), "Already Fine");

// 2019-2023 variations on the older layout: a heading drawn as overlapping letter pairs, "TIGHT ENDS/FULLBACKS", "[17] CONTENTS" footers, "(#15 overall)".
const pairs = ["T", "TI", "IG", "GH", "HT", "TE", "EN", "ND", "DS", "S"].map((s, k) => ({
  s,
  x: 36 + Math.max(0, k - 1) * 7,
  y: 780,
  h: 12.7,
  w: s.length * 7 + 1,
}));
const o1 = [
    ...pairs.map(i => ({ ...i, y: 790 })),
    ...old([
      [12.7, 20, "TIGHT ENDS/FULLBACKS"],
      [9, 11, "1.", "ZED TEST", "Army", "1st", "4SR"],
      [9.8, 40, "1.", "ZED TEST | Army", "6040 | 250 lbs. | 4SR"],
      [8.3, 12, "BACKGROUND: Here."],
      [8.3, 12, "SUMMARY: One."],
      [8.3, 40, "[17] CONTENTS"],
    ]),
  ],
  o2 = old([
    [8.3, 20, "Two."],
    [8.3, 12, "GRADE: 1st Round (#15 overall)"],
  ]);
assert.deepEqual(parseBeast([intro, o1, o2]).rows, [
  {
    name: "Zed Test",
    position: "TE",
    college: "Army",
    positionRank: 1,
    overallRank: 15,
    grade: "1st Round",
    report: "One. Two.",
  },
]);
assert.deepEqual(beastHeadings(pairs), ["TIGHTENDS"]);

// The 2026 layout: "QB1 · Name · School" heading, a GRADE / OVR. RANK box (long grades wrap above and below the values row), SUMMARY heading.
const box = rows => {
  let y = 800;
  return rows
    .map(([h, gap, ...cells]) => {
      y -= gap;
      let x = 36;
      return cells.map(s => {
        const w = s.length * 4,
          i = { s, x, y, h, w };
        x += w + 30;
        return i;
      });
    })
    .flat();
};
const n1 = box([
  [26, 20, "QUARTERBACKS"],
  [8, 14, "NAME", "SCHOOL", "GRADE", "YEAR"],
  [8.5, 15, "1", "ABE TEST", "Army", "1st", "4SR"],
  [8.5, 15, "2", "BO SAMPLE", "Navy", "7th-FA", "5SR"],
  [20, 40, "QB1", "Abe Test", "Army"],
  [8, 30, "GRADE", "OVR. RANK", "YEAR", "BIRTHDAY", "AGE", "HT", "WT", "JERSEY"],
  [8, 10, "1st round", "3", "4JR", "Oct 01, 2003", "22.56", "6'5\"", "236 lbs.", "No. 15"],
  [9.5, 30, "BACKGROUND"],
  [9, 18, "Grew up here."],
  [9.5, 30, "SUMMARY"],
  [9, 18, "A one-year starter who"],
  [9, 12, "wins."],
  [9, 18, "Second paragraph."],
  [9, 30, "Back to table of contents", "2"],
  [14.4, 8, "THE BEAST", "2026 NFL Draft Guide"],
]);
const n2 = box([
  [9, 20, "Still the summary."],
  [20, 40, "QB2", "Bo Sample", "Navy"],
  [8, 30, "GRADE", "OVR. RANK", "YEAR", "BIRTHDAY", "AGE", "HT", "WT", "JERSEY"],
  [8, 10, "7th round-\u200b"],
  [8, 10, "-", "7SR", "Jun 16, 2001", "24.85", "6'3\"", "229 lbs.", "No. 6"],
  [8, 10, "Free Agent"],
  [9.5, 30, "SUMMARY"],
  [9, 18, "Short."],
  [9.5, 30, "STRENGTHS"],
  [9, 18, "Not this."],
  [26, 30, "OFFENSIVE TACKLES"],
  [20, 40, "OT1", "Not Him", "Army"],
]);
assert.equal(beastLayout([n1, n2]), "headed");
const headed = parseBeast([n1, n2]);
assert.equal(headed.draftClass, 2026);
assert.deepEqual(headed.problems, []);
assert.deepEqual(headed.rows, [
  {
    name: "Abe Test",
    position: "QB",
    college: "Army",
    positionRank: 1,
    overallRank: 3,
    grade: "1st Round",
    report: "A one-year starter who wins.\n\nSecond paragraph. Still the summary.",
  },
  {
    name: "Bo Sample",
    position: "QB",
    college: "Navy",
    positionRank: 2,
    overallRank: null,
    grade: "7th Round-Free Agent",
    report: "Short.",
  },
]);

assert.deepEqual(
  parseAnalystCsv([
    { Player: "A B", Pos: "WR3", School: "Army", Rank: "#12", Notes: "ok" },
    { Player: "C D", Pos: "CB" },
  ]),
  [{ name: "A B", position: "WR", college: "Army", positionRank: 3, overallRank: 12, grade: null, report: "ok" }],
);

const list = [
  { name: "Sam Same", position: "WR", college: "Army" },
  { name: "Sam Same", position: "WR", college: "Navy" },
  { name: "Bo Sample", position: "QB", college: "Navy" },
];
assert.equal(findAnalystRow({ name: "Sam Same", position: "WR", college: "Navy" }, list), list[1]);
assert.equal(
  findAnalystRow({ name: "Sam Same", position: "WR", college: "Rice" }, list),
  null,
  "never guesses between two players",
);
assert.equal(findAnalystRow({ name: "Bo Sample Jr.", position: "QB", college: "Elsewhere" }, list), list[2]);
assert.equal(findAnalystRow({ name: "Bo Sampel", position: "QB", college: "Navy" }, list), null);

assert.throws(() => checkAnalystUpload({ analyst: "", draftClass: 2027, rows: list }), /name/);
assert.throws(() => checkAnalystUpload({ analyst: "Trevor Sikkema", draftClass: 2027, rows: list }), /automatically/);
assert.throws(() => checkAnalystUpload({ analyst: "X", draftClass: 27, rows: list }), /class/);
const ok = checkAnalystUpload({
  analyst: "Dane Brugler",
  draftClass: 2027,
  rows: [...list, list[0], { name: "Edge", position: "EDGE" }],
});
assert.equal(ok.rows.length, 3);
assert.equal(ok.analyst.key, "dane-brugler");
assert.equal(ok.analyst.outlet, "The Athletic");
for (const [v, h] of [
  ["@dpbrugler", "dpbrugler"],
  ["https://x.com/TampaBayTre/status/1", "TampaBayTre"],
  ["twitter handle", ""],
  ["", ""],
])
  assert.equal(xHandle(v), h);
assert.throws(
  () => checkAnalystUpload({ analyst: "X Y", x: "not a handle!", draftClass: 2027, rows: list }),
  /X account/,
);
assert.equal(
  checkAnalystUpload({
    analyst: "X Y",
    source: { title: "t", url: "javascript:alert(1)" },
    draftClass: 2027,
    rows: list,
  }).source.url,
  null,
);

// Reading articles and videos.
for (const u of [
  "https://www.youtube.com/watch?v=CkTg9iMnMgE&t=4s",
  "https://youtu.be/CkTg9iMnMgE?si=x",
  "https://www.youtube.com/live/CkTg9iMnMgE",
])
  assert.equal(youtubeId(u), "CkTg9iMnMgE");
assert.equal(youtubeId("https://example.com/watch?v=CkTg9iMnMgE"), null);
assert.deepEqual(
  [clockSeconds("1:22:04"), clockSeconds("85:48"), clockSeconds("7:05"), clockSeconds("8548"), clockSeconds(null)],
  [4924, 5148, 425, null, null],
);
const html = htmlToText(
  "<head><title>A &amp; B</title><style>x</style></head><nav>menu</nav><h2>1. Al Pha</h2><script>bad()</script><table><tr><td>2</td><td>Be&#39;Ta</td></tr></table>",
);
assert.equal(html.title, "A & B");
assert.equal(html.text, "1. Al Pha\n2 | Be'Ta |");
// A name that isn't in the article is dropped, and a time outside the stretch of video is ignored.
const read = cleanRead(
  {
    players: [
      { name: "Al Pha", position: "WR", overallRank: 1 },
      { name: "Made Up", position: "WR", overallRank: 2 },
      { name: "Edge Guy", position: "EDGE" },
    ],
  },
  "1. Al Pha, WR",
);
assert.deepEqual([read.rows.map(r => r.name), read.dropped], [["Al Pha"], ["Made Up"]]);
assert.deepEqual(
  cleanRead(
    {
      players: [
        { name: "A B", position: "RB", time: "85:48" },
        { name: "C D", position: "RB", time: "5:00" },
      ],
    },
    undefined,
    { start: 4800, end: 6000 },
  ).rows.map(r => r.clipSeconds),
  [5148, null],
);
const row = (name, position, overallRank, positionRank, report = null, clipSeconds = null) => ({
  name,
  position,
  college: "",
  overallRank,
  positionRank,
  grade: null,
  report,
  clipSeconds,
});
// Parts of one video agree on a Top 3, one of them misread a rank, and someone was only mentioned.
const merged = mergeReads([
  [row("A A", "RB", 1, null), row("B B", "RB", 2, null), row("C C", "RB", 3, null, "Good.", 60)],
  [row("A A", "RB", 1, null, "Great back.", 1300), row("B B", "RB", 2, null), row("C C", "RB", 9, null)],
  [row("C C", "RB", 3, null), row("Z Z", "RB", null, null, "Mentioned.")],
]);
assert.deepEqual(
  merged.rows.map(r => [r.name, r.overallRank, r.positionRank, r.clipSeconds]),
  [
    ["A A", null, 1, 1300],
    ["B B", null, 2, null],
    ["C C", null, 3, 60],
  ],
  "a one-position list is position ranks",
);
assert.deepEqual(merged.warnings, ["C C was given more than one rank. Check him."]);
assert.match(
  mergeReads([[row("A A", "WR", null, 7), row("B B", "WR", null, 8)]]).warnings.join(),
  /No WR found at WR1, WR2/,
  "a half-read list says so",
);
assert.deepEqual(
  mergeReads([[row("A A", "WR", 1, null), row("B B", "QB", 5, null)]]).rows.map(r => r.overallRank),
  [1, 5],
  "a mixed board keeps overall ranks",
);
// Pasted links can't reach private networks.
for (const ip of [
  "127.0.0.1",
  "10.1.2.3",
  "169.254.169.254",
  "192.168.0.1",
  "172.20.0.1",
  "::1",
  "fd00::1",
  "::ffff:10.0.0.1",
  "0.0.0.0",
])
  assert.equal(isPrivateAddress(ip), true, ip);
for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1"]) assert.equal(isPrivateAddress(ip), false, ip);
console.log("Analyst reports test passed");
