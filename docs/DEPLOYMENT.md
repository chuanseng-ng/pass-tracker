# Deploying pass-tracker

Pass tracker has two parts to put online—both fit comfortably on free plans:

- **Database**: a [Supabase](https://supabase.com) Postgres project.
- **Website & Calendar Feed Worker**: static files plus one small Cloudflare Worker serving `/feed/<key>.ics`, deployed together by a single command.
- **Optional keep-alive**: a twice-weekly GitHub Actions ping to stop free-plan Supabase projects from pausing during quiet weeks.

## Prerequisites

- **Node 22+**, this repository cloned, and `npm install` completed.
- Free accounts on [Supabase](https://supabase.com) and [Cloudflare](https://dash.cloudflare.com).

*Dashboard labels below reflect late 2026 UI and may vary slightly.*

## Contents

1. [Create the Supabase Project](#1-create-the-supabase-project)
2. [Apply Database Migrations](#2-apply-database-migrations)
3. [Copy Your Supabase URL & Anon Key](#3-copy-your-supabase-url--anon-key)
4. [Deploy to Cloudflare Workers](#4-deploy-to-cloudflare-workers)
5. [Verify the Live Site & Calendar Feed](#5-verify-the-live-site--calendar-feed)
6. [Keep Free-Plan Supabase Awake (Optional)](#6-keep-free-plan-supabase-awake-optional)
7. [CI & Updating Later](#7-ci--updating-later)

---

## 1. Create the Supabase Project

1. Sign in at <https://supabase.com> and create a **new project**. Pick the region nearest your group (e.g. Singapore: `ap-southeast-1`) and save the database password for step 2.
2. Note the **project ref**: the 20-character ID in the dashboard URL (`https://supabase.com/dashboard/project/<project-ref>`).

---

## 2. Apply Database Migrations

From the repository root:

```sh
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

`db push` lists every migration in `supabase/migrations/` and applies them after confirmation. Re-run `npx supabase db push` whenever future updates add migrations.

---

## 3. Copy Your Supabase URL & Anon Key

In the Supabase dashboard, open **Project Settings → API** (or click **Connect**) and copy:

- **Project URL**: `https://<project-ref>.supabase.co`
- **anon / publishable key**

> [!CAUTION]
> The `anon` / publishable key is designed to be public (it is bundled into the browser app). **Never use the `service_role` / secret key anywhere in this project.**

Verify the database responds before deploying the site:

```sh
curl -X POST "https://<project-ref>.supabase.co/rest/v1/rpc/keep_alive" \
  -H "apikey: <anon key>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

You should get a quoted ISO timestamp. If it reports function not found, step 2 did not run against this project; if it says the schema is not exposed, enable the Data API for `public` under **Project Settings → API**.

---

## 4. Deploy to Cloudflare Workers

Host configuration is already committed:
- `wrangler.jsonc` publishes `dist/` with SPA fallback (`index.html` for `/g/<token>`), enables Workers observability (logs & traces), and runs `worker/index.ts` only for `/feed/*`.
- `public/_headers` sets caching (`/sw.js` `no-cache`, `/assets/*` immutable) and security headers.
- `.nvmrc` pins Node 22 for hosted builds.

> [!TIP]
> **No extra Worker secrets or variables needed.** `npm run build` embeds `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` into the app and also writes `dist/feed-config.json`, which the calendar feed Worker reads via its `ASSETS` binding.

<details>
<summary>Optional: overriding Supabase settings on the Worker</summary>

If both Worker variables `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set (Cloudflare dashboard → Worker → **Settings → Variables and Secrets**, or a `vars` block in `wrangler.jsonc`), the Worker uses them instead of `dist/feed-config.json`. Only needed if the feed should target a different Supabase project than the built app. Never store `service_role` there.

</details>

Choose **Option A** (manual CLI) or **Option B** (auto-deploy on push to `main`).

### Option A: Deploy from Your Machine (Simplest)

1. Create `.env.production.local` in the repository root (git-ignored):

   ```env
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```

2. Build and deploy:

   ```sh
   npm run build
   npx wrangler deploy
   ```

   The first run opens a browser to log in to Cloudflare and prints your live URL (e.g. `https://pass-tracker.<subdomain>.workers.dev`) along with the expected `ASSETS` binding. To ship updates later, pull `main` and re-run both commands (always run `npm run build` before `npx wrangler deploy`).

### Option B: Auto-Deploy on Every Push to `main`

1. In Cloudflare dashboard: **Workers & Pages → Create → Import a repository** and select `pass-tracker`.
2. Set **Build command** to `npm run build` and **Deploy command** to `npx wrangler deploy`.
3. Add two **build variables**: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (from step 3).
4. Save and deploy. Every push to `main` now rebuilds and publishes both the app and the feed Worker.

If either build variable is missing, the site reports *"no backend is configured"* and `/feed/*` answers `503`.

### Deploying on Another Host

Any static host works for the app itself (build `npm run build`, publish `dist`, set the two `VITE_` build variables, serve over HTTPS with SPA fallback to `index.html`). Only the **personal calendar feed** requires the Worker (`worker/feed.ts`, a standard `Request → Response` handler); on a static-only host, single-event `.ics` downloads, Google Calendar links, and **Share to chat** still work normally.

---

## 5. Verify the Live Site & Calendar Feed

1. Open your live URL and create a test group.
2. **Reload the page** inside the group—it should reload the same group (a 404 means SPA fallback is misconfigured).
3. Open the group link on a phone and add it to the Home Screen.
4. Test the calendar feed:
   1. Pick your name, open **Plan**, and create a session (you are marked Going).
   2. Open **Settings → Calendar feed** and tap **Copy link**.
   3. Fetch it:
      ```sh
      curl -i "https://<your site>/feed/<feed key>.ics"
      ```
      Expect `200`, `content-type: text/calendar; charset=utf-8`, `BEGIN:VCALENDAR`, and a `SUMMARY:` line with your session's place.
   4. Alter one character of the key and fetch again: expect `404`.

| Feed response | Likely cause & fix |
| --- | --- |
| App HTML instead of calendar text | Worker is not deployed (`wrangler.jsonc` changed or hosted on a static-only host). |
| `503` *"not set up on this site"* | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` were missing during `npm run build`. |
| `502` *"could not be read just now"* | Worker couldn't reach Supabase, project is paused (step 6), or calendar migration is missing (`npx supabase db push`). |
| `404` for a freshly copied link | Link was reset or the member was deactivated—copy again from Settings. |

*(A warning in **Settings → Calendar feed** also indicates pending database migrations.)*

---

## 6. Keep Free-Plan Supabase Awake (Optional)

Supabase pauses free-plan projects after about a week of low activity (data is preserved until restored from the dashboard). See [Supabase free-project pausing docs](https://supabase.com/docs/guides/platform/free-project-pausing) for current rules.

For quiet weeks, `.github/workflows/keep-alive.yml` calls `keep_alive()` twice a week (Mondays & Thursdays at 03:17 UTC). To enable it:

1. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, and add:

   | Secret name | Value |
   | --- | --- |
   | `SUPABASE_URL` | Project URL from step 3 |
   | `SUPABASE_ANON_KEY` | Anon / publishable key from step 3 |

2. Open **Actions → Keep Supabase awake → Run workflow** and confirm the log prints a timestamp. (Without secrets, the workflow succeeds and logs that nothing was pinged.)

> [!NOTE]
> - This is a best-effort workaround; Supabase's only guaranteed option is a paid plan.
> - The workflow must live on the default branch (`main`).
> - GitHub disables scheduled workflows in **public** repos after 60 days without commits (GitHub emails you first; re-enable in the Actions tab). Private repos are unaffected.

---

## 7. CI & Updating Later

Every push to `main` and pull request runs `.github/workflows/ci.yml` (`typecheck`, `lint`, `npm test`, `npm run build`, `wrangler deploy --dry-run`, and Postgres 16 migration + SQL checks). CI only verifies—it does not block Cloudflare Option B from deploying a push to `main`, so check for a green tick before merging.

| What changed | Command / action |
| --- | --- |
| Anything in `supabase/migrations/` | `npx supabase db push` |
| App or Worker (`src/`, `worker/`, `public/`, `wrangler.jsonc`) | Option A: `npm run build && npx wrangler deploy` · Option B: push to `main` |

> [!IMPORTANT]
> **Always update the database first, then deploy the app.** Migrations preserve compatibility with older deployed clients; newer clients may rely on newer database functions. With Option B, run `npx supabase db push` before merging to `main` (or immediately after).

<details>
<summary>Upgrading a deployment created before the calendar feed existed</summary>

1. Run `npx supabase db push` (applies `20261205000000_calendar_feed.sql` and any newer migrations).
2. Deploy the app normally—no new dashboard variables or commands are needed (`wrangler.jsonc` automatically attaches the feed Worker).
3. Verify the feed using step 5.

</details>
