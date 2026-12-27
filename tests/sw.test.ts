import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SW_SOURCE = readFileSync('public/sw.js', 'utf8');
const ORIGIN = 'https://passes.example';

interface SwHarness {
  listeners: Map<string, (event: unknown) => void>;
  cacheNames: Set<string>;
  entries: Map<string, Map<string, Response>>;
  fetchMock: ReturnType<typeof vi.fn>;
}

function loadSw(): SwHarness {
  const listeners = new Map<string, (event: unknown) => void>();
  const entries = new Map<string, Map<string, Response>>();
  const cacheNames = new Set<string>();

  const keyOf = (req: string | Request) => (typeof req === 'string' ? req : new URL(req.url).pathname);

  const openCache = async (name: string) => {
    cacheNames.add(name);
    let store = entries.get(name);
    if (!store) entries.set(name, (store = new Map()));
    return {
      addAll: async (urls: string[]) => {
        for (const u of urls) store!.set(u, new Response('precached', { status: 200 }));
      },
      put: async (req: string | Request, res: Response) => {
        store!.set(keyOf(req), res);
      },
      match: async (req: string | Request) => store!.get(keyOf(req)),
    };
  };

  const caches = {
    open: openCache,
    keys: async () => [...cacheNames],
    delete: async (name: string) => {
      cacheNames.delete(name);
      return entries.delete(name);
    },
    match: async (req: string | Request) => {
      for (const store of entries.values()) {
        const hit = store.get(keyOf(req));
        if (hit) return hit;
      }
      return undefined;
    },
  };

  const fetchMock = vi.fn();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };

  const context = vm.createContext({ self, caches, fetch: fetchMock, URL, Promise });
  vm.runInContext(SW_SOURCE, context, { filename: 'public/sw.js' });
  return { listeners, cacheNames, entries, fetchMock };
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('public/sw.js', () => {
  it('precaches the app shell under pass-tracker-shell-v3 on install', async () => {
    const sw = loadSw();
    let pending: Promise<unknown> | undefined;
    sw.listeners.get('install')!({ waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;

    expect([...sw.cacheNames]).toEqual(['pass-tracker-shell-v3']);
    const shell = sw.entries.get('pass-tracker-shell-v3')!;
    expect([...shell.keys()]).toEqual(['/', '/manifest.webmanifest', '/icon.svg']);
  });

  it('ignores /feed/* requests so navigating to a feed never overwrites the cached shell', async () => {
    const sw = loadSw();
    const respondWith = vi.fn();
    sw.listeners.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: `${ORIGIN}/feed/${'a'.repeat(64)}.ics` },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
    expect(sw.fetchMock).not.toHaveBeenCalled();
  });

  it('does not overwrite cached "/" when a navigate response is non-OK or non-HTML', async () => {
    const sw = loadSw();
    let pending: Promise<unknown> | undefined;
    sw.listeners.get('install')!({ waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;

    const initialShell = sw.entries.get('pass-tracker-shell-v3')!.get('/');

    for (const bad of [
      new Response('upstream error', { status: 502, headers: { 'Content-Type': 'text/html' } }),
      new Response('BEGIN:VCALENDAR', { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8' } }),
    ]) {
      sw.fetchMock.mockResolvedValueOnce(bad);
      let responded: Promise<Response> | undefined;
      sw.listeners.get('fetch')!({
        request: { method: 'GET', mode: 'navigate', url: `${ORIGIN}/g/token` },
        respondWith: (p: Promise<Response>) => (responded = p),
      });
      await responded;
      await flushMicrotasks();
      expect(sw.entries.get('pass-tracker-shell-v3')!.get('/')).toBe(initialShell);
    }
  });

  it('updates cached "/" on an OK HTML navigate response', async () => {
    const sw = loadSw();
    const html = new Response('<!doctype html><title>fresh</title>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    sw.fetchMock.mockResolvedValueOnce(html);
    let responded: Promise<Response> | undefined;
    sw.listeners.get('fetch')!({
      request: { method: 'GET', mode: 'navigate', url: `${ORIGIN}/g/token` },
      respondWith: (p: Promise<Response>) => (responded = p),
    });
    await responded;
    await flushMicrotasks();

    const cached = sw.entries.get('pass-tracker-shell-v3')?.get('/');
    expect(cached).toBeDefined();
    expect(await cached!.text()).toContain('fresh');
  });

  it('caches /assets/* only when response.ok is true', async () => {
    const sw = loadSw();
    sw.fetchMock.mockResolvedValueOnce(new Response('not found', { status: 404 }));
    let res404: Promise<Response> | undefined;
    sw.listeners.get('fetch')!({
      request: { method: 'GET', mode: 'cors', url: `${ORIGIN}/assets/missing.js` },
      respondWith: (p: Promise<Response>) => (res404 = p),
    });
    await res404;
    await flushMicrotasks();
    expect(sw.entries.get('pass-tracker-shell-v3')?.has('/assets/missing.js') ?? false).toBe(false);

    sw.fetchMock.mockResolvedValueOnce(new Response('console.log(1)', { status: 200 }));
    let res200: Promise<Response> | undefined;
    sw.listeners.get('fetch')!({
      request: { method: 'GET', mode: 'cors', url: `${ORIGIN}/assets/app-123.js` },
      respondWith: (p: Promise<Response>) => (res200 = p),
    });
    await res200;
    await flushMicrotasks();
    expect(sw.entries.get('pass-tracker-shell-v3')?.has('/assets/app-123.js')).toBe(true);
  });
});
