// Loads a backup file into a new local database file, so it can be checked or copied to Turso.
// It never connects to the live database.   npm run restore-backup -- backup.json restored.db
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@libsql/client";
import { restoreBackup } from "../lib/backup-data.ts";
const [file, out] = process.argv.slice(2);
if (!file || !out) {
  console.error("Usage: npm run restore-backup -- <backup.json> <new-database.db>");
  process.exit(1);
}
if (existsSync(out)) {
  console.error(out + " already exists. Choose a new file name.");
  process.exit(1);
}
const payload = JSON.parse(readFileSync(file, "utf8"));
if (!payload.schemas) {
  console.error(
    "This backup is from before December 2026 and has no table definitions, so it can't be restored with this command.",
  );
  process.exit(1);
}
console.table(await restoreBackup(createClient({ url: "file:" + out }), payload));
console.log("Restored into " + out);
