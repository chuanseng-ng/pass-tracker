# pass-tracker

[![CI](https://github.com/chuanseng-ng/pass-tracker/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/chuanseng-ng/pass-tracker/actions/workflows/ci.yml)
[![Keep Supabase awake](https://github.com/chuanseng-ng/pass-tracker/actions/workflows/keep-alive.yml/badge.svg)](https://github.com/chuanseng-ng/pass-tracker/actions/workflows/keep-alive.yml)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3FCF8E?logo=supabase&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/hosting-Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white)
![Installable PWA](https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white)

A small mobile-first web app for a group of friends who share multi-entry
climbing-gym passes. It replaces a shared spreadsheet: it records who bought
passes, who used them, what is left and when it expires, and who owes whom.

<p>
  <img src="docs/images/1-home.png" alt="Home: punch-card passes, money owed and expiry warning" width="195">
  <img src="docs/images/2-log-use.png" alt="Log a use: gym, whose pass, who climbed, comment" width="195">
  <img src="docs/images/4-history.png" alt="History: uses and purchases by month" width="195">
  <img src="docs/images/home-dark.png" alt="Home in dark mode" width="195">
</p>

The screenshots use a made-up group.

This README is for developers. **People using the app should read the
[user guide](docs/USER_GUIDE.md).** Putting it online is covered in the
[deployment guide](docs/DEPLOYMENT.md).

## What it does

- **Punch-card passes.** Every batch of passes is a ticket with one hole per
  pass: empty holes are used, solid ones are left. Home shows your own; Group
  overview shows everyone's.
- **Logging a use.** Pick the gym, outlet, whose pass and who climbed. Who
  climbed can be another member (who then owes the owner) or someone outside
  the group (who owes nothing). An optional comment records things like
  "Sold to a friend".
- **Purchases with price and expiry.** Uses draw from the batch that expires
  soonest. Passes left after a batch expires are lost to the owner.
- **Money owed.** Worked out per pass from each batch's price, netted per
  pair of people, and reduced by recorded repayments.
- **More than one currency.** A group chooses its main currency, and a gym
  abroad can have its own. What people owe is kept separately per currency
  ("Ben owes Ana S$34.90 and RM 45.00"); nothing is ever converted.
- **Plan: climbing history.** A month calendar with a dot per gym on every
  day someone climbed, the entries of a chosen day, and when each gym was last
  climbed, all worked out from the logged uses. It shows the past only;
  planning sessions ahead is a later stage and is not built yet.
- **History.** Every entry can be edited or deleted; everything is
  recomputed.
- **A colour per gym.** Assigned automatically from twelve distinct colours,
  and changeable per gym in Settings.
- **Light and dark themes**, following the device or chosen per device.
- **Installable** on iPhone and Android home screens; it reopens the last
  group that device used.
- **CSV export** of everything, and a one-off **import from the old
  spreadsheet**.

There are **no logins yet**. Each group has one long, unguessable link, and
anyone who has it can read and change that group's data.

<p>
  <img src="docs/images/3-add-purchase.png" alt="Add purchase" width="195">
  <img src="docs/images/5-settle-up.png" alt="Settle up" width="195">
  <img src="docs/images/7-group-overview.png" alt="Group overview" width="195">
  <img src="docs/images/gym-colour.png" alt="Choosing a gym's colour" width="195">
</p>
<p>
  <img src="docs/images/9-plan.png" alt="Plan: a month calendar with a dot per gym climbed, the chosen day's entries, and when each gym was last climbed" width="195">
</p>

## How it fits together

```mermaid
flowchart LR
  subgraph device["Phone or browser"]
    app["Pass tracker<br/>React single-page app, PWA"]
    local[("localStorage<br/>viewing as, theme,<br/>recent groups")]
  end

  host["Cloudflare Workers<br/>static files from dist/"]

  subgraph supabase["Supabase project"]
    api["Data API<br/>/rest/v1/rpc/&lt;function&gt;"]
    fn["Postgres functions<br/>SECURITY DEFINER<br/>group link token → group"]
    db[("Tables<br/>row level security on,<br/>no policies")]
  end

  subgraph github["GitHub"]
    repo["This repository"]
    ci["Actions: CI<br/>typecheck, lint, tests,<br/>build, SQL checks"]
    keep["Actions: keep-alive"]
  end

  app -- "loads the app" --> host
  app -- "token + anon key" --> api --> fn --> db
  app --- local
  repo -- "push or pull request" --> ci
  repo -- "build and deploy" --> host
  keep -- "keep_alive() twice a week" --> api
```

- **Frontend**: React + TypeScript + Vite single-page app, installable as a
  PWA (`public/manifest.webmanifest`, `public/sw.js`). Static files only,
  served by Cloudflare (`wrangler.jsonc`).
- **Backend**: Supabase (hosted Postgres and its API). The share token is in
  the URL (`/g/<token>`).
- **Access model**: every table has row level security on and no policies,
  and table privileges are revoked from the API roles. All reads and writes go
  through `SECURITY DEFINER` Postgres functions that take the token and
  resolve it to a group first (`supabase/migrations/`). `members.user_id` is
  already there for individual logins later.
- **Data access**: the UI and the import script only use the `DataApi`
  interface (`src/data/api.ts`). `rpcAdapter` calls the Postgres functions;
  `localAdapter` keeps data in the browser or in memory for development and
  tests only.
- **Per-device settings** (who you are viewing as, the theme, and which
  groups the device has opened) live in the browser's `localStorage` and never
  go to the server.
- **Money**: whole numbers of a currency's minor unit (cents, or whole units
  for a currency without cents such as JPY), in the existing
  `total_price_cents` and `amount_cents` columns. The currency of an amount is
  never stored beside it: a purchase is in its gym's currency (`gyms.currency`,
  falling back to the group's main currency, `groups.currency`) and a
  repayment carries `repayments.currency`. The list of currencies, their
  symbols and decimals is `src/lib/currencies.ts`. There are no exchange rates
  and no conversion anywhere.

### Nothing computed is stored

The database only holds what people entered. Balances, expiry warnings and
debts are worked out on the device every time, by one pure module with no
React and no database code. Editing or deleting a row just recomputes
everything.

```mermaid
flowchart LR
  rows["Rows from get_group_data()<br/>purchases, uses, repayments,<br/>gym and group currencies"]
  ledger["computeLedger()<br/>src/core/ledger.ts"]
  rows --> ledger
  ledger --> balances["Balances<br/>per owner and gym"]
  ledger --> expiry["Expiry warnings<br/>and lost passes"]
  ledger --> debts["Debts<br/>netted per pair,<br/>per currency"]
  ledger --> short["Shortfalls<br/>uses beyond the balance"]
  balances --> screens["Home, Group overview,<br/>Log a use, Settle up, History"]
  expiry --> screens
  debts --> screens
  short --> screens
```

The rules it applies:

1. A use draws from the owner's batches at that gym that were bought on or
   before the use date and have not expired, soonest expiry first.
2. A batch can be used on its expiry date; what is left the next day is lost.
3. When the climber is another member, they owe the owner the batch's
   per-pass price. A use by the owner, or by someone outside the group,
   creates no debt.
4. A batch with no price yet produces "unpriced passes owed" until it is set.
5. Debts are netted per pair and reduced by repayments.
6. All of that happens within one currency. A purchase is in its gym's
   currency (the group's main currency when the gym has none), and a
   repayment is in the currency it was paid in. A pair of people has one debt
   per currency, each with its own direction, netting and repayments, rounded
   once to that currency's minor unit. Amounts in different currencies are
   never netted, added or converted.

Because an amount is only a number plus the currency its gym or group points
to, changing that currency would silently relabel it. The database functions
therefore refuse to change a gym's currency once the gym has a priced
purchase, and a group's main currency once it has a priced purchase at a gym
with no currency of its own or a repayment in the main currency. The local
adapter mirrors both rules.

One related case is guarded in the app only: the Edit purchase form refuses to
move a purchase that has a price to a gym with a different currency until the
price is cleared (`src/screens/PurchaseForm.tsx`). `save_purchase` itself does
not check this, so a caller that bypasses the form could still relabel a price
that way.

### Data model

```mermaid
erDiagram
  GROUPS ||--o{ MEMBERS : has
  GROUPS ||--o{ GYMS : has
  GYMS ||--o{ OUTLETS : has
  GROUPS ||--o{ PURCHASES : has
  GROUPS ||--o{ USES : has
  GROUPS ||--o{ REPAYMENTS : has
  GYMS ||--o{ PURCHASES : at
  GYMS ||--o{ USES : at
  MEMBERS ||--o{ PURCHASES : "paid by"
  MEMBERS ||--o{ USES : "whose pass"
  MEMBERS |o--o{ USES : "used by"
  MEMBERS ||--o{ REPAYMENTS : "from / to"

  GROUPS {
    uuid id PK
    text name
    text share_token "the group link"
    text currency "main currency, default SGD"
  }
  MEMBERS {
    uuid id PK
    text name
    boolean active
    uuid user_id "for logins later"
  }
  GYMS {
    uuid id PK
    text name
    int default_validity_days "optional"
    text color "optional; empty = automatic"
    text currency "optional; empty = the group's"
  }
  OUTLETS {
    uuid id PK
    text name
  }
  PURCHASES {
    uuid id PK
    uuid owner_id FK
    date purchased_on
    int pass_count
    int total_price_cents "optional; minor units of the gym's currency"
    date expires_on "optional"
  }
  USES {
    uuid id PK
    uuid owner_id FK
    uuid used_by_id FK "empty = outside the group"
    date used_on
    int pass_count
    text note "optional comment"
  }
  REPAYMENTS {
    uuid id PK
    uuid from_member_id FK
    uuid to_member_id FK
    int amount_cents "minor units of its currency"
    text currency "optional; empty = the group's"
    date paid_on
  }
```

| Column | Meaning |
| --- | --- |
| `groups.currency` | The group's main currency: three uppercase letters, default `SGD`. |
| `gyms.currency` | A gym's own currency, or NULL for the group's main currency. Every purchase at the gym is in it. |
| `repayments.currency` | The currency paid, or NULL for the group's main currency (the main currency is always stored as NULL). |
| `purchases.total_price_cents`, `repayments.amount_cents` | Whole minor units of the row's currency: cents for SGD or MYR, whole yen for JPY. The names are kept for the previous app version. |

### Where things are

```
src/core/        the ledger logic and its tests
src/data/        DataApi, the Postgres-function adapter, the dev-only local adapter
src/screens/     the eight screens (Plan.tsx is the calendar), the start page and the forms
src/components/  shared UI pieces, including the punch card and the tab bar
src/lib/         currencies, money, dates, the Plan calendar logic (calendar.ts),
                 CSV, theme, gym colours, remembered groups
src/state/       the loaded group and its computed ledger
supabase/        config, migrations, SQL checks
scripts/         spreadsheet import, local helpers
tests/           the opt-in real-workbook check
e2e/             Playwright walk-through
public/          icons, manifest, service worker, host headers
docs/            user guide, deployment guide, screenshots
.github/         CI and the Supabase keep-alive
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
for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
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
| `npm run e2e:currencies` | Playwright check of a group with SGD, MYR and JPY, same requirements |

`npm test` covers:

- the ledger rules, including debts per currency (`src/core/ledger.test.ts`);
- the currency table, money, date and CSV helpers, the theme, gym colour
  assignment and remembered groups (`src/lib/*.test.ts`);
- the screens with more than one currency, and the currency guards in the
  local adapter (`src/screens/Currencies.test.tsx`);
- the Plan calendar logic: the Monday-first month grid (28 to 31 days, year
  boundaries), uses grouped by day and gym, the member filter, "last climbed"
  with day differences, and that no time zone shifts a day
  (`src/lib/calendar.test.ts`);
- the Plan screen: dots and day names, month navigation, keyboard use,
  selecting a day, the member filter, the empty state and the fifth tab
  (`src/screens/Plan.test.tsx`);
- the punch card (`src/components/PunchCard.test.tsx`);
- the Log a use, Add purchase and gym forms and the start page
  (`src/screens/*.test.tsx`);
- the spreadsheet row mapping (`scripts/lib/mapWorkbook.test.ts`).

`npm run test:sql` needs a superuser connection to a database that has every
migration applied (path B: `postgres://postgres:postgres@127.0.0.1:54322/postgres`).
It checks that the anonymous role cannot touch tables directly, that a group
link cannot reach another group's data, and that each function behaves,
including older argument lists that installed copies of the app may still send.

`npm run e2e` needs the app running and Playwright with Chromium installed
(`npm i -D playwright && npx playwright install chromium`); Playwright is not
a dependency of the app. Screenshots go to `$SCREENS_DIR` (default
`e2e/screens`, git-ignored). Set `COLOR_SCHEME=dark` to run it in dark mode,
or `VIEWPORT_WIDTH=360` for a narrower phone.
The pictures in `docs/images/` come from this walk-through, except
`8-settle-two-currencies.png`, which comes from `npm run e2e:currencies`
(`e2e/two-currencies.mjs`), run the same way.

### Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and on every pull
request, as two jobs:

| Job | Steps |
| --- | --- |
| **App** | `npm ci`, typecheck, lint, `npm test`, production build |
| **Database** | starts PostgreSQL 16, applies every migration in order, runs the SQL checks |

The Playwright walk-through is not part of CI; run it locally before a
release that changes screens.

A second workflow, `.github/workflows/keep-alive.yml`, is not a check: it
calls the database twice a week so a free-plan Supabase project is not paused
(see the deployment guide).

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
- Gym default validity and colour are left unset.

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
  `keep_alive()` database function twice a week. It needs the `SUPABASE_URL`
  and `SUPABASE_ANON_KEY` repository secrets and does nothing until they are
  set.

**When a release changes both, update the database first, then the app.**
Migrations are written so the previous version of the app keeps working
against the new database; the reverse is not true.

| Migration | Adds |
| --- | --- |
| `20261124000000_init.sql` | Tables, access model, and the group, member, gym, outlet, purchase, use and repayment functions |
| `20261125000000_keep_alive.sql` | `keep_alive()` for the scheduled ping |
| `20261126000000_use_notes.sql` | Comments on uses; uses by someone outside the group |
| `20261129000000_gym_color.sql` | A colour per gym |
| `20261130000000_currencies.sql` | A main currency per group (`create_group` takes one; `set_group_currency` changes it), a currency per gym and per repayment, and the guards against relabelling amounts |

## Known limits

- No individual logins: the group link is the only protection, and the app
  does not record who made a change.
- No exchange rates: amounts in different currencies are never converted or
  totalled, and a currency is set per gym, not per purchase.
- A gym's currency, and a group's main currency, cannot be changed once
  priced entries exist in it (see the ledger rules above).
- The spreadsheet import always imports into the group's main currency.
- Entries need an internet connection; only the app shell opens offline.
- No notifications; expiry warnings show inside the app.
- Money from selling a pass to someone outside the group is not tracked,
  only noted in the comment.
