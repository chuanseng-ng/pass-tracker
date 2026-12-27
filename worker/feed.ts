/**
 * What the site's Cloudflare Worker (worker/index.ts) does. One thing:
 *
 *   GET /feed/<feed key>.ics   a member's calendar feed, as iCalendar text
 *
 * Everything else is handed straight to the static files in dist/ (the
 * `ASSETS` binding in wrangler.jsonc), which also serves index.html for
 * unknown paths such as /g/<token>. wrangler.jsonc only runs the Worker
 * ahead of the static files for /feed/*.
 *
 * The feed is read with the database function get_calendar_feed through the
 * Supabase Data API, using the public anon key, and drawn by the same module
 * the app uses (src/lib/ical.ts). The feed key opens that one function and
 * nothing else.
 *
 * Where the Supabase address and anon key come from:
 *   1. the Worker variables SUPABASE_URL and SUPABASE_ANON_KEY, when both are set;
 *   2. otherwise /feed-config.json in the static files, which `npm run build`
 *      writes from VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (vite.config.ts).
 * So a normal deploy needs nothing set on the Worker.
 */
import { buildFeed, type FeedData } from '../src/lib/ical';

export interface Env {
  /** The static files in dist/. */
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

/** The two public values of the Supabase project, as the build writes them to dist/feed-config.json. */
export interface FeedConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export const FEED_CONFIG_PATH = '/feed-config.json';

/** How long a calendar app or browser may reuse a copy of the feed, in seconds. */
export const FEED_MAX_AGE_SECONDS = 300;

/** Maximum time to wait for Supabase before answering 502. */
export const UPSTREAM_TIMEOUT_MS = 10_000;

const FEED_PATH = /^\/feed\/([A-Za-z0-9]{32,128})\.ics$/;

/** Structured diagnostic log for Workers Logs; never pass feed keys, URLs, or credentials. */
function logError(event: string, detail?: Record<string, string | number>): void {
  console.error(JSON.stringify({ event, ...detail }));
}

function plain(status: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(`${message}\n`, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

/** The same answer for a key that matches nobody and for an address that is not a feed at all. */
const notFound = () => plain(404, 'Not found');

function usable(config: Partial<FeedConfig> | null | undefined): config is FeedConfig {
  return typeof config?.supabaseUrl === 'string' && config.supabaseUrl !== '' && typeof config.supabaseAnonKey === 'string' && config.supabaseAnonKey !== '';
}

/** The Supabase address and key: the Worker's own variables first, else the file the build wrote. */
export async function readConfig(env: Env, origin: string): Promise<FeedConfig | null> {
  const fromEnv = { supabaseUrl: env.SUPABASE_URL?.trim(), supabaseAnonKey: env.SUPABASE_ANON_KEY?.trim() };
  if (usable(fromEnv)) return fromEnv;
  try {
    const response = await env.ASSETS.fetch(new Request(new URL(FEED_CONFIG_PATH, origin)));
    if (!response.ok) return null;
    const fromFile = (await response.json()) as Partial<FeedConfig> | null;
    return usable(fromFile) ? { supabaseUrl: fromFile.supabaseUrl.trim(), supabaseAnonKey: fromFile.supabaseAnonKey.trim() } : null;
  } catch {
    // No such file, or the single-page fallback answered with the app's page.
    return null;
  }
}

/** True for what get_calendar_feed returns for a key that exists. */
function isFeed(value: unknown): value is FeedData {
  const feed = value as Partial<FeedData> | null;
  return (
    typeof feed === 'object' &&
    feed !== null &&
    typeof feed.group?.name === 'string' &&
    typeof feed.member?.name === 'string' &&
    Array.isArray(feed.sessions)
  );
}

/**
 * Answers one request. `fetchImpl` reaches Supabase and `now` is the moment
 * the feed is made; both are passed in so tests can supply their own.
 */
export async function handleRequest(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/feed/')) return env.ASSETS.fetch(request);

  const match = FEED_PATH.exec(url.pathname);
  if (!match) return notFound();
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Method not allowed', { Allow: 'GET, HEAD' });

  const config = await readConfig(env, url.origin);
  if (!config) {
    logError('feed_config_missing');
    return plain(503, 'The calendar feed is not set up on this site');
  }

  let feed: unknown;
  try {
    const response = await fetchImpl(`${config.supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/get_calendar_feed`, {
      method: 'POST',
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.supabaseAnonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_feed_key: match[1] }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    // A failure is not "no such feed": saying 404 here would make calendar apps drop a feed that still exists.
    if (!response.ok) {
      logError('feed_upstream_http_error', { status: response.status });
      return plain(502, 'The calendar feed could not be read just now');
    }
    feed = await response.json();
  } catch (e: unknown) {
    logError('feed_upstream_fetch_error', { error: e instanceof Error ? e.name : 'UnknownError' });
    return plain(502, 'The calendar feed could not be read just now');
  }
  if (!isFeed(feed)) return notFound();

  const body = buildFeed(feed, now);
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="pass-tracker.ics"',
      // Short, and never shared: the address is personal.
      'Cache-Control': `private, max-age=${FEED_MAX_AGE_SECONDS}`,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex',
    },
  });
}
