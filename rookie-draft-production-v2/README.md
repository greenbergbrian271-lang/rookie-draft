# Rookie Draft

Brian's college scouting and dynasty fantasy football site, live at https://rookie-draft.vercel.app. It replaced the Rookie Draft Google Sheets, which are now only a look-back reference. The site never writes to them.

## How it's built
- Next.js (App Router), React and TypeScript, hosted on Vercel. `main` is production; every other branch gets its own preview.
- **Turso** is the database. Tables are created in `lib/turso.ts`, plus a few by the page that uses them.
- **Upstash Redis** caches slow data. **Upstash Blob** holds the nightly backups.
- One owner password protects the site. `proxy.ts` enforces it, along with read-only share links and what previews may read.
- Previews use the live database. Reading works without signing in; saving needs the owner password.

## Where data comes from
| Data | Source | Refresh |
|---|---|---|
| Scouting grades, notes, watch list | Entered on the site | When saved |
| PFF stats and NFL grades | CSV upload in Data Center / War Room | Each January |
| College schedule and rankings | ESPN | Weekly, or the homepage Refresh button |
| Dynasty values (KTC) | Dynasty Daddy's feed | Daily |
| Leagues, rosters, drafts | Sleeper | Live |
| Draft projection, WR/TE archetype | NFLSE big board (live rank; my own picks win, never in grades) | Twice a day |
| Analyst reports | NFLSE for Trevor and Connor; uploads in Data Center for Dane Brugler and anyone else (PDF, CSV, web page or YouTube; AI-read lists are checked before saving) | NFLSE twice a day, uploads by hand |
| Draft declarations | NFL.com tracker, saved sources, Google News | Dec–Jan |

Scheduled jobs are in `vercel.json`. Their last run shows on the Data Health page. A refresh must never overwrite scouting inputs, and market values never feed grades.

## Working on it
1. `npm install`, then copy `.env.example` to `.env.local` and fill it in.
2. `npm run dev`
3. Before pushing: `npm run format` (tidies the code layout), then `npm run check` (types, regression, unit tests, build) and `npm run test:e2e` (browser tests with made-up players). GitHub runs both on every push.

Build on a `feature/…` branch, review the preview, then fast-forward `main`.

## Backups
The nightly job saves every table that can't be fetched again. The lists are in `lib/backup-data.ts`, and a test fails if a new table isn't on one. To check a backup, download it from `/api/backup/export` while signed in, then:

`npm run restore-backup -- backup.json restored.db`

That builds a separate local database and never touches the live one.

## More
- `../docs/BRAND_GUIDELINES_AND_UI_AUDIT.md`: colors, fonts and shared components
- `../docs/in-season-handoff.md`: In-Season Management notes
