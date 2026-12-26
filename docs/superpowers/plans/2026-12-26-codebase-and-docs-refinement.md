# Codebase Refinement, Modular Docs & PWA Icon Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refine `pass-tracker` for stronger reliability, render/algorithm performance, Cloudflare Workers production practices, complete PWA icon assets (keeping the existing climbing-hold mark), and modular, easy-to-scan documentation.

**Architecture:** All changes stay within the existing React 19 + TypeScript + Vite + Cloudflare Worker static-assets stack with zero new runtime dependencies and zero database migrations. Shared browser/formatting helpers live in `src/lib/`, reliability and memoization upgrades land in `GroupContext`, `App`, `sw.js`, and form/history screens, Worker hardening lands in `worker/feed.ts` + `wrangler.jsonc` + `public/_headers`, and deep developer docs split cleanly from `README.md` into `docs/ARCHITECTURE.md`.

**Tech Stack:** TypeScript 6, React 19, Vite 8, Vitest 5, Testing Library, Cloudflare Workers (`wrangler`), ESLint 10.

**Spec:** `docs/superpowers/specs/2026-12-26-codebase-and-docs-refinement-design.md`

## Global Constraints

- Zero new entries in `package.json` `dependencies` (and no new database migrations under `supabase/migrations/`).
- All CI checks must pass: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npx wrangler deploy --dry-run`.
- `worker/index.ts` must continue exporting only `default` (asserted by `worker/feed.test.ts`).
- `src/styles.css` dark theme token parity must remain intact (asserted by `src/lib/theme.test.ts`).
- `worker/feed.ts` structured logs must never log `p_feed_key`, `request.url`, or `supabaseAnonKey`.
- Keep the existing orange climbing-hold artwork (`#F08A24` hold, `#14171A` bolt hole & background); do not alter app visual layout or invalidate `docs/images/*.png`.
- Preserve all technical and user-facing information when reorganizing docs; zero information loss.

## Review Focus

- **Service worker navigating to `/feed/<key>.ics` or receiving a 502/404 response:** must skip `/feed/*` completely and never overwrite the cached `'/'` shell with non-OK or non-HTML responses (pinned in Task 5, `tests/sw.test.ts`).
- **`GymForm` partial-save failure on both create and edit flows:** reloading context alone leaves form state broken on retry (re-deleting an already-deleted outlet or re-creating an already-created gym); form must resync committed progress and un-hide failed removals so retrying Save succeeds (pinned in Task 2, `src/screens/GymForm.test.tsx`).
- **`GroupContext` stale response on fast token switch:** an earlier `getGroupData(tokenA)` resolving after `tokenB` must not overwrite `data`, `error`, or `recentGroups` (pinned in Task 2, `src/state/GroupContext.test.tsx`).
- **Worker error logs leaking sensitive keys:** structured 502/503 JSON logs must never include the feed key, request URL, or Supabase anon key (pinned in Task 5, `worker/feed.test.ts`).
- **Broken relative links or image paths after doc restructuring:** every local markdown link and image path across `README.md`, `docs/ARCHITECTURE.md`, `docs/USER_GUIDE.md`, and `docs/DEPLOYMENT.md` must resolve to an existing file (verified in Task 7).

---

**Prerequisite (once per fresh container):** Run `npm ci` so `tsc`, `eslint`, `vitest`, and `vite` are installed before running Task 1 tests.

---

### Task 1: Shared Utilities (`storage`, `download`, `format`), `rpcAdapter` & ESLint Cleanup

**Files:**
- Create: `src/lib/storage.ts`
- Create: `src/lib/download.ts`
- Create: `src/lib/format.ts`
- Create: `src/lib/utils.test.ts`
- Modify: `src/lib/theme.ts:30-45`
- Modify: `src/lib/recentGroups.ts:21-35`
- Modify: `src/lib/calendar.ts:143-159`
- Modify: `src/screens/Home.tsx:10-14,120-131`
- Modify: `src/screens/Overview.tsx:5-9,48`
- Modify: `src/screens/Settings.tsx:118-135`
- Modify: `src/screens/Session.tsx:92-103`
- Modify: `src/data/rpcAdapter.ts:14-24,50-53,95-99`
- Modify: `eslint.config.js:19-24`

**Interfaces:**
- Consumes: none.
- Produces:
  - `src/lib/storage.ts`: `export function defaultStorage(): Storage | undefined`
  - `src/lib/download.ts`: `export function downloadFile(content: string, filename: string, mimeType: string): void`
  - `src/lib/format.ts`: `export function joinList(items: readonly string[], conjunction?: 'and' | 'or'): string`

- [ ] **Step 1: Write failing tests in `src/lib/utils.test.ts`**

Add `@vitest-environment jsdom` tests covering:
- `joinList([]) === ''`, `joinList(['Ana']) === 'Ana'`, `joinList(['Ana', 'Ben']) === 'Ana and Ben'`, `joinList(['Ana', 'Ben', 'Cho']) === 'Ana, Ben and Cho'`, `joinList(['BM', 'Climba'], 'or') === 'BM or Climba'`, `joinList(['A', 'B', 'C'], 'or') === 'A, B or C'`.
- `defaultStorage()` returns `window.localStorage` normally and returns `undefined` without throwing when accessing `window.localStorage` throws a `SecurityError`.
- `downloadFile('hello', 'test.txt', 'text/plain')` creates a `Blob`, sets `link.download = 'test.txt'`, clicks the anchor, removes it from `document.body`, and revokes the object URL via `URL.revokeObjectURL`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/utils.test.ts`
Expected: FAIL (modules `./format`, `./storage`, `./download` do not exist).

- [ ] **Step 3: Implement `src/lib/storage.ts`, `src/lib/download.ts`, `src/lib/format.ts`**

- `defaultStorage(): Storage | undefined` in `src/lib/storage.ts`: returns `typeof window === 'undefined' ? undefined : window.localStorage` inside `try/catch`, returning `undefined` on error.
- `downloadFile(content: string, filename: string, mimeType: string): void` in `src/lib/download.ts`: creates `new Blob([content], { type: mimeType })`, `URL.createObjectURL(blob)`, appends/clicks/removes `<a download={filename}>`, calls `URL.revokeObjectURL(url)`.
- `joinList(items: readonly string[], conjunction: 'and' | 'or' = 'and'): string` in `src/lib/format.ts`: returns `items[0] ?? ''` for length ≤ 1, else `${items.slice(0, -1).join(', ')} ${conjunction} ${items.at(-1)}`.

- [ ] **Step 4: Wire callers, deduplicate `rpcAdapter`, and fix `eslint.config.js`**

- Replace local `defaultStorage` in `src/lib/theme.ts` and `src/lib/recentGroups.ts` with import from `./storage`.
- Replace local `names` / `listNames` in `src/screens/Home.tsx`, `src/screens/Overview.tsx`, and `src/lib/calendar.ts` with `joinList` from `../lib/format` / `./format`.
- Replace Blob download logic in `src/screens/Settings.tsx` and `src/screens/Session.tsx` with `downloadFile`.
- In `src/data/rpcAdapter.ts`, remove duplicate `currencyArg` and use `keepOrSet` for `p_currency`, `p_time_zone`, and `p_session_id`.
- In `eslint.config.js`, add `{ files: ['worker/**/*.ts'], languageOptions: { globals: globals.serviceworker } }` and change the `e2e/**` block to `languageOptions: { globals: { ...globals.node, ...globals.browser } }`.

- [ ] **Step 5: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/lib/utils.test.ts src/lib/theme.test.ts src/lib/recentGroups.test.ts src/lib/calendar.test.ts src/screens/CalendarLinks.test.tsx`
Expected: All pass with 0 errors and 0 warnings.

- [ ] **Step 6: Commit**

```bash
git add src/lib/storage.ts src/lib/download.ts src/lib/format.ts src/lib/utils.test.ts src/lib/theme.ts src/lib/recentGroups.ts src/lib/calendar.ts src/screens/Home.tsx src/screens/Overview.tsx src/screens/Settings.tsx src/screens/Session.tsx src/data/rpcAdapter.ts eslint.config.js
git commit -m "refactor: extract shared storage, download and list helpers"
```

---

### Task 2: `GroupContext` Lifecycle, Midnight Refresh & `GymForm` Partial-Save Recovery

**Files:**
- Modify: `src/state/GroupContext.tsx:18-137`
- Modify: `src/screens/GymForm.tsx:18-107,210-235`
- Create: `src/state/GroupContext.test.tsx`
- Modify: `src/screens/GymForm.test.tsx`

**Interfaces:**
- Consumes: `defaultStorage()` from `src/lib/storage.ts`.
- Produces:
  - `GroupState.mutate: <T>(change: (api: DataApi, token: string) => Promise<T>, options?: { reloadOnError?: boolean }) => Promise<T>`

- [ ] **Step 1: Write failing tests in `src/state/GroupContext.test.tsx` and `src/screens/GymForm.test.tsx`**

In `src/state/GroupContext.test.tsx` (`@vitest-environment jsdom`):
- **Stale token cancellation:** Render `GroupProvider` with `token="tokA"` whose `getGroupData` resolves via a deferred promise, rerender with `token="tokB"` whose `getGroupData` resolves immediately to Group B, then resolve `tokA`'s promise to Group A. Assert Group B remains displayed and `readRecentGroups()` contains only `tokB` (not `tokA`).
- **Midnight `today` refresh:** Use `vi.useFakeTimers()` set to `2026-12-26T23:59:50`, render a child displaying `useGroup().today`, assert `'2026-12-26'`, advance system time to `2026-12-27T00:00:10`, dispatch `visibilitychange` (with `document.visibilityState` = `'visible'`), assert `today` updates to `'2026-12-27'`.
- **`mutate` with `reloadOnError: true`:** When `change` throws after modifying backend state, `getGroupData` is called again to resync context and the original error is still rejected; when `reloadOnError` is omitted/false, `getGroupData` is not called on error.

In `src/screens/GymForm.test.tsx`:
- **Partial failure on edit + clean retry:** Create a purchase at Boulder Hall's `West` outlet (so deleting `West` fails with foreign key / has entries), open `/settings/gym/${Boulder Hall}`, rename gym to `'Boulder Hall 2'`, remove both `East` (deletable) and `West` (fails), click **Save changes**. Assert:
  1. Error alert appears (`"This is still used by entries in History, so it can’t be removed."`).
  2. `West` is un-hidden and visible again in the outlet inputs, while `East` is gone from the form (already deleted).
  3. Clicking **Save changes** again immediately succeeds without `"Outlet not found"`, navigates to Settings, and shows `'Boulder Hall 2'` with only `West`.
- **Partial failure on create + clean retry:** Wrap `api.saveOutlet` so the second outlet call fails once with `new Error('Temporary error')`, open `/settings/gym/new`, enter `'Granite Co'`, add outlets `'North'` and `'South'`, click **Save gym**. Assert error appears, then click **Save changes** / **Save gym** again: succeeds without `"That name is already in use."`, navigates to Settings, and `'Granite Co'` exists once with both `'North'` and `'South'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/state/GroupContext.test.tsx src/screens/GymForm.test.tsx`
Expected: FAIL on the new cancellation, midnight refresh, `reloadOnError`, and partial-save retry tests.

- [ ] **Step 3: Implement `GroupContext.tsx` lifecycle fixes**

- Use `defaultStorage()` for `readViewer` and `setViewer`.
- Track `today` with `useState(() => todayISO())` and attach `visibilitychange` (when `document.visibilityState === 'visible'`) + `focus` listeners in `useEffect` that call `setToday((prev) => { const next = todayISO(); return next === prev ? prev : next; })`.
- Track active token via a ref (`activeTokenRef`) or pass an `isCurrent` check so `loadGroup` only calls `setData`, `setViewerId`, `rememberGroup`, and `setError` if the request matches the current mounted `token`.
- Update `mutate` to accept `options?: { reloadOnError?: boolean }`: in `catch (err)`, if `options?.reloadOnError`, `await reload().catch(() => {})` before rethrowing `err`.

- [ ] **Step 4: Implement `GymForm.tsx` partial-save state recovery**

- Add `const [savedGymId, setSavedGymId] = useState<string | undefined>(editing?.id);` and compute `const targetId = savedGymId ?? editing?.id;`.
- Inside `submit`, fold any non-empty `newOutlet.trim()` into a working `drafts` array and clear `newOutlet` before running `mutate(..., { reloadOnError: true })`.
- Track progress in local variables during the `mutate` callback:
  - After `saveGym` returns `gym`, immediately update `setSavedGymId(gym.id)`.
  - Maintain `nextOutlets`: when `deleteOutlet(t, o.id)` succeeds, remove that outlet from `nextOutlets`; when `saveOutlet` creates a new outlet, record its returned `id` in `nextOutlets`; when renaming succeeds, keep its updated name.
  - If any outlet step throws, un-mark `removed: false` on the failed outlet (and any remaining unsent removals) in `nextOutlets`, call `setOutlets(nextOutlets)` in `catch` before `setError(friendlyError(e))`, so both `GroupContext` (via `reloadOnError: true`) and `GymForm`'s local state exactly match the database for retry.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run typecheck && npx vitest run src/state/GroupContext.test.tsx src/screens/GymForm.test.tsx`
Expected: All pass.

- [ ] **Step 6: Commit**

```bash
git add src/state/GroupContext.tsx src/state/GroupContext.test.tsx src/screens/GymForm.tsx src/screens/GymForm.test.tsx
git commit -m "fix: harden GroupContext lifecycle and GymForm partial-save recovery"
```

---

### Task 3: App `ErrorBoundary` & `Landing` Clipboard Fallback

**Files:**
- Create: `src/components/ErrorBoundary.tsx`
- Create: `src/components/ErrorBoundary.test.tsx`
- Modify: `src/App.tsx:46-59`
- Modify: `src/screens/Landing.tsx:20-25,84-94`
- Modify: `src/screens/Landing.test.tsx`

**Interfaces:**
- Produces: `src/components/ErrorBoundary.tsx`: `export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }>`

- [ ] **Step 1: Write failing tests in `src/components/ErrorBoundary.test.tsx` and `src/screens/Landing.test.tsx`**

In `src/components/ErrorBoundary.test.tsx` (`@vitest-environment jsdom`):
- Renders children normally when no error is thrown.
- When a child throws during render (suppress `console.error` via `vi.spyOn`), displays heading `"Something went wrong"`, a `"Reload page"` button, and a link `"Go to the start page"` with `href="/?start"`.

In `src/screens/Landing.test.tsx`:
- Creating a group and clicking `"Copy link"` when `navigator.clipboard.writeText` rejects displays a warning alert (`role="alert"`) containing `"Couldn’t copy automatically"`.
- Clicking `"Copy link"` when `navigator.clipboard.writeText` resolves displays `"Link copied."`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/ErrorBoundary.test.tsx src/screens/Landing.test.tsx`
Expected: FAIL (`ErrorBoundary` missing; `Landing` shows no warning on clipboard rejection).

- [ ] **Step 3: Implement `ErrorBoundary`, wrap `App`, and update `Landing.tsx` clipboard feedback**

- Create `src/components/ErrorBoundary.tsx` using existing `.app`, `.page`, `.muted`, `.btn`, `.btn-primary`, `.btn-secondary` classes.
- Wrap the `<Routes>` inside `App` (`src/App.tsx`) with `<ErrorBoundary>`.
- In `src/screens/Landing.tsx`, change `copied` state to `'yes' | 'failed' | null`, wrap `navigator.clipboard.writeText(link)` in `async function copyLink()`, render `<Note>Link copied.</Note>` for `'yes'` and `<Note tone="warning">Couldn’t copy automatically. Select the link above and copy it.</Note>` for `'failed'`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run typecheck && npx vitest run src/components/ErrorBoundary.test.tsx src/screens/Landing.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/components/ErrorBoundary.tsx src/components/ErrorBoundary.test.tsx src/App.tsx src/screens/Landing.tsx src/screens/Landing.test.tsx
git commit -m "fix: add app ErrorBoundary and Landing clipboard failure feedback"
```

---

### Task 4: Performance & Algorithmic Tuning (`ledger`, `calendar`, `UseForm`, `RepaymentForm`, `History`, `Plan`)

**Files:**
- Modify: `src/core/ledger.ts:489-558,617-642,731-752`
- Modify: `src/lib/calendar.ts:326-343`
- Modify: `src/screens/UseForm.tsx:167-172`
- Modify: `src/screens/RepaymentForm.tsx:1,62-75`
- Modify: `src/screens/History.tsx:1,34-103`
- Modify: `src/screens/Plan.tsx:90-96`
- Modify: `src/core/ledger.test.ts`
- Modify: `src/lib/planSessions.test.ts`
- Modify: `src/screens/UseForm.test.tsx`

**Interfaces:**
- No exported signature changes; strictly internal algorithmic and memoization optimizations.

- [ ] **Step 1: Add regression tests in `src/core/ledger.test.ts`, `src/lib/planSessions.test.ts`, and `src/screens/UseForm.test.tsx`**

- In `src/core/ledger.test.ts`: add a test verifying `computeLedger` accurately isolates `lines` and `unpriced` across multiple member pairs and multiple currencies without cross-contamination, and `previewUse` handles new-use same-day ordering cleanly.
- In `src/lib/planSessions.test.ts`: add a test confirming `sessionOfUses` ignores one-time place sessions (`gym_id: null`) when matching unlinked gym uses on the same day, and matches unique gym/date sessions in $O(U+S)$.
- In `src/screens/UseForm.test.tsx`: spy on `ledgerModule.previewUse` (`vi.spyOn`), open `/use`, type `'Sold to friend'` into the Comment input, and assert `previewUse` is **not** called again while typing in the Comment field.

- [ ] **Step 2: Run the UseForm memoization test to verify it fails before optimization**

Run: `npx vitest run src/screens/UseForm.test.tsx`
Expected: FAIL (before memoizing, `previewUse` is called on every keystroke into Comment).

- [ ] **Step 3: Apply the optimizations**

- `src/core/ledger.ts`:
  - Index `DebtLine` and `UnpricedDebt` into `linesByPair = new Map<string, DebtLine[]>()` and `unpricedByPair = new Map<string, UnpricedDebt[]>()` keyed by canonical pair-currency key (`pairKey = key(a, b, currency)` where `a < b`) when inserting new entries into `lineMap` / `unpricedMap`, then read `linesByPair.get(canonicalKey) ?? []` and `unpricedByPair.get(canonicalKey) ?? []` in step 4.
  - Replace literal `` replacement characters in `previewUse` with `const PREVIEW_SENTINEL = '\uffff';` (`candidate.id ?? `${PREVIEW_SENTINEL}-preview`` and `existing?.created_at ?? PREVIEW_SENTINEL`).
- `src/lib/calendar.ts`:
  - In `sessionOfUses`, build `byGymDate = new Map<string, Pick<Session, 'id' | 'gym_id' | 'session_date'>[]>()` for sessions with `s.gym_id !== null`, keyed by `${s.gym_id}\u0000${s.session_date}`, and look up `byGymDate.get(`${use.gym_id}\u0000${use.used_on}`)` instead of `sessions.filter(...)`.
- `src/screens/UseForm.tsx`:
  - Wrap `previewUse(...)` in `useMemo` keyed on `[data, editing?.id, gymId, ownerId, usedById, date, count, today, ready, ownPass]`.
- `src/screens/RepaymentForm.tsx`:
  - Memoize `baseLedger = useMemo(() => computeLedger({ ...data, repayments: data.repayments.filter((r) => r.id !== editing?.id) }, today), [data, editing?.id, today])` and read `baseLedger.debts` in `owedIn`.
- `src/screens/History.tsx`:
  - Wrap `entries` and `months` computation in `useMemo` keyed on `[data, ledger, gym, person, kind, memberName, gymName, outletName, gymById]`.
- `src/screens/Plan.tsx`:
  - Add `[month, cursor]` dependency array to the `focusNext` `useEffect`.

- [ ] **Step 4: Run tests to verify all pass**

Run: `npm run typecheck && npm run lint && npx vitest run src/core/ledger.test.ts src/lib/planSessions.test.ts src/screens/UseForm.test.tsx src/screens/Plan.test.tsx src/screens/Currencies.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/core/ledger.ts src/core/ledger.test.ts src/lib/calendar.ts src/lib/planSessions.test.ts src/screens/UseForm.tsx src/screens/UseForm.test.tsx src/screens/RepaymentForm.tsx src/screens/History.tsx src/screens/Plan.tsx
git commit -m "perf: memoize form/history renders and index ledger/calendar lookups"
```

---

### Task 5: Service Worker Safety, Cloudflare Worker Hardening & Static Headers

**Files:**
- Modify: `public/sw.js`
- Modify: `public/_headers`
- Modify: `wrangler.jsonc`
- Modify: `worker/feed.ts`
- Modify: `worker/feed.test.ts`
- Create: `tests/sw.test.ts`

**Interfaces:**
- Produces:
  - `worker/feed.ts`: `export const UPSTREAM_TIMEOUT_MS = 10_000;`
  - `public/sw.js`: `CACHE = 'pass-tracker-shell-v3'`

- [ ] **Step 1: Write failing tests in `tests/sw.test.ts` and `worker/feed.test.ts`**

In `tests/sw.test.ts`:
- Load and evaluate `public/sw.js` in a sandboxed VM context (`node:vm`) with mock `self`, `caches`, and `fetch`, and assert:
  1. `install` opens cache `'pass-tracker-shell-v3'` and precaches `['/', '/manifest.webmanifest', '/icon.svg']`.
  2. A `navigate` request to `/feed/aaaa...ics` is ignored (does **not** call `event.respondWith` and never writes to cache `'/'`).
  3. A `navigate` request returning `502` or `200 text/plain` does **not** overwrite cached `'/'`.
  4. A `navigate` request returning `200 text/html; charset=utf-8` updates cached `'/'`.
  5. A `/assets/app-123.js` request returning `404` is **not** cached, whereas `200` is cached.

In `worker/feed.test.ts`:
- Assert `fetchImpl` receives an `AbortSignal` (`expect(init?.signal).toBeInstanceOf(AbortSignal)`).
- Assert an upstream `DOMException('timed out', 'TimeoutError')` returns `502`.
- Spy on `console.error` during 503 and 502 responses: assert structured JSON is logged (`JSON.parse` succeeds with `event` field) and the logged string contains **neither** `KEY`, `anon-key`, nor `/feed/`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/sw.test.ts worker/feed.test.ts`
Expected: FAIL on cache safety checks, `AbortSignal`, and structured logging assertions.

- [ ] **Step 3: Implement `public/sw.js`, `worker/feed.ts`, `wrangler.jsonc`, and `public/_headers`**

- `public/sw.js`:
  - Bump `CACHE` to `'pass-tracker-shell-v3'`.
  - Early-return on `url.pathname.startsWith('/feed/')`.
  - On `request.mode === 'navigate'`: only `cache.put('/', copy)` when `response.ok && (response.headers.get('content-type') ?? '').includes('text/html')`.
  - On `url.pathname.startsWith('/assets/')`: only `cache.put(request, copy)` when `response.ok`.
- `worker/feed.ts`:
  - Export `UPSTREAM_TIMEOUT_MS = 10_000`.
  - Pass `signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)` to `fetchImpl`.
  - Add helper `logError(event: string, detail?: Record<string, string | number>)` calling `console.error(JSON.stringify({ event, ...detail }))`; call it on 503 (`feed_config_missing`), upstream non-OK (`feed_upstream_http_error`, `{ status: response.status }`), and upstream throw (`feed_upstream_fetch_error`, `{ error: e instanceof Error ? e.name : 'UnknownError' }`). Never include `match[1]`, `request.url`, or `config.supabaseAnonKey`.
- `wrangler.jsonc`:
  - Add `"observability": { "enabled": true, "traces": { "enabled": true } }`.
- `public/_headers`:
  - Add `/assets/*` with `Cache-Control: public, max-age=31536000, immutable`.
  - Add `X-Frame-Options: DENY` and `Permissions-Policy: camera=(), microphone=(), geolocation=()` under `/*`.

- [ ] **Step 4: Run tests, lint, typecheck, build, and Worker dry run**

Run: `npm run typecheck && npm run lint && npx vitest run tests/sw.test.ts worker/feed.test.ts && npm run build && WRANGLER_SEND_METRICS=false npx --yes wrangler@4 deploy --dry-run`
Expected: All pass and dry run bundles cleanly.

- [ ] **Step 5: Commit**

```bash
git add public/sw.js public/_headers wrangler.jsonc worker/feed.ts worker/feed.test.ts tests/sw.test.ts
git commit -m "fix: harden service worker caching, Worker observability/timeout, and security headers"
```

---

### Task 6: PWA Icon Variants (Keeping Existing Mark) & Manifest / HTML Updates

**Files:**
- Create: `public/apple-touch-icon.png` (180×180)
- Create: `public/icon-maskable-512.png` (512×512)
- Modify: `index.html:10-14`
- Modify: `public/manifest.webmanifest:10-16`
- Create: `tests/pwaAssets.test.ts`

**Interfaces:**
- Consumes: existing climbing-hold SVG path and colors from `public/icon.svg` (`#14171A` background, `#F08A24` hold).

- [ ] **Step 1: Write failing test in `tests/pwaAssets.test.ts`**

Read PNG header bytes (signature + IHDR width/height at offsets 16..24), `public/manifest.webmanifest`, and `index.html`:
- Assert `public/apple-touch-icon.png` exists and is a valid `180×180` PNG.
- Assert `public/icon-maskable-512.png` exists and is a valid `512×512` PNG.
- Assert `public/manifest.webmanifest` parses as JSON and has a `purpose: "maskable"` icon entry pointing to `"/icon-maskable-512.png"` (`512x512`), plus `icon-192.png`, `icon-512.png`, and `icon.svg`.
- Assert `index.html` contains `href="/apple-touch-icon.png"` and `sizes="180x180"`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pwaAssets.test.ts`
Expected: FAIL (`public/apple-touch-icon.png` and `public/icon-maskable-512.png` do not exist yet).

- [ ] **Step 3: Generate `public/apple-touch-icon.png` and `public/icon-maskable-512.png` from the existing mark**

Render from the exact `public/icon.svg` vector mark using a full-bleed `#14171A` square (no rounded transparent corners, so iOS and Android adaptive masks clip cleanly):
- `public/apple-touch-icon.png`: `180×180`, `#14171A` full square, orange `#F08A24` climbing hold centered with clean padding.
- `public/icon-maskable-512.png`: `512×512`, `#14171A` full square, orange `#F08A24` climbing hold centered within the central 60% safe zone (matching the comment in `public/icon.svg`).
- Visually inspect both generated PNGs with `view_file` to confirm crisp anti-aliased rendering and proper centering.

- [ ] **Step 4: Update `index.html` and `public/manifest.webmanifest`**

- In `index.html`: change `<link rel="apple-touch-icon" href="/icon-192.png" />` to `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />`.
- In `public/manifest.webmanifest`: point the `"purpose": "maskable"` entry to `"/icon-maskable-512.png"` (and keep `icon-192.png`, `icon-512.png`, `icon.svg` intact).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/pwaAssets.test.ts src/lib/theme.test.ts`
Expected: All pass.

- [ ] **Step 6: Commit**

```bash
git add public/apple-touch-icon.png public/icon-maskable-512.png index.html public/manifest.webmanifest tests/pwaAssets.test.ts
git commit -m "chore: add dedicated apple-touch-icon and maskable PWA icon variants"
```

---

### Task 7: Modular Documentation & README Overhaul

**Files:**
- Create: `docs/ARCHITECTURE.md`
- Modify: `README.md`
- Modify: `docs/USER_GUIDE.md`
- Modify: `docs/DEPLOYMENT.md`

**Interfaces:**
- Consumes: `public/icon.svg`, existing `docs/images/*.png`, and current script/migration/test names in `package.json`, `supabase/migrations/`, and `src/`.

- [ ] **Step 1: Create `docs/ARCHITECTURE.md` with all deep developer reference from `README.md`**

Move and structure cleanly (with a clickable Table of Contents) with zero information loss:
- System architecture overview & Mermaid flowchart.
- "Nothing computed is stored" ledger Mermaid diagram, 6 ledger rules, and all three currency-lock guards.
- Full ER Mermaid diagram and column reference table.
- Sessions, uses, and time zones internals (`src/lib/calendar.ts`, `src/lib/timezones.ts`).
- Calendar links & personal calendar feed sequence diagram, feed key security properties, Worker behavior (`worker/feed.ts`, observability, timeout, headers), and the "Trying the calendar feed" local walkthrough.
- Repository directory layout (updated to include `docs/ARCHITECTURE.md`, `src/components/ErrorBoundary.tsx`, `src/lib/storage.ts`, `src/lib/download.ts`, `src/lib/format.ts`).
- Complete test suite breakdown (`npm test`, `npm run test:sql`, Playwright e2e scripts & screenshot provenance), CI jobs table, and SQL migration history table.

- [ ] **Step 2: Refine `README.md` into a crisp, scannable front door (~200–250 lines)**

- Hero header displaying `<img src="public/icon.svg" alt="Pass tracker icon" width="64" height="64">` with `# pass-tracker`, crisp tagline, curated badges, and direct links to **[User Guide](docs/USER_GUIDE.md)** · **[Deployment Guide](docs/DEPLOYMENT.md)** · **[Architecture & Data Model](docs/ARCHITECTURE.md)**.
- 4-up primary screenshot strip (`1-home.png`, `2-log-use.png`, `10-plan-sessions.png`, `home-dark.png`) + `<details><summary>More screenshots</summary>...</details>` for the other 6 screenshots.
- Grouped **Key Features** (Passes & Balances, Money & Currencies, Plan & Calendar, Sharing & Export).
- Concise **How It Works** (high-level Mermaid system diagram + 5-bullet stack summary linking to `docs/ARCHITECTURE.md`).
- **Local Setup** (Options A, B, C kept concise and copy-pasteable) + **Commands** table + brief **Deploying** summary (linking to `docs/DEPLOYMENT.md`) + concise **Known Limits**.

- [ ] **Step 3: Refine `docs/USER_GUIDE.md` for effortless mobile reading**

- Keep the warm, plain-English voice and all 14 screenshots and feature coverage.
- Add the app icon (`../public/icon.svg`, 48×48) to the title header, a 3-step **Quick Start** box, and a clickable **Table of Contents**.
- Convert key callouts into GitHub alerts (`> [!IMPORTANT]` for "the link is the key" and "Share to chat includes the group link", `> [!TIP]` for installing on Home Screen & buying while logging, `> [!NOTE]` for multi-currency no-conversion & one-way calendars).
- Use `<details>` blocks for platform-specific calendar subscription instructions (iPhone/Mac, Google Calendar/Android, Outlook) and currency-locking details so readers can jump straight to what applies to them.

- [ ] **Step 4: Refine `docs/DEPLOYMENT.md`**

- Add a brief **Prerequisites & Overview** block and clickable **Table of Contents** at the top.
- Use GitHub alerts (`> [!CAUTION]` never use `service_role`, `> [!IMPORTANT]` update database before app).
- Remove repetitive inline "What the calendar feed changes here: nothing" paragraphs from Options A & B while keeping the dedicated upgrade section at the bottom cleanly intact.

- [ ] **Step 5: Verify markdown links, image paths, README length, and full test/build suite**

Run:
1. A one-line Node script checking that every local markdown link/image path (`docs/...`, `public/...`, `images/...`, `../public/...`) across `README.md` and `docs/*.md` exists on disk, and checking `wc -l README.md` (~200–250 lines).
2. Full verification suite: `npm run typecheck && npm run lint && npm test && npm run build && WRANGLER_SEND_METRICS=false npx --yes wrangler@4 deploy --dry-run`.

Expected: Zero broken links/images, `README.md` ~200–250 lines, and every check green.

- [ ] **Step 6: Commit**

```bash
git add README.md docs/ARCHITECTURE.md docs/USER_GUIDE.md docs/DEPLOYMENT.md
git commit -m "docs: refine README, user guide and deployment docs with app icon and architecture split"
```
