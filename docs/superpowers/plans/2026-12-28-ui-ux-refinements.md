# UI/UX Refinements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver all 15 UI/UX audit improvements across layout framing, sticky chrome, navigation consistency, dialogs/toasts, form ergonomics, onboarding hierarchy, row affordances, Settings IA, and tactile polish while keeping Pass Tracker's existing punch-card aesthetic, zero new runtime dependencies, and zero database migrations.

**Architecture:** Foundational CSS shell framing, sticky dividers, `:active` tactile states, route scroll reset, and shared `<ConfirmDialog>` + transient toast infrastructure land first in Tasks 1–2. Screen-specific UX refinements then build cleanly on those primitives across `Landing`, `Home`, `UseForm`, `Plan`, `History`, and `Settings` in Tasks 3–8.

**Tech Stack:** React 19, React Router 7, TypeScript 6, Vite 8, Vitest 5, Testing Library, CSS custom properties (light + dark dual-block parity).

**Spec:** User-approved 15-item UI/UX audit list in this conversation (High-Impact #1–8, Medium-Impact #9–12, Nice-to-Have Polish #13–15).

## Global Constraints

- Zero new entries in `package.json` `dependencies` and zero database migrations under `supabase/migrations/`.
- `src/styles.css` dark theme token parity must stay intact (every `--token` defined in `@media (prefers-color-scheme: dark)` must match `:root[data-theme='dark']`, asserted by `src/lib/theme.test.ts`).
- `worker/index.ts` continues exporting only `default` (asserted by `worker/feed.test.ts`).
- Preserve the existing climbing-hold artwork (`HoldMark`, `public/icon.svg`), Space Grotesk + Inter typography, and punch-card visual language.
- All CI checks must pass: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `WRANGLER_SEND_METRICS=false npx --yes wrangler@4 deploy --dry-run`.

## Review Focus

- **`ScrollToTop` vs `#calendar-feed` hash navigation:** Navigating from `Plan` (`See your sessions in your own calendar app`) to `/settings#calendar-feed` must NOT scroll back to `(0, 0)` and override `CalendarFeed`'s `scrollIntoView`; ordinary route transitions without a hash must reset scroll to `(0, 0)` (pinned in Task 1).
- **`ConfirmDialog` keyboard, cancel & re-entry safety:** Pressing Escape or clicking Cancel/backdrop must dismiss the dialog without calling `onConfirm`; clicking the destructive confirm button must invoke `onConfirm` once and close cleanly; no `window.confirm()` calls remain in `src/` (pinned in Task 2).
- **`UseForm` sole-holder auto-select vs multi-holder safety:** When only 1 member holds passes at the chosen gym, auto-select them so switching gyms doesn't silently disable `Save use`; when 2+ other members hold passes and the viewer holds none, keep `ownerId` empty and prompt `"Choose whose pass was used."` (pinned in Task 5).
- **`Plan` `Next up` deduplication without hiding other upcoming days:** Selecting a day with a planned session hides only that day's session(s) from `"Next up"`, while keeping other upcoming days intact and hiding `"Next up"` entirely if no other upcoming sessions remain (pinned in Task 6).
- **Empty-state Home CTA & interactive punch cards:** A group with 0 gyms promotes `"Add your first gym"`, a group with gyms but 0 passes promotes `"Add purchase"` as primary while keeping `"Log a use"` accessible, and tapping any gym `Ticket` on `Home` opens `/use?gym=<id>` (pinned in Task 4).

---

### Task 1: App Shell Framing, Sticky Chrome, Tactile States, Scroll Reset & Tab Eyebrows

**Files:**
- Modify: `src/styles.css`
- Modify: `src/App.tsx`
- Modify: `src/screens/History.tsx:108-112`
- Modify: `src/screens/Settle.tsx:45-48`
- Modify: `src/screens/Settings.tsx:129-132`
- Create: `src/App.test.tsx`

**Interfaces:**
- Consumes: none.
- Produces:
  - CSS classes & rules in `src/styles.css`: sticky `.bottom` hairline/shadow separation, desktop shell framing (`@media (min-width: 560px)`), `:active` tactile press states on buttons/chips/rows, `.chevron` utility for navigable rows, `.dialog-*` and `.toast-*` styles (or Task 2 adds dialog/toast styles).
  - `ScrollToTop` behavior inside `App` (`src/App.tsx`).

- [ ] **Step 1: Write failing tests in `src/App.test.tsx`**

Add `@vitest-environment jsdom` tests covering:
- Navigating from `/g/<token>/settings` to `/g/<token>/history` (no hash) calls `window.scrollTo(0, 0)`.
- Navigating to `/g/<token>/settings#calendar-feed` (with hash) does NOT call `window.scrollTo(0, 0)`.
- All 5 primary tabs (`Home`, `Plan`, `History`, `Settle`, `Settings`) render the group name in `.eyebrow`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/App.test.tsx`
Expected: FAIL (`window.scrollTo` not called on route change; `History`, `Settle`, and `Settings` missing group name eyebrow).

- [ ] **Step 3: Implement shell polish, `ScrollToTop`, and consistent tab eyebrows**

- In `src/App.tsx`, add a small `ScrollToTop` component using `useLocation()` that calls `window.scrollTo(0, 0)` in `useEffect` whenever `pathname` changes and `!hash` (skipping initial mount if desired, or calling on pathname change). Render `<ScrollToTop />` inside `<ErrorBoundary>`.
- In `src/screens/History.tsx`, `src/screens/Settle.tsx`, and `src/screens/Settings.tsx`, pass `eyebrow={data.group.name}` to `<Screen>`.
- In `src/styles.css` (preserving light/dark token parity in both dark blocks):
  - Add `--gutter` token (light: `#e3e6e5`, dark: `#0e1012`) and `--shadow` token (light: `0 -4px 14px rgba(20, 23, 26, 0.06)`, dark: `0 -4px 16px rgba(0, 0, 0, 0.35)`).
  - On `.bottom`, add `border-top: 1px solid var(--line); box-shadow: var(--shadow);`.
  - On `.tabs`, add `border-top: 1px solid var(--line);` when `.footer` is present (`footer + .tabs`) and clear edge contrast in dark mode.
  - Add `@media (min-width: 560px)` framing: `body { background: var(--gutter); }`, `.app { border-left: 1px solid var(--line); border-right: 1px solid var(--line); box-shadow: 0 0 28px rgba(0, 0, 0, 0.08); }`.
  - Add tactile `:active` rules (`transform: scale(0.985)` / subtle opacity or background shift with fast `transition: transform 0.08s ease, background-color 0.12s ease`) for `.btn:not(:disabled):not([aria-disabled='true']):active`, `.chip:active`, `.pill-button:active`, `.header-action:active`, `.member-chip:active`, and `a.row:active, button.row:active`.

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/App.test.tsx src/lib/theme.test.ts`
Expected: All pass with 0 errors and 0 warnings.

- [ ] **Step 5: Commit**

```bash
git add src/styles.css src/App.tsx src/App.test.tsx src/screens/History.tsx src/screens/Settle.tsx src/screens/Settings.tsx
git commit -m "feat(ui): frame desktop shell, separate sticky chrome, add scroll reset and tab eyebrows"
```

---

### Task 2: Shared `ConfirmDialog` & Transient `Toast` Feedback

**Files:**
- Create: `src/components/ConfirmDialog.tsx`
- Create: `src/components/ConfirmDialog.test.tsx`
- Create: `src/state/ToastContext.tsx`
- Create: `src/state/ToastContext.test.tsx`
- Modify: `src/styles.css`
- Modify: `src/App.tsx`
- Modify: `src/screens/UseForm.tsx`
- Modify: `src/screens/PurchaseForm.tsx`
- Modify: `src/screens/RepaymentForm.tsx`
- Modify: `src/screens/GymForm.tsx`
- Modify: `src/screens/Session.tsx`
- Modify: `src/screens/SessionForm.tsx`
- Modify: `src/components/CalendarFeed.tsx`
- Modify: `src/screens/UseForm.test.tsx`
- Modify: `src/screens/Sessions.test.tsx`
- Modify: `src/screens/CalendarLinks.test.tsx`

**Interfaces:**
- Consumes: CSS tokens from `src/styles.css`.
- Produces:
  - `src/components/ConfirmDialog.tsx`:
    `export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, tone, busy, onConfirm, onCancel }: ConfirmDialogProps)`
  - `src/state/ToastContext.tsx`:
    `export function ToastProvider({ children }: { children: ReactNode })`
    `export function useToast(): { showToast: (message: string) => void }` (safe no-op fallback if called outside provider in isolated unit tests).

- [ ] **Step 1: Write failing tests in `src/components/ConfirmDialog.test.tsx` and `src/state/ToastContext.test.tsx`**

In `src/components/ConfirmDialog.test.tsx` (`@vitest-environment jsdom`):
- Renders nothing when `open={false}`.
- When `open={true}`, renders `role="alertdialog"` with `aria-modal="true"`, title, message, custom `confirmLabel` and `cancelLabel`.
- Pressing `Escape` or clicking `cancelLabel` or clicking backdrop invokes `onCancel` and does NOT invoke `onConfirm`.
- Clicking `confirmLabel` invokes `onConfirm`.

In `src/state/ToastContext.test.tsx` (`@vitest-environment jsdom`):
- Calling `showToast('Saved: 1 pass logged')` renders a `role="status"` toast with that message.
- Clicking the dismiss button hides it immediately.
- Auto-dismisses after 3500ms (`vi.useFakeTimers()`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/ConfirmDialog.test.tsx src/state/ToastContext.test.tsx`
Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement `ConfirmDialog`, `ToastProvider`, and styles**

- Create `src/components/ConfirmDialog.tsx`: accessible overlay (`role="alertdialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-describedby`), focuses the Cancel button on open, closes on `Escape` or backdrop click, uses `btn-danger` when `tone === 'danger'` else `btn-primary`.
- Create `src/state/ToastContext.tsx`: manages current toast `{ id, message } | null`, auto-clears after `3500ms`, renders a sleek non-blocking pill (`className="toast"`, `role="status"`, `aria-live="polite"`) positioned above `.bottom` with a compact dismiss button. Export safe default `useToast()` returning `{ showToast: () => {} }` when no provider wraps isolated component tests.
- Wrap `<App>` routes in `<ToastProvider>` inside `src/App.tsx`.
- Add `.dialog-backdrop`, `.dialog-panel`, `.dialog-actions`, and `.toast` styles in `src/styles.css`.

- [ ] **Step 4: Replace all 6 `window.confirm()` calls and wire save/delete toasts**

- Replace `window.confirm(...)` with `<ConfirmDialog>` in:
  - `src/screens/UseForm.tsx` (`title="Delete this use?"`, `confirmLabel="Delete use"`, `cancelLabel="Keep"`)
  - `src/screens/PurchaseForm.tsx` (`title="Delete this purchase?"`, `confirmLabel="Delete purchase"`, `cancelLabel="Keep"`)
  - `src/screens/RepaymentForm.tsx` (`title="Delete this repayment?"`, `confirmLabel="Delete repayment"`, `cancelLabel="Keep"`)
  - `src/screens/GymForm.tsx` (`title="Delete gym?"`, `confirmLabel="Delete gym"`, `cancelLabel="Keep"`)
  - `src/screens/Session.tsx` (`title="Cancel this session?"`, `confirmLabel="Cancel session"`, `cancelLabel="Keep"`)
  - `src/components/CalendarFeed.tsx` (`title="Reset calendar link?"`, `confirmLabel="Reset link"`, `cancelLabel="Keep"`)
- Trigger `showToast(...)` on successful saves/deletes in `UseForm`, `PurchaseForm`, `RepaymentForm`, `GymForm`, `SessionForm`, and `Session` (e.g., `'Use saved'`, `'Use updated'`, `'Use deleted'`, `'Purchase saved'`, `'Repayment recorded'`, `'Gym saved'`, `'Session saved'`, `'Session cancelled'`).
- Update the 3 existing tests that spied on `window.confirm` (`src/screens/UseForm.test.tsx`, `src/screens/Sessions.test.tsx`, `src/screens/CalendarLinks.test.tsx`) to interact with the real `alertdialog` buttons instead!

- [ ] **Step 5: Run verification**

Run: `npm run typecheck && npm run lint && npm test`
Expected: All tests pass, and `rg "window\.confirm" src/` returns zero matches.

- [ ] **Step 6: Commit**

```bash
git add src/components/ConfirmDialog.tsx src/components/ConfirmDialog.test.tsx src/state/ToastContext.tsx src/state/ToastContext.test.tsx src/styles.css src/App.tsx src/screens/UseForm.tsx src/screens/PurchaseForm.tsx src/screens/RepaymentForm.tsx src/screens/GymForm.tsx src/screens/Session.tsx src/screens/SessionForm.tsx src/components/CalendarFeed.tsx src/screens/UseForm.test.tsx src/screens/Sessions.test.tsx src/screens/CalendarLinks.test.tsx
git commit -m "feat(ui): replace native confirm dialogs with ConfirmDialog and add save toasts"
```

---

### Task 3: Landing Page Hierarchy & First-Time Flow

**Files:**
- Modify: `src/screens/Landing.tsx`
- Modify: `src/styles.css`
- Modify: `src/screens/Landing.test.tsx`

**Interfaces:**
- Consumes: none.
- Produces: refined `Landing` structure (still honors `/?start`, `Your groups on this device` heading when `recent.length > 0`, `Open a group link`, and `Create group`).

- [ ] **Step 1: Write failing tests in `src/screens/Landing.test.tsx`**

Add tests verifying:
- When no recent groups exist, `<h1>` reads `"Start a group"` (not `"Your groups"`), and `Group name` input has placeholder `"e.g. Weekend Climbers"`.
- When recent groups exist (`/?start`), `<h1>` reads `"Your groups"`.
- When `localOnly={true}`, `Landing` does NOT render a duplicate `"Development mode: no server is configured..."` warning note (since `App` already renders the top dev banner).
- When no recent groups exist, the `"Start a new group"` heading appears before `"Have a group link?"` / `"Open a group link"` in document order.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/screens/Landing.test.tsx`
Expected: FAIL on heading text, placeholder, duplicate dev warning, and section ordering.

- [ ] **Step 3: Refine `src/screens/Landing.tsx` and section heading styles**

- Set `<h1>{recent.length > 0 ? 'Your groups' : 'Start a group'}</h1>`.
- Remove the duplicate `{localOnly && <Note tone="warning">...}` block from `Landing.tsx` (`App.tsx` already displays the top `.banner`).
- Add `placeholder="e.g. Weekend Climbers"` to `Group name` `TextField`.
- Give Landing's flow sections clearer visual distinction (wrap `"Open a group link"` in a clean `.card.card-pad` and use a crisp `.landing-heading` style so section titles stand out above 13px field labels).
- When `recent.length === 0`, place `"Start a new group"` first and `"Open a group link"` cleanly below it (so new visitors land straight on creating a group, while returning users on `/?start` see their saved groups + open link first).

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/screens/Landing.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/screens/Landing.tsx src/screens/Landing.test.tsx src/styles.css
git commit -m "feat(ui): clarify Landing page hierarchy, placeholder and remove duplicate dev alert"
```

---

### Task 4: Home Screen Empty-State CTA Priority, Interactive Punch Cards & Copy Polish

**Files:**
- Modify: `src/components/PunchCard.tsx`
- Modify: `src/screens/Home.tsx`
- Modify: `src/styles.css`
- Create: `src/screens/Home.test.tsx`

**Interfaces:**
- Consumes: `Ticket` in `src/components/PunchCard.tsx`.
- Produces:
  - Optional `to?: string` prop on `Ticket` (`src/components/PunchCard.tsx`) that renders the card as a clickable `<Link>` with subtle hover/chevron affordance.

- [ ] **Step 1: Write failing tests in `src/screens/Home.test.tsx`**

Add `@vitest-environment jsdom` tests covering:
- `ViewerPicker` copy reads `"This device will remember it"` (not `"This phone"`).
- Home renders heading `"Pass balances"` (not ambiguous `"Balances"`).
- When `data.gyms.length === 0`, the footer's primary CTA (`btn-primary`) is `"Add your first gym"` linking to `${base}/settings/gym/new`.
- When `data.gyms.length > 0` and the viewer has 0 passes across all gyms, the footer's primary CTA (`btn-primary`) is `"Add purchase"` and `"Log a use"` is `btn-secondary`.
- When the viewer has passes at a gym, `"Log a use"` is `btn-primary` and `"Add purchase"` is `btn-secondary`, and the gym's punch card is a link to `${base}/use?gym=<gym.id>`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/screens/Home.test.tsx`
Expected: FAIL (old copy, non-interactive `Ticket`, static CTA order).

- [ ] **Step 3: Implement interactive `Ticket` and `Home` updates**

- In `src/components/PunchCard.tsx`, add optional `to?: string` to `TicketProps`. When `to` is provided, render `<Link className="card ticket ticket-link gymc" to={to} style={gymStyle(color)}>` with a subtle trailing chevron (`<span className="chevron" aria-hidden="true">›</span>`) in `.ticket-head`; otherwise keep `<div>`.
- In `src/screens/Home.tsx`:
  - Update `ViewerPicker` copy to `"Pick your name. This device will remember it; you can switch any time from Home."`
  - Rename `<h2>Balances</h2>` to `<h2>Pass balances</h2>`.
  - Pass `to={`${base}/use?gym=${gym.id}`}` to each `<Ticket>` on `Home`.
  - Adapt footer CTA hierarchy:
    - `data.gyms.length === 0`: primary `"Add your first gym"` (`${base}/settings/gym/new`) + secondary `"Add purchase"` (`${base}/purchase`).
    - `withPasses.length === 0`: primary `"Add purchase"` (`${base}/purchase`) + secondary `"Log a use"` (`${base}/use`).
    - Otherwise: primary `"Log a use"` (`${base}/use`) + secondary `"Add purchase"` (`${base}/purchase`).
- Add `.ticket-link` hover/focus styles in `src/styles.css`.

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/screens/Home.test.tsx src/components/PunchCard.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/components/PunchCard.tsx src/screens/Home.tsx src/screens/Home.test.tsx src/styles.css
git commit -m "feat(ui): make Home punch cards interactive and prioritize empty-state onboarding CTAs"
```

---

### Task 5: `UseForm` Ergonomics (Sole Holder Auto-Select, Outside Row Layout & Natural List Grammar)

**Files:**
- Modify: `src/screens/UseForm.tsx`
- Modify: `src/components/ui.tsx`
- Modify: `src/styles.css`
- Modify: `src/screens/UseForm.test.tsx`

**Interfaces:**
- Consumes: `joinList` from `src/lib/format.ts`.
- Produces: optional `fullWidth?: boolean` on `Option` in `src/components/ui.tsx` (adds `chip-full` class with `grid-column: 1 / -1`).

- [ ] **Step 1: Write / update failing tests in `src/screens/UseForm.test.tsx`**

- Update `'asks for an owner when the viewer holds no passes at the gym'` so 2 other members (`Ana` and `Cho`) hold passes and Ben must pick one (`"Choose whose pass was used."`).
- Add a new test: `'auto-selects the sole pass holder when switching to a gym where only one person has passes'` — viewer `Ben` holds 0 passes at `Boulder Hall` where only `Ana` holds passes; opening `/use` (or switching gym) auto-selects `Ana`, enables `Save use`, and displays `'Ben will owe Ana S$17.45 for this pass.'`.
- Add a test verifying `"Outside the group"` under `"Who climbed"` carries `chip-full` so it spans a full row even in a 3-member group, and that the missing-pass hint uses `joinList` (`"Ben and Cho have no Boulder Hall passes."`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/screens/UseForm.test.tsx`
Expected: FAIL on sole-holder auto-select, `chip-full`, and `joinList` grammar.

- [ ] **Step 3: Implement `UseForm`, `Choice`, and CSS changes**

- In `src/components/ui.tsx`, add `fullWidth?: boolean` to `Option` and append `o.fullWidth ? ' chip-full' : ''` to the chip class list.
- In `src/styles.css`, add `.chip-full { grid-column: 1 / -1; }`.
- In `src/screens/UseForm.tsx`:
  - Update `ownerFor`:
    `if (wanted && ids.includes(wanted)) return wanted;`
    `if (viewer && ids.includes(viewer.id)) return viewer.id;`
    `return ids.length === 1 ? ids[0] : '';`
  - Mark the `"Outside the group"` option in `"Who climbed"` with `fullWidth: true`.
  - Use `joinList(withoutPasses.map((m) => m.name))` on line 346.

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/screens/UseForm.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/screens/UseForm.tsx src/screens/UseForm.test.tsx src/components/ui.tsx src/styles.css
git commit -m "feat(ui): auto-select sole pass holder, full-width outside climber option and natural list grammar"
```

---

### Task 6: `Plan` Duplicate Session Deduplication & Navigable Row Chevrons

**Files:**
- Modify: `src/screens/Plan.tsx`
- Modify: `src/screens/History.tsx`
- Modify: `src/screens/Settle.tsx`
- Modify: `src/screens/Settings.tsx`
- Modify: `src/styles.css`
- Modify: `src/screens/Sessions.test.tsx`
- Modify: `e2e/sessions.mjs` (keep aligned if `Next up` counts exclude today's already-displayed sessions)

**Interfaces:**
- Consumes: `.chevron` CSS utility in `src/styles.css`.
- Produces: deduplicated `Next up` region on `Plan` and consistent trailing `›` affordance on navigable rows across `History`, `Settle`, `Plan`, and `Settings`.

- [ ] **Step 1: Write failing tests in `src/screens/Sessions.test.tsx`**

Add tests covering:
- Selecting a day that has an upcoming planned session (e.g., clicking `Saturday 5 December`) shows that session under `"Saturday 5 December"` and excludes it from `"Next up"` (while keeping `8 Dec` and `19 Dec` in `"Next up"`).
- When the selected day's session is the ONLY upcoming session, `"Next up"` is not rendered at all.
- Navigable session/day rows on `Plan` include a decorative `aria-hidden="true"` `.chevron` indicator.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/screens/Sessions.test.tsx`
Expected: FAIL (selected day's session still duplicated in `"Next up"`, no `.chevron`).

- [ ] **Step 3: Implement `Plan` deduplication and row chevrons**

- In `src/screens/Plan.tsx`:
  - Compute `selectedSessionIds = new Set(selectedSessions.map((s) => s.session.id))`.
  - Compute `nextUp = upcoming.filter((s) => !selectedSessionIds.has(s.session.id))` and render the `"Next up"` section from `nextUp`.
  - Add `<span className="chevron" aria-hidden="true">›</span>` to session cards, climb cards, and `Next up` rows.
- Add `<span className="chevron" aria-hidden="true">›</span>` to navigable rows in:
  - `src/screens/History.tsx` (entry `<Link className="row ...">`)
  - `src/screens/Settle.tsx` (`Recent repayments` `<Link className="row">`)
  - `src/screens/Settings.tsx` (`Gyms` `<Link className="row">`)
- Style `.chevron` in `src/styles.css` (`flex: none; color: var(--faint); font-size: 20px; line-height: 1; font-weight: 500; margin-left: 2px;`) and keep `.row-text` / `.row-amount` spacing clean.
- Check `e2e/sessions.mjs` lines 315–317 and 458 and update expected `Next up` counts if `today`'s sessions are excluded while `today` is selected.

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/screens/Sessions.test.tsx src/screens/Plan.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/screens/Plan.tsx src/screens/History.tsx src/screens/Settle.tsx src/screens/Settings.tsx src/styles.css src/screens/Sessions.test.tsx e2e/sessions.mjs
git commit -m "feat(ui): deduplicate Plan Next up cards and add row tap chevrons"
```

---

### Task 7: `History` Compact Filter Bar & Quick Clear

**Files:**
- Modify: `src/screens/History.tsx`
- Modify: `src/styles.css`
- Create: `src/screens/History.test.tsx`

**Interfaces:**
- Consumes: none.
- Produces: compact `History` filter labels (`All types`, `Uses`, `Purchases`, `With comment`) and conditional `Clear` filter button.

- [ ] **Step 1: Write failing tests in `src/screens/History.test.tsx`**

Add `@vitest-environment jsdom` tests covering:
- Type filter defaults to `"All types"` (with options `"Uses"`, `"Purchases"`, `"With comment"`).
- `"Clear"` button is hidden when no filters are active.
- Selecting a person, gym, or type shows `"Clear"`, filters the list, and clicking `"Clear"` resets all 3 filters back to defaults.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/screens/History.test.tsx`
Expected: FAIL (`"All types"` and `"Clear"` not present).

- [ ] **Step 3: Implement compact `History` filters and `"Clear"` control**

- In `src/screens/History.tsx`:
  - Update `<select id="filter-kind">` options to `All types`, `Uses`, `Purchases`, `With comment`.
  - Compute `const filtered = Boolean(person || gym || kind !== 'all');`
  - When `filtered`, render a compact `<button type="button" className="people-all" onClick={() => { setPerson(''); setGym(''); setKind('all'); }}>Clear</button>` in `.filters`.
- Tune `.filter` horizontal padding slightly if helpful so 3 compact filters sit cleanly together without overflowing narrow viewports.

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npx vitest run src/screens/History.test.tsx`
Expected: All pass.

- [ ] **Step 5: Commit**

```bash
git add src/screens/History.tsx src/screens/History.test.tsx src/styles.css
git commit -m "feat(ui): compact History filter labels and add Clear filters action"
```

---

### Task 8: `Settings` Information Architecture, Scannability & Copy Polish

**Files:**
- Modify: `src/screens/Settings.tsx`
- Modify: `src/components/CalendarFeed.tsx`
- Modify: `src/styles.css`
- Create: `src/screens/Settings.test.tsx`

**Interfaces:**
- Consumes: `CALENDAR_FEED_ID` (`'calendar-feed'`) in `src/components/CalendarFeed.tsx`.
- Produces: cleaner `Settings` section grouping (`Members`, `Gyms`, `Group`, `Your calendar`, `This device`), concise primary descriptions with collapsible `<details className="disclosure">` for secondary notes, visually distinct `.member-chip-you`, and updated dev-mode reference (`docs/ARCHITECTURE.md`).

- [ ] **Step 1: Write failing tests in `src/screens/Settings.test.tsx`**

Add `@vitest-environment jsdom` tests covering:
- `Settings` renders a dedicated `"Your calendar"` heading containing the `#calendar-feed` section (separate from `"This device"` which holds `Appearance` and `"Switch group or start a new one"`).
- `Settings` renders concise primary help lines with `<details>` disclosure(s) for secondary currency/time-zone/calendar-sync explanation.
- Active viewer chip renders with a distinct `"you"` badge/class without colliding visually with `"Add member"`.
- In dev mode, `CalendarFeed` does not reference `"in the README"` (references `docs/ARCHITECTURE.md` instead).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/screens/Settings.test.tsx`
Expected: FAIL (no `"Your calendar"` section, no `<details>` disclosures, old README string).

- [ ] **Step 3: Implement `Settings`, `CalendarFeed`, and CSS polish**

- In `src/screens/Settings.tsx`:
  - Move `<CalendarFeed />` into its own `<h2 className="section-title">Your calendar</h2>` `<div className="card card-list"><CalendarFeed /></div>` section above `"This device"`.
  - Keep `"This device"` focused on `Appearance` and `"Switch group or start a new one"`.
  - Tighten verbose prose under `Currency` and `Time zone` into concise 1-sentence summaries, placing extended notes inside `<details className="disclosure"><summary>How this works</summary><p className="sub">...</p></details>`.
  - Update `.member-chip-you` styling in `src/styles.css` to a subtle soft tinted pill / small `YOU` tag instead of a heavy dark button outline, so it clearly differs from `"Add member"`.
- In `src/components/CalendarFeed.tsx`:
  - Tighten the lead copy to a crisp 1-sentence summary and tuck sync-delay / privacy details into `<details className="disclosure"><summary>Sync timing &amp; privacy</summary>...</details>` while keeping the existing buttons, copy/reset controls, and `#calendar-feed` anchor intact.
  - Update dev-mode hint on line 126 to reference `docs/ARCHITECTURE.md` (`“Trying the calendar feed locally”`).
- Add clean `.disclosure` styling in `src/styles.css` (using existing `--muted`, `--link`, `--line` tokens).

- [ ] **Step 4: Run verification**

Run: `npm run typecheck && npm run lint && npm test`
Expected: All unit & component tests pass (including `CalendarLinks.test.tsx`, `Currencies.test.tsx`, `Settings.test.tsx`, `theme.test.ts`).

- [ ] **Step 5: Commit**

```bash
git add src/screens/Settings.tsx src/components/CalendarFeed.tsx src/screens/Settings.test.tsx src/styles.css
git commit -m "feat(ui): reorganize Settings sections, tighten prose with disclosures and style viewer chip"
```
