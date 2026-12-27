# Design: Codebase Refinement, Modular Docs & PWA Icon Polish

**Date:** 2026-12-26  
**Status:** Approved  
**Selected Approach:** Approach 1 — Focused Polish & Modular Docs

## Intent & Why

`pass-tracker` already has a clean architecture: pure domain logic with exact `BigInt` rational arithmetic (`src/core/ledger.ts`), strong Postgres `SECURITY DEFINER` + RLS isolation, good accessibility, and thorough automated tests. However, a full codebase and documentation audit surfaced three areas where targeted refinement will meaningfully improve production reliability, runtime performance, maintainability, and user onboarding:

1. **Reliability & best-practice tuning**: A few subtle bugs (service worker shell cache poisoning on `/feed/*` or non-OK responses, stale async state on group switch, midnight `today` staleness, partial-save UI desync on gym+outlet edits, missing render error boundary), unmemoized render-time ledger computations, missing Cloudflare Worker observability/timeout/logging, and minor helper duplication.
2. **Documentation readability**: `README.md` (703 lines) and `docs/USER_GUIDE.md` (769 lines) have grown into dense walls of text with no table of contents, mixing quick-start onboarding with deep schema/test/migration references.
3. **App icon visibility & PWA completeness**: The existing orange climbing-hold mark (`public/icon.svg`) is not showcased in `README.md` or `docs/USER_GUIDE.md`, and the PWA manifest/HTML reuse non-ideal icon variants for iOS (`192×192` instead of `180×180`) and Android maskable icons.

## Goals

- Fix all identified reliability bugs in the service worker, React context, gym save recovery, and error handling.
- Eliminate unnecessary render-time ledger recomputations and quadratic lookups in pure domain helpers.
- Align `wrangler.jsonc`, `worker/feed.ts`, and `public/_headers` with Cloudflare Workers production best practices.
- Consolidate duplicated small utilities and tighten `eslint.config.js` globals.
- Restructure `README.md` into a crisp front door (~200–250 lines), move deep technical reference into `docs/ARCHITECTURE.md`, and make `docs/USER_GUIDE.md` and `docs/DEPLOYMENT.md` easy to scan with TOCs, callouts, and collapsible platform sections.
- Keep the existing orange climbing-hold icon artwork, feature it in `README.md` and `docs/USER_GUIDE.md`, and generate proper `180×180` Apple touch and `512×512` maskable PNG variants from `public/icon.svg`.
- Add unit/component tests covering every new reliability fix and Worker behavior.

## Non-Goals

- No database schema changes or new Supabase migrations (changes must deploy without requiring `npx supabase db push`).
- No new runtime dependencies in `package.json`.
- No visual redesign of app screens or replacement of the existing climbing-hold icon artwork.
- No changes to user-facing business rules (ledger math, currency locking, session rules, CSV columns, or iCalendar output).

## Anti-Goals

- Losing any technical reference details or helpful user guidance while reorganizing docs.
- Logging sensitive values (`p_feed_key`, `share_token`, `supabaseAnonKey`, or full `/feed/<key>.ics` URLs) in Worker logs.
- Breaking existing tests, Playwright e2e scripts, dark-theme token parity (`src/lib/theme.test.ts`), or the Worker single-export contract (`worker/feed.test.ts`).
- Changing app layout in ways that invalidate existing `docs/images/*.png` screenshots.

## Constraints

- All CI checks must pass: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npx wrangler deploy --dry-run`.
- Zero new entries in `package.json` `dependencies`.
- `worker/index.ts` must continue exporting only `default`.
- `public/sw.js` cache version must be bumped whenever shell/icon assets change.

## Approaches Considered

| Approach | Summary | Trade-offs |
| --- | --- | --- |
| **1. Focused Polish & Modular Docs** *(Selected)* | Fix all real reliability/perf/Worker issues, consolidate tiny duplicated helpers, split deep developer reference into `docs/ARCHITECTURE.md`, refine `README.md` / `USER_GUIDE.md` / `DEPLOYMENT.md`, showcase existing icon and complete PWA PNG variants. | Best balance of reliability, readability, and clean reviewable diffs; adds one doc file (`docs/ARCHITECTURE.md`) and zero DB migrations. |
| **2. Minimal-Diff Hardening** | Same bug/perf/Worker fixes without extracting shared helper utilities; keep all docs in the existing 3 files using `<details>` blocks in `README.md`. | Zero new files and smallest diff, but `README.md` remains long (~450+ lines) and minor helper duplication stays. |
| **3. Deeper Structural Refactor** | Everything in Approach 1 plus a new Postgres migration for atomic gym+outlet saves and splitting larger screen components (`UseForm`, `Plan`, `Session`). | Highest DB atomicity and smallest component files, but requires pushing a DB migration before deploy and creates high diff churn on already readable screens. |

**Why Approach 1:** It addresses every real reliability, performance, and Workers production gap with zero deployment friction (no DB migration), keeps code diffs surgical, and dramatically improves doc scannability for both end users and developers.

---

## Detailed Design

### 1. Reliability & Bug Fixes

#### 1.1 Service Worker Cache Safety (`public/sw.js`)
- Bump `CACHE` from `'pass-tracker-shell-v2'` to `'pass-tracker-shell-v3'`.
- In the `fetch` listener, ignore `/feed/` requests (`if (url.pathname.startsWith('/feed/')) return;`) so navigating to a calendar feed URL in a browser never overwrites the cached `'/'` HTML shell with `.ics` text.
- For `request.mode === 'navigate'`: only write `response.clone()` to `'/'` when `response.ok` and `(response.headers.get('content-type') ?? '').includes('text/html')`.
- For `/assets/*`: only cache `response.clone()` when `response.ok`.

#### 1.2 Group Context Lifecycle & Midnight Refresh (`src/state/GroupContext.tsx`)
- Fix cancellation race in `GroupProvider`: the initial load effect calls `api.getGroupData(token)` (or passes a cancellation check into `reload`) so if the `token` changes or component unmounts before the promise resolves, `setData`, `setViewerId`, `setError`, and `rememberGroup` are skipped.
- Store `today` in React state (`useState(() => todayISO())`) and refresh it whenever the tab becomes visible (`visibilitychange` with `document.visibilityState === 'visible'`) or regains focus (`focus`), updating state only if `todayISO()` changed. This ensures an installed PWA kept open overnight updates expiry/Plan dates automatically without recomputing `todayISO()` on every render.
- Extend `mutate` signature to `mutate<T>(change: (api: DataApi, token: string) => Promise<T>, options?: { reloadOnError?: boolean }): Promise<T>`. When `options?.reloadOnError` is true and `change` throws, call `reload().catch(() => {})` before rethrowing so partially committed multi-step operations resync `GroupContext`.
- Update `GymForm.tsx` to call `mutate(..., { reloadOnError: true })` **and** resync its local form state when a multi-step save partially fails, so the user can inspect and retry Save cleanly without getting stuck:
  - Track the committed gym ID (`savedGymId` state, initialized from `editing?.id`), updating it as soon as `saveGym` succeeds so retrying on `/settings/gym/new` updates the created gym instead of failing with a duplicate-name error.
  - Drop outlets whose `deleteOutlet` succeeded, attach returned `id`s to newly created outlets whose `saveOutlet` succeeded, clear `newOutlet` once it has been folded into the outlet list, and un-hide (`removed: false`) any outlet whose deletion failed so the user can see it and retry Save cleanly.

#### 1.3 App-Level Error Boundary (`src/components/ErrorBoundary.tsx`, `src/App.tsx`)
- Add a lightweight class component `ErrorBoundary` wrapping `<Routes>` inside `App`.
- On an uncaught render error, display a recovery screen using existing app classes (`.app`, `.page`, `.btn`, `.btn-primary`, `.btn-secondary`, `.muted`) with a plain-English message, a "Reload page" button (`window.location.reload()`), and a link to `/?start` ("Go to the start page").

#### 1.4 Clipboard Feedback Consistency (`src/screens/Landing.tsx`)
- Change `copied` state on the newly-created group screen from `boolean` to `'yes' | 'failed' | null` (matching `Settings.tsx`), showing a warning `<Note>` if `navigator.clipboard.writeText` fails.

---

### 2. Performance & Algorithmic Tuning

- **`src/screens/UseForm.tsx`**: Memoize `previewUse(...)` with `useMemo` keyed on `[data, editing?.id, gymId, ownerId, usedById, date, count, today, ready, ownPass]` so typing in the Comment input or toggling unrelated state does not run `computeLedger` twice per keystroke.
- **`src/screens/RepaymentForm.tsx`**: Memoize the base ledger without the edited repayment (`useMemo(() => computeLedger({ ...data, repayments: data.repayments.filter((r) => r.id !== editing?.id) }, today), [data, editing?.id, today])`) and compute `owedIn(code)` by querying that memoized ledger.
- **`src/screens/History.tsx`**: Memoize the filtered/sorted `entries` and grouped `months` with `useMemo`.
- **`src/screens/Plan.tsx`**: Add a proper dependency array (`[month, cursor]`) to the focus-restoration `useEffect` so it does not run a DOM query on every unrelated render.
- **`src/core/ledger.ts`**:
  - In `computeLedger`, group `DebtLine` and `UnpricedDebt` entries by canonical pair-currency key (`key(a, b, currency)`) in `Map<string, DebtLine[]>` and `Map<string, UnpricedDebt[]>` during step 2 so step 4 reads each pair's lines and unpriced entries in $O(1)$ rather than filtering all map values per pair.
  - Replace literal `` replacement-character sentinels in `previewUse` with explicit ASCII-escaped constants (`'\uffff-preview'` and `'\uffff'`).
- **`src/lib/calendar.ts`**:
  - In `sessionOfUses`, pre-index `sessions` by `${s.gym_id}\u0000${s.session_date}` into a `Map` so matching unlinked uses is $O(U + S)$ instead of $O(U \times S)$.

---

### 3. Cloudflare Worker & Static Headers Hardening

- **`wrangler.jsonc`**:
  - Add production observability:
    ```jsonc
    "observability": {
      "enabled": true,
      "traces": {
        "enabled": true
      }
    }
    ```
  - Keep existing `assets`, `main`, and `run_worker_first` configuration untouched.
- **`worker/feed.ts`**:
  - Export `UPSTREAM_TIMEOUT_MS = 10_000` and pass `signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)` to the Supabase `fetchImpl` call.
  - Log structured JSON diagnostics via `console.error(JSON.stringify(...))` on 503 (`feed_config_missing`) and 502 (`feed_upstream_http_error` with HTTP status, or `feed_upstream_fetch_error` with error name). Never log `p_feed_key`, `request.url`, or `supabaseAnonKey`.
- **`public/_headers`**:
  - Keep `/sw.js` with `Cache-Control: no-cache`.
  - Add `/assets/*` with `Cache-Control: public, max-age=31536000, immutable`.
  - Under `/*`, keep `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, and add `X-Frame-Options: DENY` and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.

---

### 4. Code Hygiene & Tooling

- **`src/lib/storage.ts`**: Export `defaultStorage(): Storage | undefined` (safely returning `window.localStorage` or `undefined` when unavailable/blocked) and reuse it in `src/lib/theme.ts`, `src/lib/recentGroups.ts`, and `src/state/GroupContext.tsx`.
- **`src/lib/download.ts`**: Export `downloadFile(content: string, filename: string, mimeType: string): void` and reuse it in `src/screens/Settings.tsx` and `src/screens/Session.tsx`.
- **`src/lib/format.ts`**: Export `joinList(items: readonly string[], conjunction?: 'and' | 'or'): string` (`"Ana"`, `"Ana and Ben"`, `"Ana, Ben and Cho"` / `"BM or Climba"`) and reuse it in `src/screens/Home.tsx`, `src/screens/Overview.tsx`, and `src/lib/calendar.ts`.
- **`src/data/rpcAdapter.ts`**: Remove duplicate `currencyArg` helper and use `keepOrSet` consistently.
- **`eslint.config.js`**:
  - Add a config entry for `worker/**/*.ts` with `globals.serviceworker` (or standard Worker globals).
  - Fix the `e2e/**` entry so it merges `{ ...globals.node, ...globals.browser }` instead of overwriting Node globals.

---

### 5. App Icon & PWA Assets (Keeping Existing Mark)

- Keep the existing orange climbing-hold design (`#F08A24` hold with `#14171A` bolt hole on `#14171A` background) in `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`, and `HoldMark` in `src/components/ui.tsx`.
- Generate two new PNG assets derived directly from the same vector path and colors:
  - `public/apple-touch-icon.png`: `180×180`, full-bleed `#14171A` background (no transparent corners; iOS masks it), hold centered with balanced padding.
  - `public/icon-maskable-512.png`: `512×512`, full-bleed `#14171A` background (no rounded transparent corners), hold kept within the central 60% safe zone.
- Update `index.html`: `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />`.
- Update `public/manifest.webmanifest`: keep `icon-192.png`, `icon-512.png`, and `icon.svg` with default/any purpose, and point the `"purpose": "maskable"` icon entry to `"/icon-maskable-512.png"`.
- Display `public/icon.svg` in the `README.md` hero header and `docs/USER_GUIDE.md` header.

---

### 6. README & Documentation Overhaul

- **`README.md` (~200–250 lines)**:
  - **Hero**: App icon (`public/icon.svg`, 64×64) alongside `# pass-tracker`, crisp 2-line description, badges, and prominent navigation links: **[User Guide](docs/USER_GUIDE.md)** · **[Deployment Guide](docs/DEPLOYMENT.md)** · **[Architecture & Data Model](docs/ARCHITECTURE.md)**.
  - **Screenshots**: Compact 4-up hero row (`Home`, `Log a use`, `Plan`, `Dark mode`) plus a collapsible `<details>` block ("More screenshots") for the remaining 6 screenshots so the main page stays uncluttered.
  - **Key Features**: Concise, grouped bullet points (Passes & Balances, Money & Currencies, Plan & Calendar, Privacy & Sharing) replacing the 60-line prose wall.
  - **How It Works**: High-level system Mermaid diagram + brief 5-bullet stack summary pointing to `docs/ARCHITECTURE.md`.
  - **Local Setup**: Concise Options A (no DB), B (local Supabase), and C (plain Postgres).
  - **Checks & Deploying**: Compact commands table and 3-bullet deploy summary linking to `docs/DEPLOYMENT.md`.
  - **Known Limits**: Tightened bullet list (concise, scannable).
- **`docs/ARCHITECTURE.md` (new)**:
  - Houses all deep developer documentation moved out of `README.md` without dropping any detail:
    - "Nothing computed is stored" ledger diagram, 6 ledger rules, and currency-lock invariants.
    - Full ER Mermaid diagram and column-by-column reference table.
    - Sessions, uses, and time zone resolution internals.
    - Calendar links & feed sequence diagram, feed key security model, Worker behavior, and "Trying the calendar feed" walkthrough.
    - Repository directory map.
    - Full test suite breakdown, SQL checks explanation, Playwright screenshot regeneration notes, CI jobs table, and SQL migration history table.
- **`docs/USER_GUIDE.md`**:
  - Preserve the friendly, plain-English tone and every screenshot/topic.
  - Add app icon + title header, a short **Quick Start** box (3 steps to get going), and a clickable **Table of Contents**.
  - Use GitHub callout alerts (`> [!IMPORTANT]`, `> [!TIP]`, `> [!NOTE]`, `> [!WARNING]`) for high-value callouts (e.g., "the link is the key", "nothing is converted", "one-way calendar", "Share to chat includes the group link").
  - Wrap platform-specific calendar subscription instructions (iPhone/Mac, Google Calendar/Android, Outlook) and currency-locking rationale in clean `<details>` blocks or crisp sub-lists so readers can scan quickly on mobile.
- **`docs/DEPLOYMENT.md`**:
  - Add a **Prerequisites & Overview** block and clickable **Table of Contents** at the top.
  - Use GitHub alerts for critical operational rules (`> [!CAUTION]` never use `service_role`, `> [!IMPORTANT]` update database before app).
  - Remove repetitive inline "What the calendar feed changes here: nothing" notes from Options A & B (keeping the dedicated upgrade section at the bottom).

---

## Testing & Verification Plan

- Add unit tests for:
  - `src/lib/format.ts` (`joinList`), `src/lib/download.ts` (`downloadFile`), `src/lib/storage.ts` (`defaultStorage`).
  - `src/components/ErrorBoundary.tsx` (renders fallback on child throw).
  - `src/state/GroupContext.tsx` (stale request cancellation on token switch, `reloadOnError` behavior, visibilitychange midnight refresh).
  - `worker/feed.ts` (passes `AbortSignal` timeout, returns 502 on abort/timeout, logs structured error JSON without leaking the feed key).
  - `public/sw.js` static/unit check (or verify via node/vitest that `/feed/` is skipped and `response.ok` is checked).
- Update `src/screens/Landing.test.tsx` (clipboard failure warning) and `src/screens/GymForm.test.tsx` (partial-save failure reloads context, resyncs form state, and allows retrying Save cleanly for both create and edit flows).
- Run full verification suite: `npm ci` (or `npm install`), `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npx wrangler deploy --dry-run`.

## What's Left to the Builder

- Exact tool/script used to rasterize `public/apple-touch-icon.png` and `public/icon-maskable-512.png` from `public/icon.svg` (e.g., Python/Pillow, `rsvg-convert`, or Node canvas/SVG renderer — verify visually by viewing the generated PNGs).
- Exact copy/wording tweaks in `README.md`, `docs/USER_GUIDE.md`, `docs/DEPLOYMENT.md`, and `docs/ARCHITECTURE.md` while honoring the structure, tone, and zero-information-loss constraints above.
- Whether to keep `compatibility_date: "2026-11-01"` or bump it to `"2026-12-26"` in `wrangler.jsonc` (verify with `npx wrangler deploy --dry-run`).
