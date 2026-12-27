<div align="center">
  <img src="public/icon.svg" alt="Pass tracker icon" width="64" height="64">
  <h1>pass-tracker</h1>
  <p>A mobile-first web app for friends who share multi-entry climbing-gym passes—tracking who bought them, who used them, what expires soon, who owes whom, and when you're climbing next.</p>

  <p>
    <a href="https://github.com/chuanseng-ng/pass-tracker/actions/workflows/ci.yml"><img src="https://github.com/chuanseng-ng/pass-tracker/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
    <a href="https://github.com/chuanseng-ng/pass-tracker/actions/workflows/keep-alive.yml"><img src="https://github.com/chuanseng-ng/pass-tracker/actions/workflows/keep-alive.yml/badge.svg" alt="Keep Supabase awake"></a>
    <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
    <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6">
    <img src="https://img.shields.io/badge/Supabase-Postgres-3FCF8E?logo=supabase&logoColor=white" alt="Supabase Postgres">
    <img src="https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
    <img src="https://img.shields.io/badge/PWA-installable-5A0FC8?logo=pwa&logoColor=white" alt="Installable PWA">
  </p>

  <p>
    <strong><a href="docs/USER_GUIDE.md">User Guide</a></strong> &nbsp;·&nbsp;
    <strong><a href="docs/DEPLOYMENT.md">Deployment Guide</a></strong> &nbsp;·&nbsp;
    <strong><a href="docs/ARCHITECTURE.md">Architecture &amp; Data Model</a></strong>
  </p>
</div>

> [!TIP]
> **Just using the app?** Head straight to the **[User Guide](docs/USER_GUIDE.md)**—it walks through every screen in plain language.

---

<p align="center">
  <img src="docs/images/1-home.png" alt="Home: punch-card passes, money owed and expiry warning" width="195">
  <img src="docs/images/2-log-use.png" alt="Log a use: gym, whose pass, who climbed, comment" width="195">
  <img src="docs/images/10-plan-sessions.png" alt="Plan: month calendar with planned sessions and climbs" width="195">
  <img src="docs/images/home-dark.png" alt="Home in dark mode" width="195">
</p>

<details>
<summary>More screenshots (purchases, history, settle up, group overview, sessions, calendar feed)</summary>
<br>
<p align="center">
  <img src="docs/images/3-add-purchase.png" alt="Add purchase" width="195">
  <img src="docs/images/4-history.png" alt="History: uses and purchases by month" width="195">
  <img src="docs/images/5-settle-up.png" alt="Settle up" width="195">
  <img src="docs/images/7-group-overview.png" alt="Group overview" width="195">
</p>
<p align="center">
  <img src="docs/images/8-settle-two-currencies.png" alt="Settle up with two currencies" width="195">
  <img src="docs/images/9-plan.png" alt="Plan with Last climbed grid" width="195">
  <img src="docs/images/11-session.png" alt="Session details, answers, and logging uses" width="195">
  <img src="docs/images/12-new-session.png" alt="New session at a one-time place in another time zone" width="195">
</p>
<p align="center">
  <img src="docs/images/13-session-calendar.png" alt="Add to calendar and Share to chat" width="195">
  <img src="docs/images/14-calendar-feed.png" alt="Personal calendar feed in Settings" width="195">
  <img src="docs/images/gym-colour.png" alt="Choosing a gym colour" width="195">
</p>
</details>

*All screenshots use a made-up group.*

---

## Key Features

**Passes & Balances**
- **Punch-card tickets**: One hole per pass in currently valid batches (empty = used, solid = left), with automatic colour coding per gym and expiry warnings.
- **FIFO expiry drawing**: Uses draw from the soonest-expiring batch first; unused expired passes drop out of totals and never charge others.
- **Flexible logging**: Log uses on a friend's pass, passes sold/gifted to someone outside the group (with optional comments), or visits on your own outside pass (day pass / membership).

**Money & Currencies**
- **Automatic netting**: Per-pass cost computed from each batch's total price, netted per pair of people, and reduced by recorded repayments.
- **Multi-currency without conversion**: Set a group main currency plus per-gym currencies for gyms abroad—each currency is tracked and settled separately.
- **Editable history**: Edit or delete any purchase, use, or repayment at any time; balances and debts recompute from scratch.

**Plan & Calendar**
- **Monthly climbing calendar**: Rings for planned sessions, coloured dots for logged climbs, People filter chips, Next up list, and a **Last climbed** grid showing who was at each outlet's latest visit.
- **Time-zone aware sessions**: Supports configured gyms and one-time travel places; shows wall-clock time at the venue plus local conversion when viewing from another zone.
- **Calendar & chat export**: One-tap `.ics` download, Google Calendar link, Web Share / clipboard chat message, and a personal subscribable iCalendar feed (`/feed/<key>.ics`).

**App Experience**
- **Installable PWA**: Works on iPhone and Android home screens, remembers the last group opened, supports light/dark/system themes, and exports both entries and sessions as CSV.
- **No logins yet**: Each group uses one long, unguessable link (`/g/<token>`). Anyone with the link can view and edit that group.

---

## How It Works

```mermaid
flowchart LR
  app["Phone / Browser<br/>React SPA + PWA"] -- "loads app" --> cf["Cloudflare Workers<br/>dist/ static files + /feed/*.ics"]
  app -- "token + anon key" --> sb["Supabase Postgres<br/>SECURITY DEFINER RPCs + RLS"]
  cal["Calendar App<br/>Apple / Google / Outlook"] -- "GET /feed/&lt;key&gt;.ics" --> cf --> sb
```

- **Pure client-side ledger**: The database stores only entered rows; `src/core/ledger.ts` computes balances, expiry warnings, shortfalls, and exact `BigInt` debts on the device.
- **Locked-down Postgres**: RLS is enabled with zero policies and table privileges revoked; all access goes through token-checked `SECURITY DEFINER` RPCs.
- **Single-deploy Worker**: `wrangler.jsonc` serves static files from `dist/` and runs `worker/index.ts` only for `/feed/*`, reading Supabase config from build-generated `dist/feed-config.json`.

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for the full ER diagram, column reference, ledger rules, calendar feed flow (including [Trying the calendar feed locally](docs/ARCHITECTURE.md#trying-the-calendar-feed-locally)), test inventory, and SQL migration history.

---

## Local Setup

Requires **Node 22+**. Install dependencies first:

```sh
npm install
```

Then choose one of three ways to run:

### A. Quickest: no database (browser storage)

```sh
npm run dev
```

Without Supabase settings, dev mode stores groups in `localStorage` (shown by a banner). Production builds never fall back to `localStorage`.

### B. Local Supabase (requires Docker)

```sh
npx supabase start          # starts local stack and applies supabase/migrations
npx supabase status         # prints API URL and anon key
cp .env.example .env.local  # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

After changing a migration, run `npx supabase db reset`.

### C. Plain local PostgreSQL (no Docker)

```sh
createdb pass_tracker
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/pass_tracker
psql "$DATABASE_URL" -f supabase/local-postgres-roles.sql
for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
npm run dev:rpc                                                   # stand-in API on http://127.0.0.1:54321
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=local-dev npm run dev
```

---

## Commands & Checks

| Command | What it does |
| --- | --- |
| `npm run dev` | Start Vite dev server |
| `npm test` | Run unit, component, SW, PWA, and Worker tests (Vitest) |
| `npm run typecheck` | Type-check app, scripts, and Worker (`tsc -b`) |
| `npm run lint` | Run ESLint across app, Worker, scripts, tests, and e2e |
| `npm run build` | Type-check and build production bundle into `dist/` |
| `npm run test:sql` | Run Postgres access-model & RPC checks against `$DATABASE_URL` (rolled back) |
| `npx wrangler deploy --dry-run` | Verify Worker + `dist/` bundle without deploying or needing Cloudflare credentials |
| `npm run e2e` *(+ `:currencies`, `:sessions`, `:calendar`, `:feed`)* | Playwright and feed end-to-end checks (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#end-to-end--screenshot-scripts)) |

---

## Deploying

Full step-by-step instructions live in **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. In short:

1. **Database**: Create a Supabase project, then run `npx supabase link` and `npx supabase db push`.
2. **Website & Worker**: Build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set (`npm run build`), then publish with `npx wrangler deploy` (or connect GitHub to Cloudflare Workers for automatic deploys on push to `main`).
3. **Keep-alive (optional)**: Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` GitHub Actions secrets to let `.github/workflows/keep-alive.yml` ping `keep_alive()` twice a week.

> [!IMPORTANT]
> When a release changes both database and app, **update the database first (`npx supabase db push`), then deploy the app**.

---

## Known Limits

- **No individual logins**: The group link is the only access control, and changes do not record who made them.
- **No currency conversion**: Currencies stay strictly separate; a gym or group currency locks once priced entries exist in it.
- **Online required for data**: Only the app shell opens offline; viewing or saving entries requires a connection.
- **No push notifications**: Expiry warnings appear inside the app; use your calendar app's own reminders for subscribed sessions.
- **One-way calendars & refresh delay**: Changes in Apple/Google/Outlook never sync back, single `.ics` downloads don't auto-update, and calendar apps poll subscribed feeds on their own schedule (Google Calendar can take several hours).
- **Session constraints**: Sessions cannot cross midnight, one-time places cannot have passes logged against them, and past logged uses are not included in the calendar feed.
- **Outside pass sales**: Money received from selling a pass to someone outside the group is not tracked—record it in the comment if needed.
