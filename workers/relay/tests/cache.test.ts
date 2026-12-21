/**
 * The short-lived shared cache (`src/cache.ts`): identical searches, category searches and name
 * searches within an hour are answered from Cloudflare's edge cache instead of Geoapify. The
 * cache is checked only after the token and the rate limit, its key is built from the sanitized
 * request (never the API key, the token or anything about the caller), and only successful,
 * non-empty answers are stored.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_HEADER, CACHE_PATH_PREFIX, CACHE_TTL_SECONDS, cacheKeyUrl } from '../src/cache';
import worker, { type Env } from '../src/index';
import autocompleteFixture from './fixtures/geoapify-autocomplete.json';
import placesFixture from './fixtures/geoapify-places.json';
import reverseFixture from './fixtures/geoapify-reverse.json';
import routeFixture from './fixtures/geoapify-route.json';
import mapMatchingFixture from './fixtures/geoapify-mapmatching.json';

const TOKEN = 'test-app-token-7f3a';
const DIAG = 'test-diag-token-91c2';
const KEY = 'secret-geoapify-key-9c1d';
const ORIGIN = 'https://relay.example';
const CLIENT_IP = '203.0.113.7';

/** An in-memory stand-in for `caches.default`, recording every key and stored response. */
class FakeCache {
  readonly store = new Map<string, { body: string; headers: Headers }>();
  readonly puts: Array<{ key: string; body: string; headers: Headers }> = [];
  readonly matches: string[] = [];

  async match(key: Request | string): Promise<Response | undefined> {
    const url = typeof key === 'string' ? key : key.url;
    this.matches.push(url);
    const hit = this.store.get(url);
    return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
  }

  async put(key: Request | string, response: Response): Promise<void> {
    const url = typeof key === 'string' ? key : key.url;
    if (typeof key !== 'string') {
      expect(key.method).toBe('GET');
      // The synthetic key carries no headers from the client (no token, no IP).
      expect([...key.headers.keys()]).toEqual([]);
    }
    const body = await response.text();
    const entry = { body, headers: new Headers(response.headers) };
    this.puts.push({ key: url, ...entry });
    this.store.set(url, entry);
  }
}

let cache: FakeCache;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: 'https://api.geoapify.com',
    UPSTREAM_API_KEY: KEY,
    APP_TOKEN: TOKEN,
    RL: { limit: vi.fn(async () => ({ success: true })) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
    DIAG_TOKEN: DIAG,
    ...overrides,
  } as Env;
}

/**
 * A client request. By default it carries the smoke test's diagnostics header, so the cache header
 * can be read; `diag: false` makes it a request as the app sends it.
 */
function req(
  path: string,
  init: RequestInit & { token?: string | null; diag?: string | false } = {},
): Request {
  const { token = TOKEN, diag = DIAG, headers, ...rest } = init;
  const h = new Headers(headers);
  if (token !== null) h.set('X-Sightroute-Client', token);
  if (diag !== false) h.set('X-Sightroute-Diagnostics', diag);
  h.set('cf-connecting-ip', CLIENT_IP);
  h.set('user-agent', 'Sightroute/0.4 (iPhone)');
  return new Request(`${ORIGIN}${path}`, { ...rest, headers: h });
}

beforeEach(() => {
  cache = new FakeCache();
  vi.stubGlobal('caches', { default: cache });
  fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(autocompleteFixture));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('cacheKeyUrl', () => {
  it('is a GET URL under the relay host, built only from the normalized request', () => {
    const params = new URLSearchParams({
      text: '  Blue Bottle COFFEE ',
      'focus.point.lat': '37.79',
      'focus.point.lon': '-122.4',
      'boundary.country': 'US',
    });
    const url = new URL(cacheKeyUrl(ORIGIN, 'geoapify', 'autocomplete', params));
    expect(url.origin).toBe(ORIGIN);
    expect(url.pathname).toBe(`${CACHE_PATH_PREFIX}/geoapify/autocomplete`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      'boundary.country': 'US',
      'focus.point.lat': '37.79',
      'focus.point.lon': '-122.4',
      text: 'blue bottle coffee',
    });
  });

  it('sorts parameters, so their order does not split the cache', () => {
    const a = new URLSearchParams([
      ['text', 'gas'],
      ['lang', 'es'],
    ]);
    const b = new URLSearchParams([
      ['lang', 'es'],
      ['text', 'gas'],
    ]);
    expect(cacheKeyUrl(ORIGIN, 'geoapify', 'search', a)).toBe(
      cacheKeyUrl(ORIGIN, 'geoapify', 'search', b),
    );
  });

  it('keeps apart what changes the answer: endpoint, provider, language and area', () => {
    const base = { text: 'coffee', lat: '37.79', lon: '-122.4' };
    const keys = new Set([
      cacheKeyUrl(ORIGIN, 'geoapify', 'search', new URLSearchParams(base)),
      cacheKeyUrl(ORIGIN, 'geoapify', 'autocomplete', new URLSearchParams(base)),
      cacheKeyUrl(ORIGIN, 'geoapify', 'placename', new URLSearchParams(base)),
      cacheKeyUrl(ORIGIN, 'valhalla', 'search', new URLSearchParams(base)),
      cacheKeyUrl(ORIGIN, 'geoapify', 'search', new URLSearchParams({ ...base, lang: 'es' })),
      cacheKeyUrl(ORIGIN, 'geoapify', 'search', new URLSearchParams({ ...base, lat: '37.8' })),
    ]);
    expect(keys.size).toBe(6);
  });

  it('drops any key-like parameter even if one slipped into the params', () => {
    const params = new URLSearchParams({ text: 'gas', apiKey: KEY, api_key: KEY });
    const url = cacheKeyUrl(ORIGIN, 'geoapify', 'search', params);
    expect(url).not.toContain(KEY);
    expect(url).not.toMatch(/api_?key/i);
  });
});

describe('relay cache', () => {
  const PATH = '/v1/autocomplete?text=Blue%20Bottle&lat=37.7812&lon=-122.4101';

  it('answers a repeat search from the cache without calling Geoapify', async () => {
    const env = makeEnv();
    const first = await worker.fetch(req(PATH), env);
    expect(first.status).toBe(200);
    expect(first.headers.get(CACHE_HEADER)).toBe('miss');
    const firstBody = await first.text();

    // Same text in other case and spacing, same rounded area (37.78, -122.41).
    const second = await worker.fetch(
      req('/v1/autocomplete?text=%20blue%20bottle%20&lat=37.7819&lon=-122.4149'),
      env,
    );
    expect(second.status).toBe(200);
    expect(second.headers.get(CACHE_HEADER)).toBe('hit');
    expect(await second.text()).toBe(firstBody);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends the cache header only with diagnostics', async () => {
    const env = makeEnv();
    await worker.fetch(req(PATH), env);
    // A hit, as the app asks: no header.
    const app = await worker.fetch(req(PATH, { diag: false }), env);
    expect(app.status).toBe(200);
    expect(app.headers.get(CACHE_HEADER)).toBeNull();
    // A wrong diagnostics token: no header.
    const wrong = await worker.fetch(req(PATH, { diag: 'not-the-token' }), env);
    expect(wrong.headers.get(CACHE_HEADER)).toBeNull();
    // No DIAG_TOKEN secret: nobody gets it, even with a header (empty or not).
    for (const unset of [makeEnv({ DIAG_TOKEN: undefined }), makeEnv({ DIAG_TOKEN: ' ' })]) {
      expect((await worker.fetch(req(PATH), unset)).headers.get(CACHE_HEADER)).toBeNull();
      expect((await worker.fetch(req(PATH, { diag: '' }), unset)).headers.get(CACHE_HEADER)).toBe(
        null,
      );
    }
    // The answer itself is the same either way.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps every client response no-store, hit or miss', async () => {
    const env = makeEnv();
    const miss = await worker.fetch(req(PATH), env);
    const hit = await worker.fetch(req(PATH), env);
    for (const res of [miss, hit]) {
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    }
  });

  it(`stores the translated answer for ${CACHE_TTL_SECONDS} s`, async () => {
    await worker.fetch(req(PATH), makeEnv());
    expect(cache.puts).toHaveLength(1);
    expect(cache.puts[0]!.headers.get('cache-control')).toBe(`max-age=${CACHE_TTL_SECONDS}`);
    const stored = JSON.parse(cache.puts[0]!.body) as { features: unknown[] };
    expect(stored.features.length).toBeGreaterThan(0);
    // Translated (Pelias-like) shape only: none of Geoapify's raw fields.
    expect(cache.puts[0]!.body).not.toContain('datasource');
  });

  it('never puts the API key, the token or the caller in the key or the stored entry', async () => {
    await worker.fetch(req(PATH), makeEnv());
    await worker.fetch(req('/v1/places?category=gas&lat=37.78&lon=-122.41'), makeEnv());
    fetchMock.mockImplementation(async () => jsonResponse(placesFixture));
    await worker.fetch(req('/v1/placename?text=shell&lat=37.78&lon=-122.41'), makeEnv());
    expect(cache.puts.length).toBeGreaterThan(0);
    for (const entry of [...cache.puts, ...cache.matches.map((key) => ({ key, body: '' }))]) {
      const everything = `${entry.key}\n${entry.body}\n${
        'headers' in entry ? JSON.stringify([...(entry.headers as Headers)]) : ''
      }`;
      expect(everything).not.toContain(KEY);
      expect(everything).not.toContain(TOKEN);
      expect(everything).not.toContain(DIAG);
      expect(everything).not.toContain(CLIENT_IP);
      expect(everything).not.toContain('Sightroute/0.4');
      expect(everything).not.toMatch(/api_?key/i);
    }
    for (const key of cache.matches) {
      const url = new URL(key);
      expect(url.origin).toBe(ORIGIN);
      expect(url.pathname.startsWith(`${CACHE_PATH_PREFIX}/geoapify/`)).toBe(true);
      const allowed = new Set([
        'text',
        'focus.point.lat',
        'focus.point.lon',
        'boundary.country',
        'category',
        'lat',
        'lon',
        'lang',
      ]);
      for (const name of url.searchParams.keys()) expect(allowed.has(name)).toBe(true);
    }
  });

  it('checks the token before the cache: a primed entry is not served without it', async () => {
    const env = makeEnv();
    await worker.fetch(req(PATH), env);
    const res = await worker.fetch(req(PATH, { token: null }), env);
    expect(res.status).toBe(401);
    expect(res.headers.get(CACHE_HEADER)).toBeNull();
  });

  it('checks the rate limit before the cache, and counts hits against it', async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const env = makeEnv({ RL: { limit } as unknown as RateLimit });
    await worker.fetch(req(PATH), env);
    await worker.fetch(req(PATH), env);
    expect(limit).toHaveBeenCalledTimes(2);

    limit.mockImplementation(async () => ({ success: false }));
    const limited = await worker.fetch(req(PATH), env);
    expect(limited.status).toBe(429);
    expect(limited.headers.get(CACHE_HEADER)).toBeNull();
  });

  it('caches search, places and name search too', async () => {
    const env = makeEnv();
    const paths = [
      '/v1/search?text=coffee&lat=37.78&lon=-122.41',
      '/v1/places?category=gas&lat=37.78&lon=-122.41',
      '/v1/placename?text=shell&lat=37.78&lon=-122.41',
    ];
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/v2/places')
        ? jsonResponse(placesFixture)
        : jsonResponse(autocompleteFixture),
    );
    for (const path of paths) {
      expect((await worker.fetch(req(path), env)).headers.get(CACHE_HEADER)).toBe('miss');
      expect((await worker.fetch(req(path), env)).headers.get(CACHE_HEADER)).toBe('hit');
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not cache reverse geocoding (an 11 m point is rarely shared)', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(reverseFixture));
    const env = makeEnv();
    const path = '/v1/reverse?lat=37.78123&lon=-122.41012';
    const res = await worker.fetch(req(path), env);
    await worker.fetch(req(path), env);
    expect(res.headers.get(CACHE_HEADER)).toBeNull();
    expect(cache.matches).toHaveLength(0);
    expect(cache.puts).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not cache routes or speed limits', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('mapmatching')
        ? jsonResponse(mapMatchingFixture)
        : jsonResponse(routeFixture),
    );
    const env = makeEnv();
    const body = JSON.stringify({
      locations: [
        { lat: 37.785, lon: -122.40571, type: 'break' },
        { lat: 37.7896, lon: -122.40418, type: 'break' },
      ],
      costing: 'auto',
    });
    await worker.fetch(req('/v1/route', { method: 'POST', body }), env);
    await worker.fetch(
      req('/v1/speedlimit', {
        method: 'POST',
        body: JSON.stringify({
          points: [
            { lat: 37.785, lon: -122.4057 },
            { lat: 37.7855, lon: -122.4052, t: 5 },
          ],
        }),
      }),
      env,
    );
    expect(cache.matches).toHaveLength(0);
    expect(cache.puts).toHaveLength(0);
  });

  it('does not cache empty answers, so a place added later is found at once', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ type: 'FeatureCollection', features: [] }),
    );
    const env = makeEnv();
    const res = await worker.fetch(req('/v1/search?text=zzqx&lat=37.78&lon=-122.41'), env);
    expect(res.status).toBe(200);
    expect(res.headers.get(CACHE_HEADER)).toBe('miss');
    expect(cache.puts).toHaveLength(0);
  });

  it('does not cache upstream failures or rejections', async () => {
    const env = makeEnv();
    fetchMock.mockImplementation(async () => new Response('down', { status: 503 }));
    expect((await worker.fetch(req(PATH), env)).status).toBe(502);
    fetchMock.mockImplementation(async () => jsonResponse({ message: 'bad' }, 400));
    expect((await worker.fetch(req(PATH), env)).status).toBe(400);
    fetchMock.mockImplementation(async () => new Response('not json'));
    expect((await worker.fetch(req(PATH), env)).status).toBe(502);
    expect(cache.puts).toHaveLength(0);
  });

  it('does not cache input errors', async () => {
    const res = await worker.fetch(req('/v1/search?text='), makeEnv());
    expect(res.status).toBe(400);
    expect(cache.matches).toHaveLength(0);
    expect(cache.puts).toHaveLength(0);
  });

  it('still answers when the cache throws (fails open to Geoapify)', async () => {
    vi.stubGlobal('caches', {
      default: {
        match: async () => {
          throw new Error('cache down');
        },
        put: async () => {
          throw new Error('cache down');
        },
      },
    });
    const res = await worker.fetch(req(PATH), makeEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get(CACHE_HEADER)).toBe('miss');
  });

  it('still answers where there is no Cache API at all', async () => {
    vi.stubGlobal('caches', undefined);
    const res = await worker.fetch(req(PATH), makeEnv());
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('hands the cache write to waitUntil when the runtime gives a context', async () => {
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => pending.push(p),
      passThroughOnException() {},
    };
    await worker.fetch(req(PATH), makeEnv(), ctx as unknown as ExecutionContext);
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(cache.puts).toHaveLength(1);
  });

  it('does not use the cache in valhalla (self-hosted) mode', async () => {
    const env = makeEnv({ PROVIDER: 'valhalla', UPSTREAM_BASE: 'https://pelias.example' });
    await worker.fetch(req(PATH), env);
    await worker.fetch(req(PATH), env);
    expect(cache.matches).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
