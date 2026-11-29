# Deploying pass-tracker

The app has two parts to put online:

- **The database**: a Supabase project (free plan is enough).
- **The website**: static files on Cloudflare (free plan is enough).

Plus one optional extra: a scheduled job on GitHub that stops Supabase pausing
the project when nobody uses it for a while.

You need Node 22+, this repository cloned, and `npm install` done. Dashboard
labels below are as of late 2026 and may be worded slightly differently.

## 1. Create the Supabase project

1. Sign in at <https://supabase.com> and create a **new project**. Pick the
   region nearest the group (Singapore: `ap-southeast-1`). Set a database
   password and keep it; step 2 asks for it.
2. Note the **project ref**: the 20-character id in the dashboard URL
   (`https://supabase.com/dashboard/project/<project-ref>`).

## 2. Create the tables and functions

From the repository folder:

```sh
npx supabase login
```

```sh
npx supabase link --project-ref <project-ref>
```

```sh
npx supabase db push
```

`db push` lists the migrations in `supabase/migrations/` and applies them
after you confirm. Run the same command again after any future change to that
folder.

## 3. Get the two values the app needs

In the Supabase dashboard open **Project Settings → API** (also under the
**Connect** button) and copy:

- **Project URL**, like `https://<project-ref>.supabase.co`
- the **anon** key (shown as the **publishable** key on newer projects)

The anon/publishable key is meant to be public: it ends up in the website's
JavaScript. Never use the `service_role` / secret key anywhere in this project.

Check the database answers before going further:

```sh
curl -X POST "https://<project-ref>.supabase.co/rest/v1/rpc/keep_alive" -H "apikey: <anon key>" -H "Content-Type: application/json" -d '{}'
```

It should print a timestamp in quotes. If it says the function was not found,
step 2 did not run against this project. If it says the schema is not exposed,
enable the Data API for the `public` schema under **Project Settings → API**.

## 4. Put the website on Cloudflare

The repository already has the host configuration:

- `wrangler.jsonc` publishes `dist/` and serves `index.html` for unknown
  paths, which group links (`/g/<token>`) need.
- `public/_headers` sets caching and basic security headers.
- `.nvmrc` pins Node 22 for hosted builds.

Create a free account at <https://dash.cloudflare.com>, then use **one** of
the two ways below. The Supabase values are baked in **at build time**, so
they must be set wherever `npm run build` runs.

### Option A: deploy from your own machine (simplest)

1. Create a file named `.env.production.local` in the repository folder (it is
   git-ignored):

   ```
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon key>
   ```

2. Build and publish:

   ```sh
   npm run build
   ```

   ```sh
   npx wrangler deploy
   ```

   The first run opens a browser to sign in to Cloudflare. When it finishes it
   prints the site address, like `https://pass-tracker.<your-subdomain>.workers.dev`.

To release a new version later, pull the latest code and run the same two
commands.

### Option B: deploy automatically on every push to `main`

1. In the Cloudflare dashboard: **Workers & Pages → Create → Import a
   repository**, and choose `pass-tracker`.
2. Set **Build command** to `npm run build` and **Deploy command** to
   `npx wrangler deploy`.
3. Under the build settings add two **build variables**:
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, with the values from
   step 3.
4. Save and deploy. Every push to `main` now rebuilds and publishes.

If a build variable is missing, the build still succeeds but the site shows
"no backend is configured".

### Another host

Any static host works. It needs: build command `npm run build`, publish folder
`dist`, the two `VITE_` variables at build time, HTTPS, and a single-page-app
fallback so every unknown path serves `index.html`.

## 5. Check the live site

1. Open the site address and create a group.
2. With the group open, **reload the page**. It should come back to the same
   group. A "not found" page here means the single-page-app fallback is not
   working.
3. Open the group link on a phone and add it to the home screen.

The group link is the only protection until logins are added: anyone who has
it can read and change that group's data. Share it privately.

## 6. Bring in the old spreadsheet (optional, once)

Create your group in the live app first (step 5), then from the repository
folder:

```sh
SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_ANON_KEY=<anon key> npm run import:xlsx -- /path/to/workbook.xlsx <group link>
```

Add `--dry-run` first to see what would be imported without writing anything.
The script only imports into an empty group, and afterwards compares the
remaining passes with the workbook's own totals. Keep the workbook outside the
repository.

Imported purchases have no price and no expiry (the spreadsheet did not record
them). Set them in the app under **History**; amounts owed for those passes
stay "not priced" until you do.

## 7. Stop Supabase pausing the project

Supabase pauses free-plan projects after about a week with too little database
activity. A paused project keeps its data but the app stops working until
someone presses **Restore** in the dashboard. Supabase emails a warning first.
See <https://supabase.com/docs/guides/platform/free-project-pausing> for the
current rules and how long a paused project can still be restored.

If the group uses the app most weeks, normal use is probably enough. For the
quiet weeks, `.github/workflows/keep-alive.yml` calls the database twice a
week (Mondays and Thursdays, 03:17 UTC). The call runs `keep_alive()`, which
reads one row, returns the time, and changes nothing.

To turn it on, in the GitHub repository open **Settings → Secrets and
variables → Actions → New repository secret** and add:

| Secret name | Value |
| --- | --- |
| `SUPABASE_URL` | the Project URL from step 3 |
| `SUPABASE_ANON_KEY` | the anon / publishable key from step 3 |

Then open the **Actions** tab, choose **Keep Supabase awake**, and press
**Run workflow** to test it. A green run whose log shows a timestamp means it
worked. Without the secrets the job succeeds but only logs that nothing was
pinged.

Things to know:

- **This is a workaround, not a guarantee.** Supabase does not document
  exactly what counts as activity, and its only supported way to prevent
  pausing is a paid plan. If the warning email still arrives, the ping is not
  being counted: open the app, or upgrade.
- **The workflow must be on the default branch** (`main`) for the schedule to
  run.
- **GitHub switches off scheduled workflows in a public repository after 60
  days with no commits.** GitHub emails you first; re-enable it from the
  Actions tab. A private repository is not affected.
- **GitHub schedules can run late** by several minutes or occasionally skip a
  run, which is why this pings twice a week rather than once.

## Automatic checks before a release

Every push to `main` and every pull request runs the **CI** workflow on
GitHub (`.github/workflows/ci.yml`): typecheck, lint, the unit tests, a
production build, and the database checks against a throwaway PostgreSQL with
every migration applied. It needs no secrets and never touches your Supabase
project. The result shows as the CI badge at the top of the README and under
the repository's **Actions** tab.

CI only checks; it does not deploy. A red CI run does not stop Cloudflare's
Option B from publishing a push to `main`, so look at the result before
merging, or merge through a pull request and wait for the green tick.

## Updating later

| What changed | What to run |
| --- | --- |
| Anything under `supabase/migrations/` | `npx supabase db push` |
| The app | Option A: `npm run build` then `npx wrangler deploy`. Option B: push to `main`. |

When a release changes both, **update the database first**, then the app. New
versions of the app may send things an older database does not accept, while
database changes are written so that the previous version of the app keeps
working. With Option B the app is published as soon as the change reaches
`main`, so run `npx supabase db push` from the branch before merging it, or
straight after.
