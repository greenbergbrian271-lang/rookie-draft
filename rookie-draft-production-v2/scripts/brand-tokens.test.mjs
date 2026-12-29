// Shared colors live once, as tokens in app/globals.css. Stylesheets must use var(--name), not a copy of the value.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const root = readFileSync("app/globals.css", "utf8").match(/:root\{([^}]*)\}/)[1];
const tokens = new Map(
  [...root.matchAll(/--([a-z0-9-]+):(#[0-9a-f]{6})\b/g)]
    .filter(m => !m[1].startsWith("workbook"))
    .map(m => [m[2], m[1]]),
);
assert.ok(tokens.size >= 14);
const copies = [];
const walk = dir => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) walk(path);
    else if (path.endsWith(".css"))
      for (const m of readFileSync(path, "utf8")
        .replace(/:root\{[^}]*\}/, "")
        .matchAll(/#[0-9a-fA-F]{6}\b/g)) {
        const name = tokens.get(m[0].toLowerCase());
        if (name) copies.push(`${path}: ${m[0]} should be var(--${name})`);
      }
  }
};
walk("app");
walk("components");
assert.deepEqual(copies, []);
console.log("Brand token test passed");
