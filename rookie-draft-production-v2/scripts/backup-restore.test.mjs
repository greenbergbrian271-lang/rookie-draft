// Proves a backup can really be restored: fill a throwaway database, back it up to JSON, load that into an empty one, compare.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createClient } from "@libsql/client";
import {
  CORE_TABLES,
  HEAVY_TABLES,
  LEGACY_TABLES,
  NOT_BACKED_UP,
  backupTables,
  legacyPayload,
  readSchemas,
  readTables,
  restoreBackup,
} from "../lib/backup-data.ts";

// Collect every table the app creates, straight from the source, so a new table can't be forgotten.
const found = new Map(),
  alters = [];
const walk = dir => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      walk(path);
      continue;
    }
    if (!/\.tsx?$/.test(path)) continue;
    const text = readFileSync(path, "utf8");
    for (const m of text.matchAll(/create table if not exists ([a-z_]+)\s*\(/gi)) {
      let depth = 0,
        i = m.index + m[0].length - 1;
      for (; i < text.length; i++) {
        if (text[i] === "(") depth++;
        else if (text[i] === ")" && --depth === 0) break;
      }
      if (!found.has(m[1])) found.set(m[1], text.slice(m.index, i + 1));
    }
    for (const m of text.matchAll(/`(alter table [a-z_]+ add column [^`$]+)`/gi)) alters.push(m[1]);
  }
};
walk("lib");
walk("app");
const known = new Set([...CORE_TABLES, ...HEAVY_TABLES, ...NOT_BACKED_UP, "settings"]);
assert.deepEqual(
  [...found.keys()].filter(t => !known.has(t)),
  [],
  "every table must be listed in lib/backup-data.ts as backed up or not",
);
assert.deepEqual(
  [...known].filter(t => !found.has(t)),
  [],
  "lib/backup-data.ts lists a table the app never creates",
);

const dir = mkdtempSync(join(tmpdir(), "rd-backup-"));
const open = name => createClient({ url: "file:" + join(dir, name + ".db") });
try {
  const source = open("source");
  await source.execute("pragma foreign_keys=off");
  for (const sql of found.values()) await source.execute(sql);
  for (const sql of alters) await source.execute(sql).catch(() => {});
  // Three rows in every table, with quotes, emoji, line breaks and blanks in the text columns.
  for (const table of found.keys()) {
    const cols = (await source.execute(`pragma table_info(${table})`)).rows;
    for (let i = 1; i <= 3; i++)
      await source.execute({
        sql: `insert into ${table}(${cols.map(c => `"${c.name}"`).join(",")}) values(${cols.map(() => "?").join(",")})`,
        args: cols.map(c =>
          /int/i.test(c.type)
            ? i
            : /real/i.test(c.type)
              ? i + 0.25
              : c.name === "position"
                ? "WR"
                : c.name === "dataset_mode"
                  ? "ACTIVE"
                  : !c.notnull && !c.pk && i === 2
                    ? null
                    : `${c.name} ${i} "it's"\n🏈`,
        ),
      });
  }
  await source.execute("insert into settings(key,value) values('integrations','secret')");

  for (const [names, settings] of [
    [CORE_TABLES, true],
    [HEAVY_TABLES, false],
  ]) {
    const read = await readTables(source, names, settings);
    assert.deepEqual(read.failed, []);
    assert.deepEqual(read.missing, []);
    const file = JSON.parse(
      JSON.stringify({
        version: 4,
        ...(settings ? legacyPayload(read.data) : {}),
        tables: Object.fromEntries(Object.entries(read.data).filter(([t]) => !LEGACY_TABLES.includes(t))),
        schemas: await readSchemas(source, names),
      }),
    );
    assert.ok(!JSON.stringify(file).includes("secret"), "connection settings must stay out of backups");
    const target = open(settings ? "core" : "imports"),
      counts = await restoreBackup(target, file);
    for (const table of Object.keys(backupTables(file))) {
      const restored = (await target.execute("select * from " + table)).rows.map(r => ({ ...r }));
      assert.deepEqual(restored, read.data[table], table + " must come back exactly");
      assert.equal(counts[table], read.data[table].length);
    }
    await assert.rejects(
      restoreBackup(target, file),
      /already has data/,
      "a restore must never write over existing data",
    );
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("Backup restore test passed");
