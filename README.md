# pass-tracker

A small mobile-first web app for a group of friends who share multi-entry
climbing-gym passes. It replaces a shared spreadsheet: it records who bought
passes, who used them, what is left and when it expires, and who owes whom.

This README is for developers. **People using the app should read the
[user guide](docs/USER_GUIDE.md).**

## Architecture in brief

- **Frontend**: React + TypeScript + Vite single-page app, installable as a
  PWA (`public/manifest.webmanifest`, `public/sw.js`). Static files only.
- **Backend**: Supabase (hosted Postgres and its API). There are **no logins
  yet**. Each group has a long random share token in its URL (`/g/<token>`).
- **Access model**: every table has row level security on and no policies,
  and table privileges are revoked from the API roles. All reads and writes go
  through `SECURITY DEFINER` Postgres functions that take the token and
  resolve it to a group first (`supabase/migrations/`). `members.user_id` is
  already there for individual logins later.
- **Core logic**: one pure module, `src/core/ledger.ts` (no React, no
  database). It turns raw rows into balances, expiry warnings, shortfalls and
  debts. Nothing computed is ever stored, so editing or deleting a row just
  recomputes everything.
- **Data access**: the UI and the import script only use the `DataApi`
  interface (`src/data/api.ts`). `rpcAdapter` calls the Postgres functions;
  `localAdapter` keeps data in the browser / in memory for development and
  tests only.
- **Money**: integer cents, SGD only for now (`groups.currency` exists for
  later).

```
src/core/        the ledger logic and its tests
src/data/        DataApi, the Postgres-function adapter, the dev-only local adapter
src/screens/     the seven screens, the landing page and the forms
src/components/  shared UI pieces
src/lib/         money, date and CSV helpers
supabase/        config, migrations, SQL checks
scripts/         spreadsheet import, local helpers
tests/           the opt-in real-workbook check
e2e/             Playwright walk-through
docs/            user guide
```

## Local setup

Needs Node 22+.

```sh
npm install
```

Then pick one of three ways to run it.

### A. Quickest: no database

```sh
npm run dev
```

With no Supabase settings the dev server stores groups in this browser's
`localStorage` (a banner says so). Good for working on the UI. A production
build never does this: without Supabase settings it reports that no backend is
configured.

### B. Local Supabase (needs Docker)

```sh
npx supabase start          # starts the local stack and applies supabase/migrations
npx supabase status         # prints the API URL and anon key
cp .env.example .env.local  # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

After changing a migration: `npx supabase db reset`.

### C. Plain local PostgreSQL (no Docker)

For when Docker is not available. A small stand-in serves the same
`/rest/v1/rpc/<function>` calls Supabase would, running each function as the
`anon` role.

```sh
createdb pass_tracker
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/pass_tracker
psql "$DATABASE_URL" -f supabase/local-postgres-roles.sql        # roles Supabase normally provides
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261124000000_init.sql
npm run dev:rpc                                                   # stand-in API on http://127.0.0.1:54321
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-dev npm run dev
```

## Checks

| Command | What it does |
| --- | --- |
| `npm test` | All unit and component tests (vitest), synthetic data only |
| `npm run typecheck` | TypeScript, app and scripts |
| `npm run lint` | ESLint |
| `npm run build` | Typecheck, then production build into `dist/` |
| `npm run test:sql` | Access-model and function checks against `$DATABASE_URL` (rolled back afterwards) |
| `npm run e2e` | Playwright walk-through at 390×844 against `$BASE_URL` |

`npm test` covers the ledger logic (`src/core/ledger.test.ts`), money, date
and CSV helpers (`src/lib/helpers.test.ts`), the spreadsheet row mapping
(`scripts/lib/mapWorkbook.test.ts`) and the Log a use and Add purchase forms
(`src/screens/*.test.tsx`).

`npm run test:sql` needs a superuser connection to a database that has the
migration applied (path B: `postgres://postgres:postgres@127.0.0.1:54322/postgres`).

`npm run e2e` needs the app running and Playwright with Chromium installed
(`npm i -D playwright && npx playwright install chromium`); Playwright is not
a dependency of the app. Screenshots go to `$SCREENS_DIR` (default
`e2e/screens`, git-ignored).

## Importing the old spreadsheet

A one-off script loads the tracking workbook into an **existing, empty**
group. Create the group in the app first, then:

```sh
# through the Supabase API (local stack or hosted project)
SUPABASE_URL=... SUPABASE_ANON_KEY=... npm run import:xlsx -- /path/to/workbook.xlsx <token or share link>

# or straight to a local Postgres (path C)
DATABASE_URL=... npm run import:xlsx -- /path/to/workbook.xlsx <token or share link>
```

`--dry-run` only reads the workbook and reports what it found. The script
refuses to import into a group that already has entries unless `--force` is
given. Afterwards it prints the remaining passes as the app computes them and
compares them with the workbook's own "All Passes" table; it exits non-zero if
they differ.

What it maps (see `scripts/lib/mapWorkbook.ts`):

- `Ref`: members from the `Owner` column, outlets from the per-gym columns.
- Each `<gym>_Tracking` sheet: `Add` rows become purchases with no price and
  no expiry; `Minus` rows become uses by the owner.
- The opening balance in `Ref` columns A–B becomes one purchase per person at
  S$17.45 per pass, dated at the earliest date in that gym's sheet (the real
  purchase date is not in the workbook).
- Gym default validity is left unset.

**The workbook is private. Keep it outside this repository** (`*.xlsx` and
`*.csv` are git-ignored as a backstop). To check the import against the real
file without adding any real data to the repo:

```sh
PASS_TRACKER_WORKBOOK=/path/to/workbook.xlsx npm test
# optionally also through the Postgres functions (leaves a test group behind):
PASS_TRACKER_WORKBOOK=... PASS_TRACKER_TEST_DATABASE_URL=postgres://... npm test
```

That test is skipped when the variable is not set.

## Deploying

Step-by-step instructions are in **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**:
creating the Supabase project, applying the migrations, publishing the site to
Cloudflare, importing the spreadsheet, and the scheduled keep-alive.

In short:

- **Database**: a Supabase project with `supabase/migrations/` applied
  (`npx supabase link`, then `npx supabase db push`).
- **Website**: `npm run build` with `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY` set, then `npx wrangler deploy`. `wrangler.jsonc`
  publishes `dist/` with a single-page-app fallback (group links look like
  `/g/<token>`), `public/_headers` sets caching and security headers, and
  `.nvmrc` pins Node 22 for hosted builds.
- **Keep-alive**: `.github/workflows/keep-alive.yml` calls the
  `keep_alive()` database function twice a week so a free-plan Supabase
  project is not paused for inactivity. It needs the `SUPABASE_URL` and
  `SUPABASE_ANON_KEY` repository secrets and does nothing until they are set.

Until logins are added, the share link is the only protection: anyone who has
it can read and change that group's data.
