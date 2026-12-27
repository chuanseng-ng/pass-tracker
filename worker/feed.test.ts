import { describe, expect, it, vi } from 'vitest';
import type { FeedData } from '../src/lib/ical';
import { FEED_CONFIG_PATH, handleRequest, readConfig, type Env } from './feed';
import worker from './index';

const KEY = 'a'.repeat(64);
const NOW = Date.UTC(2026, 11, 4, 3, 4, 5);
const SITE = 'https://passes.example';

const FEED: FeedData = {
  group: { name: 'Friday Climbers', time_zone: 'Asia/Singapore' },
  member: { name: 'Ana' },
  sessions: [
    {
      id: 'aaaaaaaa-0000-0000-0000-000000000001',
      gym_name: 'Boulder Hall',
      outlet_name: 'East',
      place_name: null,
      time_zone: 'Asia/Singapore',
      session_date: '2026-12-12',
      start_time: '19:00',
      end_time: null,
      note: null,
      status: 'interested',
      going: ['Ben'],
      interested: ['Ana'],
    },
  ],
};

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

/** For makeEnv: a site whose build wrote no feed-config.json. */
const NO_FILE = Symbol('no feed-config.json');

/** Static files: /feed-config.json when `config` is given, and a page for everything else (the single-page fallback). */
function makeEnv(config: unknown = { supabaseUrl: 'https://db.example', supabaseAnonKey: 'anon-key' }, vars: Partial<Env> = {}) {
  const assets = vi.fn(async (request: Request) => {
    if (new URL(request.url).pathname === FEED_CONFIG_PATH && config !== NO_FILE) return json(config);
    return new Response('<!doctype html><title>app</title>', { headers: { 'Content-Type': 'text/html' } });
  });
  return { env: { ASSETS: { fetch: assets }, ...vars } as Env, assets };
}

const supabase = (answer: () => Response | Promise<Response>) => vi.fn<typeof fetch>(async () => answer());

describe('the feed', () => {
  it('serves a feed as iCalendar text with the right headers', async () => {
    const { env } = makeEnv();
    const fetchImpl = supabase(() => json(FEED));
    const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, fetchImpl, NOW);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=300');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const body = await response.text();
    expect(body.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(body.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(body).toContain('X-WR-CALNAME:Pass tracker: Friday Climbers\r\n');
    expect(body).toContain('SUMMARY:Boulder Hall · East (interested)\r\n');
    expect(body).toContain('DTSTART:20261212T110000Z\r\n');
    expect(body).toContain('DTEND:20261212T130000Z\r\n');
    expect(body).toContain('DTSTAMP:20261204T030405Z\r\n');
  });

  it('asks the database function with the key and the anon key, and nothing else', async () => {
    const { env } = makeEnv({ supabaseUrl: 'https://db.example/', supabaseAnonKey: 'anon-key' });
    const fetchImpl = supabase(() => json(FEED));
    await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, fetchImpl, NOW);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://db.example/rest/v1/rpc/get_calendar_feed');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ apikey: 'anon-key', Authorization: 'Bearer anon-key', 'Content-Type': 'application/json' });
    expect(JSON.parse(init?.body as string)).toEqual({ p_feed_key: KEY });
  });

  it('answers 404 for a key the database does not know', async () => {
    const { env } = makeEnv();
    const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, supabase(() => json(null)), NOW);
    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toBe('Not found\n');
  });

  it('answers 404 without asking the database for anything under /feed/ that is not a feed address', async () => {
    const { env, assets } = makeEnv();
    const fetchImpl = supabase(() => json(FEED));
    for (const path of ['/feed/', '/feed/short.ics', `/feed/${KEY}`, `/feed/${KEY}.ics/extra`, `/feed/${KEY}.json`, `/feed/${'a'.repeat(31)}.ics`, `/feed/${'a'.repeat(60)}-bad.ics`]) {
      const response = await handleRequest(new Request(`${SITE}${path}`), env, fetchImpl, NOW);
      expect(response.status, path).toBe(404);
      expect(await response.text()).toBe('Not found\n');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(assets).not.toHaveBeenCalled();
  });

  it('gives an unknown key and a malformed address the same answer', async () => {
    const { env } = makeEnv();
    const unknown = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, supabase(() => json(null)), NOW);
    const malformed = await handleRequest(new Request(`${SITE}/feed/nope.ics`), env, supabase(() => json(null)), NOW);
    expect([unknown.status, await unknown.text(), [...unknown.headers]]).toEqual([malformed.status, await malformed.text(), [...malformed.headers]]);
  });

  it('only reads: anything but GET and HEAD is refused', async () => {
    const { env } = makeEnv();
    const fetchImpl = supabase(() => json(FEED));
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`, { method }), env, fetchImpl, NOW);
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers HEAD with the headers and no body', async () => {
    const { env } = makeEnv();
    const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`, { method: 'HEAD' }), env, supabase(() => json(FEED)), NOW);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(await response.text()).toBe('');
  });

  it('says the feed could not be read, not that it is gone, when the database fails', async () => {
    const { env } = makeEnv();
    const failed = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, supabase(() => json({ message: 'boom' }, 500)), NOW);
    expect(failed.status).toBe(502);
    const offline = await handleRequest(
      new Request(`${SITE}/feed/${KEY}.ics`),
      env,
      supabase(() => {
        throw new Error('network down');
      }),
      NOW,
    );
    expect(offline.status).toBe(502);
    const garbled = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, supabase(() => new Response('<html>')), NOW);
    expect(garbled.status).toBe(502);
  });

  it('answers 404 when the database returns something that is not a feed', async () => {
    const { env } = makeEnv();
    for (const odd of [{}, [], 'text', { group: { name: 'x' } }, { group: { name: 'x' }, member: { name: 'y' }, sessions: 'no' }]) {
      const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, supabase(() => json(odd)), NOW);
      expect(response.status).toBe(404);
    }
  });

  it('answers 503 when the site was built with no Supabase settings', async () => {
    const fetchImpl = supabase(() => json(FEED));
    for (const config of [NO_FILE, {}, { supabaseUrl: '', supabaseAnonKey: '' }, { supabaseUrl: 'https://db.example' }, null]) {
      const { env } = makeEnv(config);
      const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, fetchImpl, NOW);
      expect(response.status).toBe(503);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('passes an AbortSignal timeout to upstream fetch and returns 502 on timeout', async () => {
    const { env } = makeEnv();
    const okFetch = supabase(() => json(FEED));
    await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, okFetch, NOW);
    expect(okFetch.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);

    const timedOut = await handleRequest(
      new Request(`${SITE}/feed/${KEY}.ics`),
      env,
      supabase(() => {
        throw new DOMException('timed out', 'TimeoutError');
      }),
      NOW,
    );
    expect(timedOut.status).toBe(502);
  });

  it('logs structured JSON errors on 502 and 503 without leaking feed keys, URLs, or anon keys', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { env: missingEnv } = makeEnv(NO_FILE);
      await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), missingEnv, supabase(() => json(FEED)), NOW);

      const { env } = makeEnv();
      await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, supabase(() => json({ message: 'boom' }, 500)), NOW);
      await handleRequest(
        new Request(`${SITE}/feed/${KEY}.ics`),
        env,
        supabase(() => {
          throw new DOMException('timed out', 'TimeoutError');
        }),
        NOW,
      );

      expect(errorLog).toHaveBeenCalledTimes(3);
      const entries = errorLog.mock.calls.map(([line]) => {
        expect(typeof line).toBe('string');
        expect(line).not.toContain(KEY);
        expect(line).not.toContain('anon-key');
        expect(line).not.toContain('/feed/');
        return JSON.parse(line as string) as Record<string, unknown>;
      });
      expect(entries.map((e) => e.event)).toEqual(['feed_config_missing', 'feed_upstream_http_error', 'feed_upstream_fetch_error']);
      expect(entries[1].status).toBe(500);
      expect(entries[2].error).toBe('TimeoutError');
    } finally {
      errorLog.mockRestore();
    }
  });
});

describe('where the Supabase settings come from', () => {
  it('reads the file the build wrote, from the static files', async () => {
    const { env, assets } = makeEnv({ supabaseUrl: ' https://db.example ', supabaseAnonKey: 'anon-key\n' });
    expect(await readConfig(env, SITE)).toEqual({ supabaseUrl: 'https://db.example', supabaseAnonKey: 'anon-key' });
    expect(assets.mock.calls[0][0].url).toBe(`${SITE}/feed-config.json`);
  });

  it('prefers the Worker variables when both are set, without reading the file', async () => {
    const { env, assets } = makeEnv(NO_FILE, { SUPABASE_URL: 'https://vars.example', SUPABASE_ANON_KEY: 'vars-key' });
    const fetchImpl = supabase(() => json(FEED));
    const response = await handleRequest(new Request(`${SITE}/feed/${KEY}.ics`), env, fetchImpl, NOW);
    expect(response.status).toBe(200);
    expect(fetchImpl.mock.calls[0][0]).toBe('https://vars.example/rest/v1/rpc/get_calendar_feed');
    expect((fetchImpl.mock.calls[0][1]?.headers as Record<string, string>).apikey).toBe('vars-key');
    expect(assets).not.toHaveBeenCalled();
  });

  it('falls back to the file when only one of the two variables is set', async () => {
    const { env } = makeEnv({ supabaseUrl: 'https://db.example', supabaseAnonKey: 'anon-key' }, { SUPABASE_URL: 'https://vars.example' });
    expect(await readConfig(env, SITE)).toEqual({ supabaseUrl: 'https://db.example', supabaseAnonKey: 'anon-key' });
  });
});

describe('everything else', () => {
  it('is handed to the static files untouched', async () => {
    const { env, assets } = makeEnv();
    const fetchImpl = supabase(() => json(FEED));
    for (const path of ['/', '/g/sometoken', '/g/sometoken/plan/session/1', '/assets/index.js', '/feed', '/feeds/x.ics', '/feed-config.json']) {
      const request = new Request(`${SITE}${path}`);
      await handleRequest(request, env, fetchImpl, NOW);
      expect(assets).toHaveBeenLastCalledWith(request);
    }
    expect(assets).toHaveBeenCalledTimes(7);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('the entry module exports the fetch handler and nothing else, as the Workers runtime requires', async () => {
    expect(Object.keys(await import('./index'))).toEqual(['default']);
    const { env, assets } = makeEnv();
    const request = new Request(`${SITE}/g/sometoken`);
    const response = await worker.fetch(request, env);
    expect(await response.text()).toContain('<title>app</title>');
    expect(assets).toHaveBeenCalledWith(request);
  });
});
