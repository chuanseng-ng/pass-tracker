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
- **Plan: sessions and climbing history.** A month calendar with a ring for
  every planned session and a dot per gym on every day someone climbed, the
  chosen day's sessions and entries, what is coming up, and when each gym and
  outlet was last climbed ("BM · Bugis · 17 Nov · 16 days ago").
- **Planned sessions.** Anyone can plan a session: a day, a start time, an
  optional end time (or just the day), a gym and outlet, and a note. Others
  answer Going, Interested or Can't go. Several sessions a day are allowed,
  including two at one gym. A session can also be at a one-time place typed
  in for that session only, for a visit while travelling. Uses logged from a
  session stay linked to it.
- **Times and time zones.** A session's time is the wall-clock time at its
  place. The group has a home time zone, a gym abroad can have its own, and a
  one-time place has its own. Times are shown in the place's time, and in the
  viewer's own as well when the device is in another zone ("7:00 pm · Tokyo
  time. That is 6:00 pm for you in Singapore.").
- **Calendar links.** A session can be added to a phone calendar (an `.ics`
  file, or Google Calendar's pre-filled page) and shared to a chat as text
  with a link that opens it in the app. Each member also has a **personal
  calendar feed** that Google Calendar, Apple Calendar, Outlook and others
  subscribe to once: it holds the planned sessions that member is Going or
  Interested for, and stays up to date. It is one-way, from the app to the
  calendar.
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
  <img src="docs/images/10-plan-sessions.png" alt="Plan: a month with rings for planned sessions and a dot for climbing, the chosen day's sessions, and what is next" width="195">
  <img src="docs/images/11-session.png" alt="A session: where and when, who is coming, your answer, logging uses, and the calendar and chat buttons" width="195">
  <img src="docs/images/12-new-session.png" alt="New session at a one-time place in another time zone, with the time for the viewer" width="195">
  <img src="docs/images/9-plan.png" alt="Plan with nothing planned: a dot per gym climbed, the chosen day's entries, and when each gym and outlet was last climbed" width="195">
</p>
<p>
  <img src="docs/images/13-session-calendar.png" alt="A session with Add to my calendar open: an .ics file or Google Calendar, and Share to chat" width="195">
  <img src="docs/images/14-calendar-feed.png" alt="The Calendar feed section in Settings: subscribe links, Copy link and Reset link" width="195">
</p>

## How it fits together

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

- **Frontend**: React + TypeScript + Vite single-page app, installable as a
  PWA (`public/manifest.webmanifest`, `public/sw.js`). Static files, served
  by Cloudflare (`wrangler.jsonc`).
- **Worker**: one small Cloudflare Worker (`worker/`) that serves
  `GET /feed/<feed key>.ics` and nothing else. `wrangler.jsonc` runs it ahead
  of the static files only for `/feed/*`; every other request is served from
  `dist/` exactly as before, including `index.html` for unknown paths. See
  [Calendar links](#calendar-links).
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
    uuid owner_id FK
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

| Column | Meaning |
| --- | --- |
| `groups.currency` | The group's main currency: three uppercase letters, default `SGD`. |
| `gyms.currency` | A gym's own currency, or NULL for the group's main currency. Every purchase at the gym is in it. |
| `repayments.currency` | The currency paid, or NULL for the group's main currency (the main currency is always stored as NULL). |
| `purchases.total_price_cents`, `repayments.amount_cents` | Whole minor units of the row's currency: cents for SGD or MYR, whole yen for JPY. The names are kept for the previous app version. |
| `groups.time_zone` | The group's home time zone, an IANA name such as `Asia/Singapore` (the default). Can always be changed. |
| `gyms.time_zone` | A gym's own time zone, or NULL for the group's. |
| `sessions.gym_id`, `sessions.place_name` | Exactly one is set: a gym from Settings, or the name of a one-time place. `outlet_id` needs a gym. |
| `sessions.time_zone` | Only for a one-time place: its zone, or NULL for the group's. A gym session uses the gym's zone. |
| `sessions.session_date`, `start_time`, `end_time` | The wall-clock date and times at the place, stored as entered with no zone. `start_time` NULL means "time to be decided"; `end_time` needs a start and must be after it. |
| `session_attendees` | One row per member per session who has answered; no row means "no answer yet". |
| `uses.session_id` | The session a use was logged from, or NULL. It can only point at a session of the same group at the same gym, and is set to NULL when the session is deleted. |
| `members.calendar_feed_key` | The key in the address of the member's calendar feed: 64 random hex characters, unique, NULL until the feed is first asked for, replaced by a reset. It is not the group link and opens only `get_calendar_feed`. No function returns it except `get_calendar_feed_key` and `reset_calendar_feed_key`, which need the group link; `get_group_data` never includes it. |

### Sessions, uses and time zones

Planned sessions are the one thing here that is not about passes, and the
ledger never reads them. What the Plan tab shows is worked out on the device
by two pure modules:

- `src/lib/calendar.ts` folds uses into sessions (`buildPlan`). A use belongs
  to the session it was logged from; an unlinked use joins the session on its
  day at its gym when there is exactly one, and otherwise stays a climb of its
  own. A gym session is *planned*, *climbed* (a use is shown under it) or *not
  logged* (its day has passed with none). A one-time place can have no uses,
  so once its day has passed it counts as climbed for everyone marked Going.
- `src/lib/timezones.ts` turns a session's date, wall-clock time and zone
  into a moment and shows it on the viewer's clock, using only `Intl`. The
  zone is the one-time place's, else the gym's, else the group's. The viewer's
  time is added only when it reads differently from the place's. A time that
  happens twice when clocks go back means the first; one that is skipped when
  clocks go forward is taken on the old offset.

Identity is still the "Viewing as" member: the answer buttons act for whoever
that device is viewing as.

### Calendar links

Three ways out of the app, all one-way:

- **Add to my calendar** (session screen) is made entirely in the browser: an
  `.ics` file with the one event, or Google Calendar's pre-filled "new event"
  link. No server is involved.
- **Share to chat** (session screen) uses the Web Share API where the device
  has it, and otherwise copies the same text and link. The link is the
  session's address in the app, so it contains the group link.
- **The personal calendar feed** is an address a calendar app reads again and
  again: `https://<site>/feed/<feed key>.ics`.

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

- `src/lib/ical.ts` writes the iCalendar text (RFC 5545) for both the single
  event and the feed. It is pure and runs in the browser and in the Worker. A
  timed session is written as a moment in UTC (`DTSTART:20261212T110000Z`),
  worked out from its wall-clock time and zone with `src/lib/timezones.ts`, so
  no `VTIMEZONE` block is needed and every calendar app converts it
  correctly. A session with no end time lasts two hours. A day-only session is
  an all-day event. Every event's `UID` is `session-<id>@pass-tracker`, so a
  calendar updates an event instead of adding another.
- `src/lib/calendarLinks.ts` builds the Google Calendar links, the feed's
  `https://` and `webcal://` addresses and the chat message.
- **The feed key** is separate from the group link. `get_calendar_feed_key`
  and `reset_calendar_feed_key` take the group link and a member;
  `get_calendar_feed` takes only the key and returns that member's Going and
  Interested sessions with the names needed to draw them, and nothing else: no
  group link, no ids other than the sessions' own, no passes, no money. An
  unknown key and a deactivated member's key both return nothing, without an
  error. A feed key cannot be used as a group link, or the other way round.
- **The Worker** (`worker/feed.ts`, with `worker/index.ts` as the entry point)
  answers `GET` and `HEAD` on `/feed/<key>.ics`: 200 with
  `Content-Type: text/calendar; charset=utf-8` and
  `Cache-Control: private, max-age=300`; 404 for an unknown key or any other
  address under `/feed/`; 502 when the database cannot be reached (so a
  calendar app keeps what it has instead of emptying); 503 when the site was
  built without Supabase settings. Anything not under `/feed/` it hands to the
  static files.
- **No extra deploy step.** The Worker needs the Supabase URL and anon key at
  run time. `npm run build` writes the two values it was built with to
  `dist/feed-config.json` (a small plugin in `vite.config.ts`), and the Worker
  reads that file through its static-files binding. Both values are public
  and already inside the app's JavaScript. The Worker variables `SUPABASE_URL`
  and `SUPABASE_ANON_KEY`, when both are set, take precedence.

#### Trying the calendar feed

`npm run dev` is Vite only: it has no Worker, so the feed links in Settings
are shown but nothing answers at them. To try the feed, serve the built site
with its Worker against a local database (path C below, or path B with the
values `npx supabase status` prints):

```sh
npm run dev:rpc                                    # terminal 1: the database stand-in (path C)
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-dev npm run build
npx wrangler dev                                   # terminal 2: the site and Worker on http://127.0.0.1:8787
```

Open `http://127.0.0.1:8787`, create a group, plan a session, then open
**Settings → Calendar feed**, copy the link and fetch it:

```sh
curl -i http://127.0.0.1:8787/feed/<feed key>.ics
```

`npm run e2e:feed` does all of that through the database functions and checks
the result (see [Checks](#checks)). Run `npm run build` again after changing
the app; `wrangler dev` picks up changes to `worker/` by itself.

### Where things are

```
src/core/        the ledger logic and its tests
src/data/        DataApi, the Postgres-function adapter, the dev-only local adapter
src/screens/     the screens (Plan.tsx is the calendar, Session.tsx one planned
                 session), the start page and the forms (SessionForm.tsx is New session)
src/components/  shared UI pieces, including the punch card, the tab bar, the
                 session pieces (SessionParts.tsx) and the Calendar feed
                 section of Settings (CalendarFeed.tsx)
src/lib/         currencies, money, dates, the Plan calendar and session logic
                 (calendar.ts), time zones (timezones.ts), iCalendar text
                 (ical.ts), calendar and chat links (calendarLinks.ts), CSV,
                 theme, gym colours, remembered groups
src/state/       the loaded group and its computed ledger
worker/          the Cloudflare Worker that serves the calendar feeds
                 (feed.ts; index.ts is the entry point) and its tests
supabase/        config, migrations, SQL checks
scripts/         spreadsheet import, local helpers
tests/           the session rules through the DataApi, and the opt-in real-workbook check
e2e/             Playwright walk-through, the currency, session and calendar
                 link checks, and the calendar feed check (no browser)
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
| `npm run typecheck` | TypeScript: app, scripts and the Worker |
| `npm run lint` | ESLint |
| `npm run build` | Typecheck, then production build into `dist/` |
| `npm run test:sql` | Access-model and function checks against `$DATABASE_URL` (rolled back afterwards) |
| `npm run e2e` | Playwright walk-through at 390×844 against `$BASE_URL` |
| `npm run e2e:currencies` | Playwright check of a group with SGD, MYR and JPY, same requirements |
| `npm run e2e:sessions` | Playwright check of planned sessions, answers, time zones and uses logged from a session, with the browser in Singapore; same requirements |
| `npm run e2e:calendar` | Playwright check of Add to my calendar (the Google link and the downloaded `.ics`), Share to chat (clipboard and share sheet) and the Calendar feed section; same requirements |
| `npm run e2e:feed` | The calendar feed end to end, no browser: creates a group through `$RPC_URL`, fetches `/feed/<key>.ics` from `$SITE_URL` and checks it with an independent parser. Needs `npx wrangler dev` and a database (see [Trying the calendar feed](#trying-the-calendar-feed)) |
| `npx wrangler deploy --dry-run` | Bundles the Worker with `dist/` as a deploy would and stops before uploading; needs no Cloudflare account |

`npm test` covers:

- the ledger rules, including debts per currency (`src/core/ledger.test.ts`);
- the currency table, money, date and CSV helpers, the theme, gym colour
  assignment and remembered groups (`src/lib/*.test.ts`);
- the screens with more than one currency, and the currency guards in the
  local adapter (`src/screens/Currencies.test.tsx`);
- the Plan calendar logic: the Monday-first month grid (28 to 31 days, year
  boundaries), uses grouped by day and gym, the member filter, "last climbed"
  per gym and outlet with day differences, and that no time zone shifts a day
  (`src/lib/calendar.test.ts`);
- the Plan screen: dots and day names, month navigation, keyboard use,
  selecting a day, the member filter, the empty state and the fifth tab
  (`src/screens/Plan.test.tsx`);
- time zones: a date and wall-clock time in a zone as a moment and back,
  daylight-saving changes in Europe/London and America/New_York (skipped and
  repeated times), half-hour and quarter-hour zones, date rollover in both
  directions, the "for you" line and when it is left out, zone names and the
  picker list (`src/lib/timezones.test.ts`);
- sessions on the calendar: which session a use is shown under, planned,
  climbed and not logged, several sessions a day, rings and dots, day names,
  "Next up" and the member filter (`src/lib/planSessions.test.ts`);
- the session rules through the `DataApi`, against the in-memory adapter:
  saving, editing and cancelling sessions, answers, time zones, uses linked
  to a session, nothing crossing groups, and what the Postgres-function
  adapter sends (`tests/sessionRules.test.ts`). Set
  `PASS_TRACKER_TEST_DATABASE_URL` to run the same rules through the real
  Postgres functions as well;
- the session screens: Plan with sessions, the session screen and its answer
  buttons, New and Edit session, logging a use from a session, and the time
  zone choices in Settings and the gym form (`src/screens/Sessions.test.tsx`);
- iCalendar text: CRLF line endings, folding at 75 octets without splitting a
  character, escaping, stable UIDs, UTC times across daylight-saving changes
  and date rollover, all-day events, and what an independent parser
  (`ical.js`, a dev dependency) reads back (`src/lib/ical.test.ts`);
- the Google Calendar links, feed addresses and chat message
  (`src/lib/calendarLinks.test.ts`);
- the calendar links on the screens: the chooser, the downloaded `.ics`,
  sharing with and without a share sheet, and the Calendar feed section with
  Copy link and Reset link (`src/screens/CalendarLinks.test.tsx`);
- the Worker, with `fetch` passed in: the feed's status and headers, 404 for
  unknown keys and other addresses, 502 and 503, where the Supabase settings
  come from, and that everything else goes to the static files
  (`worker/feed.test.ts`);
- the punch card (`src/components/PunchCard.test.tsx`);
- the Log a use, Add purchase and gym forms and the start page
  (`src/screens/*.test.tsx`);
- the spreadsheet row mapping (`scripts/lib/mapWorkbook.test.ts`).

`npm run test:sql` needs a superuser connection to a database that has every
migration applied (path B: `postgres://postgres:postgres@127.0.0.1:54322/postgres`).
It checks that the anonymous role cannot touch tables directly, that a group
link cannot reach another group's data, and that each function behaves,
including older argument lists that installed copies of the app may still send.
For calendar feeds it checks that a key is stable until reset, that a reset
stops the old key working, that a feed key is not a group link (and the other
way round), that a feed holds only its member's Going and Interested sessions
and never another member's or group's, and that it carries no group link.

`npm run e2e` needs the app running and Playwright with Chromium installed
(`npm i -D playwright && npx playwright install chromium`); Playwright is not
a dependency of the app. Screenshots go to `$SCREENS_DIR` (default
`e2e/screens`, git-ignored). Set `COLOR_SCHEME=dark` to run it in dark mode,
or `VIEWPORT_WIDTH=360` for a narrower phone.
The pictures in `docs/images/` come from this walk-through, except
`8-settle-two-currencies.png`, which comes from `npm run e2e:currencies`
(`e2e/two-currencies.mjs`), and `10-plan-sessions.png`, `11-session.png`,
`12-new-session.png` and `gym-colour.png`, which come from
`npm run e2e:sessions` (`e2e/sessions.mjs`), and `13-session-calendar.png`
and `14-calendar-feed.png`, which come from `npm run e2e:calendar`
(`e2e/calendar-links.mjs`), all run the same way.

### Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and on every pull
request, as two jobs:

| Job | Steps |
| --- | --- |
| **App** | `npm ci`, typecheck, lint, `npm test` (the Worker's code and tests included), production build, `wrangler deploy --dry-run` |
| **Database** | starts PostgreSQL 16, applies every migration in order, runs the SQL checks |

The dry run bundles the Worker and stops; it needs no Cloudflare credentials
and deploys nothing. The Playwright checks and `npm run e2e:feed` are not part
of CI; run them locally before a release that changes screens or the feed.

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
  `/g/<token>`) together with the calendar feed Worker (`worker/index.ts`),
  `public/_headers` sets caching and security headers, and `.nvmrc` pins
  Node 22 for hosted builds. The commands are the same as before the Worker
  existed, and nothing has to be set on the Worker.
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
| `20261204000000_sessions.sql` | Planned sessions and answers (`save_session`, `delete_session`, `set_session_attendance`), a time zone per group (`create_group` takes one; `set_group_time_zone` changes it) and per gym (`save_gym`), and uses linked to a session (`save_use`) |
| `20261205000000_calendar_feed.sql` | A calendar feed key per member (`members.calendar_feed_key`), `get_calendar_feed_key` and `reset_calendar_feed_key` (group link + member), and `get_calendar_feed` (feed key only), which returns one member's Going and Interested sessions |

## Known limits

- No individual logins: the group link is the only protection, and the app
  does not record who made a change.
- No exchange rates: amounts in different currencies are never converted or
  totalled, and a currency is set per gym, not per purchase.
- A gym's currency, and a group's main currency, cannot be changed once
  priced entries exist in it (see the ledger rules above).
- The spreadsheet import always imports into the group's main currency.
- Entries need an internet connection; only the app shell opens offline.
- No notifications; expiry warnings show inside the app, and nobody is told
  when a session is planned, changed, cancelled or answered. A calendar app
  subscribed to the feed may show its own reminders, but the app sends none.
- Calendar links are one-way, from the app to the calendar. Nothing changed
  or deleted in a calendar app comes back, and an event added with "Add to my
  calendar" is a copy that does not follow later changes to the session.
- The calendar feed is only as fresh as the calendar app makes it. The feed
  itself is always current (it may be reused for five minutes), but apps
  re-read it on their own schedule: Google Calendar can take several hours,
  and none of them can be told to refresh from here.
- The feed holds planned sessions only, and only those its member is Going or
  Interested for. Past climbing from logged uses is not in it. Sessions are
  not in the CSV export.
- Anyone who has a member's feed address can read that member's planned
  sessions until the link is reset. It gives no other access.
- A session with a start time but no end is shown as two hours long in a
  calendar.
- A session's end time must be later on the same day as its start, and a
  one-time place cannot have pass uses logged against it.
- With two sessions at one gym on one day, only uses logged from a session's
  own screen can be told apart; a use logged from Home that day shows as a
  separate climb.
- Money from selling a pass to someone outside the group is not tracked,
  only noted in the comment.
