# Architecture & Technical Reference

This document holds the deeper technical details for **pass-tracker**: how the frontend, Cloudflare Worker, and Supabase database fit together, how the pure ledger computes balances and debts, the database schema, the personal calendar feed internals, tests, CI, and SQL migrations.

For a high-level overview and local quick start, see [README.md](../README.md). For step-by-step hosting instructions, see [DEPLOYMENT.md](DEPLOYMENT.md).

## Contents

- [System Overview](#system-overview)
- [Nothing Computed Is Stored (The Ledger)](#nothing-computed-is-stored-the-ledger)
- [Data Model](#data-model)
- [Sessions, Uses & Time Zones](#sessions-uses--time-zones)
- [Calendar Links & Personal Feed](#calendar-links--personal-feed)
- [Trying the Calendar Feed Locally](#trying-the-calendar-feed-locally)
- [Repository Layout](#repository-layout)
- [Tests & Quality Checks](#tests--quality-checks)
- [Continuous Integration](#continuous-integration)
- [Database Migrations](#database-migrations)

---

## System Overview

```mermaid
flowchart LR
  subgraph device["Phone or browser"]
    app["Pass tracker<br/>React single-page app, PWA"]
    local[("localStorage<br/>viewing as, theme,<br/>recent groups")]
  end

  calendar["Calendar app<br/>Google, Apple, Outlook"]

  subgraph cloudflare["Cloudflare Workers"]
    host["Static files from dist/<br/>the app, feed-config.json"]
    worker["Worker<br/>GET /feed/&lt;feed key&gt;.ics"]
  end

  subgraph supabase["Supabase project"]
    api["Data API<br/>/rest/v1/rpc/&lt;function&gt;"]
    fn["Postgres functions<br/>SECURITY DEFINER<br/>group link token → group<br/>feed key → one member's feed"]
    db[("Tables<br/>row level security on,<br/>no policies")]
  end

  subgraph github["GitHub"]
    repo["This repository"]
    ci["Actions: CI<br/>typecheck, lint, tests, build,<br/>Worker dry run, SQL checks"]
    keep["Actions: keep-alive"]
  end

  app -- "loads the app" --> host
  app -- "token + anon key" --> api --> fn --> db
  app --- local
  calendar -- "subscribes, re-reads<br/>on its own schedule" --> worker
  worker -- "reads Supabase URL<br/>and anon key" --> host
  worker -- "get_calendar_feed(feed key)<br/>+ anon key" --> api
  repo -- "push or pull request" --> ci
  repo -- "build and deploy" --> host
  keep -- "keep_alive() twice a week" --> api
```

- **Frontend**: React 19 + TypeScript + Vite single-page app, installable as a PWA (`public/manifest.webmanifest`, `public/sw.js`). Static files are served by Cloudflare (`wrangler.jsonc`).
- **Worker**: One small Cloudflare Worker (`worker/`) that serves `GET`/`HEAD` on `/feed/<feed key>.ics` and nothing else. `wrangler.jsonc` runs it ahead of static files only for `/feed/*`; every other request is served from `dist/`, including `index.html` fallback for SPA routes like `/g/<token>`. Workers Logs and Traces are enabled via `observability`.
- **Backend**: Supabase (hosted Postgres and its Data API). The group's share token lives in the URL (`/g/<token>`).
- **Access model**: Every table has row-level security enabled with no policies, and table privileges are revoked from `public`, `anon`, and `authenticated`. All reads and writes go through `SECURITY DEFINER` Postgres functions (`set search_path = ''`) that resolve the token to a group first (`supabase/migrations/`). `members.user_id` is already present for individual logins later.
- **Data access**: The UI only talks to the `DataApi` interface (`src/data/api.ts`). `rpcAdapter` calls the Postgres functions; `localAdapter` keeps data in `localStorage` or memory for development and tests only.
- **Per-device settings**: Who you are viewing as, light/dark theme, and recent groups live in browser `localStorage` and never leave the device.
- **Money**: Stored as whole minor units (cents, or whole units for zero-decimal currencies such as JPY) in `total_price_cents` and `amount_cents`. A purchase inherits its gym's currency (`gyms.currency`, falling back to `groups.currency`) and a repayment carries `repayments.currency`. Currencies, symbols, and decimals are defined in `src/lib/currencies.ts`. There are no exchange rates and no conversion anywhere.

---

## Nothing Computed Is Stored (The Ledger)

The database stores only raw user entries. Balances, expiry warnings, shortfalls, and debts are computed on the device every time by one pure module (`src/core/ledger.ts`) with no React, no clock, and no database code. Editing or deleting a row simply recomputes everything.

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

### Ledger Rules

1. A use draws from the owner's batches at that gym bought on or before the use date that have not expired, soonest expiry first (batches without an expiry date draw last).
2. A batch can still be used on its expiry date; anything left the next day is lost to the owner.
3. When the climber is another member, they owe the owner the batch's per-pass price. Uses by the owner, uses by someone outside the group, and visits on a pass from outside the group (`owner_id` null) create no debt.
4. A batch with no price yet produces "unpriced passes owed" until a price is entered.
5. Debts use exact `BigInt` rational arithmetic while summing, are netted per pair, reduced by repayments, and rounded once per pair per currency to the currency's minor unit.
6. Everything stays strictly within one currency. Amounts in different currencies are never netted, added, or converted.

### Currency-Lock Invariants

Because amounts are stored as bare integers whose currency comes from the gym or group, relabelling a currency would silently change what people owe:

- **Gym currency lock**: Refused once the gym has any purchase with a price.
- **Group main currency lock**: Refused once there is a priced purchase at a gym inheriting the main currency, or a repayment in the main currency.
- **Purchase move guard**: A purchase that keeps a price cannot be moved to a gym in a different currency. Clear the price and save first, then enter the new price.

All three guards are enforced in the Postgres functions, mirrored in `localAdapter`, and surfaced immediately in the UI forms.

---

## Data Model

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
  MEMBERS |o--o{ USES : "whose pass"
  MEMBERS |o--o{ USES : "used by"
  MEMBERS ||--o{ REPAYMENTS : "from / to"
  GROUPS ||--o{ SESSIONS : has
  GYMS |o--o{ SESSIONS : at
  OUTLETS |o--o{ SESSIONS : at
  MEMBERS |o--o{ SESSIONS : "planned by"
  SESSIONS ||--o{ SESSION_ATTENDEES : "answers"
  MEMBERS ||--o{ SESSION_ATTENDEES : "answers"
  SESSIONS |o--o{ USES : "logged from"

  GROUPS {
    uuid id PK
    text name
    text share_token "the group link"
    text currency "main currency, default SGD"
    text time_zone "home zone, default Asia/Singapore"
  }
  MEMBERS {
    uuid id PK
    text name
    boolean active
    uuid user_id "for logins later"
    text calendar_feed_key "optional; the key of the member's calendar feed"
  }
  GYMS {
    uuid id PK
    text name
    int default_validity_days "optional"
    text color "optional; empty = automatic"
    text currency "optional; empty = the group's"
    text time_zone "optional; empty = the group's"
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
    uuid owner_id FK "empty = a pass from outside the group"
    uuid used_by_id FK "empty = outside the group"
    date used_on
    int pass_count
    text note "optional comment"
    uuid session_id FK "optional; the session it was logged from"
  }
  REPAYMENTS {
    uuid id PK
    uuid from_member_id FK
    uuid to_member_id FK
    int amount_cents "minor units of its currency"
    text currency "optional; empty = the group's"
    date paid_on
  }
  SESSIONS {
    uuid id PK
    uuid gym_id FK "a gym, or"
    uuid outlet_id FK "optional"
    text place_name "a one-time place: exactly one of the two"
    text time_zone "one-time place only; empty = the group's"
    date session_date "the date at the place"
    time start_time "optional; empty = to be decided"
    time end_time "optional; after start_time"
    text note "optional, up to 200 characters"
    uuid created_by FK "optional"
  }
  SESSION_ATTENDEES {
    uuid session_id PK
    uuid member_id PK
    text status "going, interested or declined"
  }
```

### Column Reference

| Column | Meaning |
| --- | --- |
| `groups.currency` | The group's main currency: three uppercase letters, default `SGD`. |
| `gyms.currency` | A gym's own currency, or `NULL` for the group's main currency. Every purchase at the gym is in it. |
| `repayments.currency` | The currency paid, or `NULL` for the group's main currency (the main currency is always stored as `NULL`). |
| `purchases.total_price_cents`, `repayments.amount_cents` | Whole minor units of the row's currency: cents for SGD/MYR, whole yen for JPY. Column names are kept for backward compatibility. |
| `groups.time_zone` | The group's home IANA time zone (default `Asia/Singapore`). Always changeable. |
| `gyms.time_zone` | A gym's own IANA time zone, or `NULL` for the group's. |
| `sessions.gym_id`, `sessions.place_name` | Exactly one is set: a configured gym or a one-time place name. `outlet_id` requires a gym. |
| `sessions.time_zone` | Only for a one-time place: its zone, or `NULL` for the group's. A gym session uses the gym's zone. |
| `sessions.session_date`, `start_time`, `end_time` | Wall-clock date and times at the place, stored with no zone. `start_time` `NULL` means "time to be decided"; `end_time` requires a start and must be after it. |
| `session_attendees` | One row per member per session who has answered; no row means "no answer yet". |
| `uses.session_id` | The session a use was logged from, or `NULL`. Must point to a session in the same group and at the same gym; cleared to `NULL` if the session is deleted. |
| `members.calendar_feed_key` | 64 random hex characters, unique, `NULL` until first requested, replaced on reset. Opens only `get_calendar_feed`; never included in `get_group_data` or `save_member`. |

---

## Sessions, Uses & Time Zones

Planned sessions are separate from passes and are never read by `src/core/ledger.ts`. The Plan tab is computed on the device by two pure modules:

- **`src/lib/calendar.ts`** (`buildPlan`): Folds uses into sessions. A use belongs to the session it was logged from; an unlinked use joins the session on its day at its gym when there is exactly one, and otherwise stays a standalone climb. A gym session is *planned*, *climbed*, or *not logged* (day passed with no uses). A one-time place cannot have pass uses, so once its day passes it counts as *climbed* for everyone marked Going.
- **`src/lib/timezones.ts`**: Converts a session's wall-clock date/time and IANA zone into an instant and renders it on the viewer's clock using only `Intl` (no timezone library). Zone precedence is one-time place → gym → group. The "for you" line is shown only when the viewer's clock reads differently. Around DST transitions, repeated times take the earlier occurrence and skipped times take the pre-transition offset.

Identity remains the device's **Viewing as** member: attendance answers apply to whoever the device is currently viewing as.

---

## Calendar Links & Personal Feed

All calendar and chat integrations are one-way (app → calendar/chat):

- **Add to my calendar** (session screen): Built entirely in the browser—either a single-event `.ics` download or a pre-filled Google Calendar link.
- **Share to chat** (session screen): Uses the Web Share API when available, falling back to clipboard copy. The link opens the session in the app and therefore contains the group token.
- **Personal calendar feed**: `https://<site>/feed/<feed key>.ics`, served by the Cloudflare Worker.

```mermaid
sequenceDiagram
  participant C as Calendar app
  participant W as Worker (worker/feed.ts)
  participant S as Static files (dist/)
  participant D as Supabase Data API
  C->>W: GET /feed/<feed key>.ics
  W->>S: feed-config.json (unless SUPABASE_URL and SUPABASE_ANON_KEY are set on the Worker)
  S-->>W: Supabase URL and anon key
  W->>D: rpc/get_calendar_feed { p_feed_key }
  D-->>W: the member's sessions, or null
  W-->>C: 200 text/calendar, or 404 for an unknown key
```

- **`src/lib/ical.ts`**: Pure RFC 5545 iCalendar generator shared by the browser and Worker. Timed sessions emit UTC (`DTSTART:20261212T110000Z`) via `src/lib/timezones.ts` so no `VTIMEZONE` block is required. Sessions without an end time default to 2 hours; day-only sessions emit all-day events. Stable UIDs (`session-<id>@pass-tracker`) let calendar apps update existing events in place.
- **`src/lib/calendarLinks.ts`**: Builds Google Calendar URLs, `https://` and `webcal://` subscription addresses, and chat share messages.
- **Feed key isolation**: `get_calendar_feed_key` and `reset_calendar_feed_key` require the group token; `get_calendar_feed` accepts only the feed key and returns only that member's Going and Interested sessions (no group link, no passes, no money). Unknown keys and deactivated members both return `NULL` (404).
- **Worker behavior** (`worker/feed.ts`, entry point `worker/index.ts`):
  - Answers `GET` and `HEAD` on `/feed/<key>.ics` with `200`, `Content-Type: text/calendar; charset=utf-8`, and `Cache-Control: private, max-age=300`.
  - Returns `404` for unknown keys or invalid `/feed/*` paths, `405` for non-read methods, `502` on upstream failure or 10 s timeout (`AbortSignal.timeout`), and `503` when Supabase settings are missing.
  - Emits structured JSON diagnostics via `console.error` on `502`/`503` without logging feed keys, request URLs, or credentials.
  - Reads Supabase settings from Worker vars `SUPABASE_URL`/`SUPABASE_ANON_KEY` if both are set, otherwise from `dist/feed-config.json` emitted by `vite.config.ts` at build time—so standard deploys require no Worker secrets or variables.

---

## Trying the Calendar Feed Locally

`npm run dev` runs Vite only (no Worker), so feed links in Settings are visible but nothing serves `/feed/*`. To test the feed locally against PostgreSQL (setup option C in [README.md](../README.md#local-setup), or option B using values from `npx supabase status`):

```sh
npm run dev:rpc                                    # terminal 1: local RPC stand-in
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-dev npm run build
npx wrangler dev                                   # terminal 2: site + Worker at http://127.0.0.1:8787
```

Open `http://127.0.0.1:8787`, create a group, plan a session, copy the link from **Settings → Calendar feed**, and fetch it:

```sh
curl -i http://127.0.0.1:8787/feed/<feed key>.ics
```

`npm run e2e:feed` automates this end-to-end check with an independent iCalendar parser. Re-run `npm run build` after frontend edits; `wrangler dev` picks up `worker/` edits automatically.

---

## Repository Layout

```text
src/core/        pure ledger logic and tests (ledger.ts)
src/data/        DataApi contract, Postgres RPC adapter, dev/test local adapter
src/screens/     app screens, landing page, and forms
src/components/  shared UI primitives (ui.tsx, ErrorBoundary.tsx, PunchCard.tsx,
                 GymChoice.tsx, SessionParts.tsx, CalendarFeed.tsx)
src/lib/         pure helpers: currencies, money, dates, format, storage, download,
                 calendar, timezones, ical, calendarLinks, csv, theme, gymColors,
                 recentGroups
src/state/       GroupContext provider (loaded group state, ledger, midnight sync)
worker/          Cloudflare Worker serving /feed/<key>.ics (index.ts, feed.ts) + tests
supabase/        config, ordered SQL migrations, access-model & function SQL checks
scripts/         local Supabase RPC stand-in (dev:rpc)
tests/           cross-layer tests (session rules, service worker, PWA assets)
e2e/             Playwright walk-throughs and calendar-feed end-to-end check
public/          app icons (SVG, PNG, Apple touch, maskable), manifest, sw.js, _headers
docs/            USER_GUIDE.md, DEPLOYMENT.md, ARCHITECTURE.md, screenshots
.github/         CI and scheduled Supabase keep-alive workflows
```

---

## Tests & Quality Checks

### Unit & Component Suite (`npm test`)

Vitest runs with synthetic data only and covers:

- **Ledger rules** (`src/core/ledger.test.ts`): draw order, expiry, shortfalls, exact `BigInt` rounding, multi-currency debts/repayments, unpriced passes, visits on outside passes, and currency-lock helpers.
- **Helpers & utilities** (`src/lib/*.test.ts`): currencies, money formatting/parsing, dates, CSV exports, theme tokens & contrast, gym colour assignment, remembered groups, `storage`/`download`/`format` utilities, time zones (including DST transitions and date rollover), iCalendar RFC 5545 output validated by `ical.js`, and calendar/chat link builders.
- **Plan calendar & sessions** (`src/lib/calendar.test.ts`, `src/lib/planSessions.test.ts`): Monday-first grids, day grouping, People filter, Last climbed visit grid, session status & use linking, rings/dots, and upcoming sessions.
- **DataApi session rules** (`tests/sessionRules.test.ts`): session CRUD, attendance, time zones, linked uses, group isolation, and RPC payloads. Set `PASS_TRACKER_TEST_DATABASE_URL` to also run these directly against PostgreSQL.
- **Screens & components** (`src/screens/*.test.tsx`, `src/components/*.test.tsx`, `src/state/GroupContext.test.tsx`): Home, Landing, UseForm (including outside passes and preview memoization), PurchaseForm, GymForm (including colour, currency, time zone, and partial-save recovery), Plan, Sessions, CalendarLinks, PunchCard, ErrorBoundary, and GroupContext lifecycle.
- **Worker, SW & PWA assets** (`worker/feed.test.ts`, `tests/sw.test.ts`, `tests/pwaAssets.test.ts`): feed status/headers, timeout & structured non-leaking error logs, static fallback, service worker cache safety and `/feed/*` exclusion, and PWA icon dimensions/manifest wiring.

### Database Checks (`npm run test:sql`)

Requires a superuser connection (`$DATABASE_URL`) to a database with every migration applied (e.g. local Supabase `postgres://postgres:postgres@127.0.0.1:54322/postgres`). Rolls back all changes afterwards and verifies:

- `anon` cannot touch tables directly.
- A group token cannot access another group's rows.
- Every RPC behaves as specified, including legacy argument lists for backward compatibility.
- Feed keys are stable until reset, revoked immediately on reset, distinct from group tokens, scoped to Going/Interested sessions of active members only, and never expose group links.

### End-to-End & Screenshot Scripts

Playwright is not a package dependency (`npm i -D playwright && npx playwright install chromium`). Point `$BASE_URL` at a running app; screenshots go to `$SCREENS_DIR` (default `e2e/screens`, git-ignored). Supports `COLOR_SCHEME=dark` and `VIEWPORT_WIDTH=360`.

| Script | Screenshots / Coverage |
| --- | --- |
| `npm run e2e` (`e2e/walkthrough.mjs`) | Main walkthrough (`1-home.png`–`7-group-overview.png`, `9-plan.png`, `home-dark.png`) |
| `npm run e2e:currencies` (`e2e/two-currencies.mjs`) | Multi-currency SGD/MYR/JPY flow (`8-settle-two-currencies.png`) |
| `npm run e2e:sessions` (`e2e/sessions.mjs`) | Planned sessions, time zones, gym colours (`10-plan-sessions.png`–`12-new-session.png`, `gym-colour.png`) |
| `npm run e2e:calendar` (`e2e/calendar-links.mjs`) | Calendar chooser, `.ics` download, share sheet, feed UI (`13-session-calendar.png`, `14-calendar-feed.png`) |
| `npm run e2e:feed` (`e2e/calendar-feed.mjs`) | Headless feed check against `$RPC_URL` + `$SITE_URL` (`wrangler dev`) |

---

## Continuous Integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request:

| Job | Steps |
| --- | --- |
| **App** | `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npx --yes wrangler@4 deploy --dry-run` |
| **Database** | PostgreSQL 16 service, `supabase/local-postgres-roles.sql`, all `supabase/migrations/*.sql` in order, `supabase/checks/functions_check.sql` |

Playwright scripts and `npm run e2e:feed` run locally before releases that change screens or feed behavior. `.github/workflows/keep-alive.yml` is separate from CI and pings `keep_alive()` twice a week when repository secrets are configured (see [DEPLOYMENT.md](DEPLOYMENT.md#6-keep-free-plan-supabase-awake-optional)).

---

## Database Migrations

> [!IMPORTANT]
> When a release changes both database and app, **apply migrations first (`npx supabase db push`), then deploy the app**. Migrations are written to remain backward-compatible with older deployed copies of the app; the reverse is not guaranteed.

| Migration | Adds |
| --- | --- |
| `20261124000000_init.sql` | Tables, RLS access model, and group/member/gym/outlet/purchase/use/repayment RPCs |
| `20261125000000_keep_alive.sql` | `keep_alive()` for the scheduled Supabase ping |
| `20261126000000_use_notes.sql` | Comments on uses; uses by someone outside the group |
| `20261129000000_gym_color.sql` | Per-gym palette colour |
| `20261130000000_currencies.sql` | Group main currency (`create_group`, `set_group_currency`), gym & repayment currencies, and relabelling lock guards |
| `20261204000000_sessions.sql` | Planned sessions & attendance (`save_session`, `delete_session`, `set_session_attendance`), group/gym time zones, and session-linked uses |
| `20261205000000_calendar_feed.sql` | Per-member `calendar_feed_key`, `get_calendar_feed_key`, `reset_calendar_feed_key`, and `get_calendar_feed` |
| `20261206000000_purchase_currency_guard.sql` | Database guard in `save_purchase` preventing a priced purchase from moving to a gym in another currency |
| `20261223000000_outside_pass.sql` | Nullable `uses.owner_id` for visits on a pass from outside the group (requiring a member climber) |
