/**
 * The relay's shared behaviour (auth, rate limit, headers, input checks, failures), run against
 * the `PROVIDER = "valhalla"` passthrough used for self-hosted Valhalla and Pelias. The default
 * provider, Geoapify, is covered in geoapify.test.ts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as entry from '../src/index';
import worker, { type Env } from '../src/index';
import { clientKey, clientNetwork, ipv6Prefix64 } from '../src/ratelimit';
import {
  MAX_BODY_BYTES,
  MAX_EXCLUDE_LOCATIONS,
  MAX_TEXT_LENGTH,
  MAX_TRIP_KM,
} from '../src/sanitize';

const TOKEN = 'test-app-token';
const KEY = 'secret-upstream-key';
const ORIGIN = 'https://relay.example';

interface FakeLimiter {
  limit: ReturnType<typeof vi.fn<(options: RateLimitOptions) => Promise<RateLimitOutcome>>>;
}

function fakeLimiter(): FakeLimiter {
  return {
    limit: vi.fn<(options: RateLimitOptions) => Promise<RateLimitOutcome>>(async () => ({
      success: true,
    })),
  };
}

function makeEnv(overrides: Partial<Env> = {}): Env & { RL: FakeLimiter; RL_COSTLY: FakeLimiter } {
  return {
    PROVIDER: 'valhalla',
    UPSTREAM_BASE: 'https://valhalla.example',
    UPSTREAM_API_KEY: KEY,
    APP_TOKEN: TOKEN,
    RL: fakeLimiter(),
    RL_COSTLY: fakeLimiter(),
    ...overrides,
  } as Env & { RL: FakeLimiter; RL_COSTLY: FakeLimiter };
}

/** Headers a real phone and Cloudflare's edge would attach. None may reach the upstream. */
const CLIENT_HEADERS: Record<string, string> = {
  'X-Sightroute-Client': TOKEN,
  'cf-connecting-ip': '203.0.113.7',
  'x-forwarded-for': '203.0.113.7, 10.0.0.1',
  'x-real-ip': '203.0.113.7',
  'true-client-ip': '203.0.113.7',
  'user-agent': 'Sightroute/0.1 (iPhone; iOS 27.1)',
  'accept-language': 'en-US',
  cookie: 'a=b',
  referer: 'https://example.com/',
  'cf-ipcountry': 'US',
  'cf-ray': '1234-SJC',
};

function req(path: string, init: RequestInit & { token?: string | null } = {}): Request {
  const { token = TOKEN, headers, ...rest } = init;
  const h = new Headers(headers);
  if (token !== null) h.set('X-Sightroute-Client', token);
  return new Request(`${ORIGIN}${path}`, { ...rest, headers: h });
}

function clientReq(path: string, init: RequestInit = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    ...init,
    headers: { ...CLIENT_HEADERS, ...(init.headers as Record<string, string> | undefined) },
  });
}

const ROUTE_BODY = {
  locations: [
    { lat: 37.774929, lon: -122.419416, type: 'break', name: 'Home' },
    { lat: 37.804363, lon: -122.271111, type: 'break' },
  ],
  costing: 'auto',
  directions_options: { units: 'miles' },
  alternates: 2,
  exclude_locations: [{ lat: 37.78, lon: -122.41 }],
  id: 'r1',
};

const VALHALLA_OK = { trip: { status: 0, legs: [], summary: { length: 10, time: 900 } }, id: 'r1' };

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
let fetchMock: FetchMock;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'set-cookie': 'upstream=1',
      'x-upstream-debug': 'yes',
    },
  });
}

function upstreamCall(i = 0): { url: URL; init: RequestInit; headers: Headers } {
  const call = fetchMock.mock.calls[i];
  if (!call) throw new Error(`fetch was not called ${i + 1} time(s)`);
  const [input, init = {}] = call;
  const url = new URL(input instanceof Request ? input.url : String(input));
  return { url, init, headers: new Headers(init.headers) };
}

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(VALHALLA_OK));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('entry module', () => {
  it('exports only the default handler (workerd treats every other export as an entrypoint)', () => {
    expect(Object.keys(entry)).toEqual(['default']);
  });
});

describe('auth', () => {
  it('returns 401 without the client header', async () => {
    const res = await worker.fetch(req('/v1/autocomplete?text=coffee', { token: null }), makeEnv());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 401 with a wrong token', async () => {
    const res = await worker.fetch(
      req('/v1/autocomplete?text=coffee', { token: 'nope' }),
      makeEnv(),
    );
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed when APP_TOKEN is not configured', async () => {
    const res = await worker.fetch(
      req('/v1/autocomplete?text=coffee', { token: '' }),
      makeEnv({ APP_TOKEN: '' }),
    );
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not count unauthenticated requests against the rate limit', async () => {
    const env = makeEnv();
    await worker.fetch(req('/v1/autocomplete?text=coffee', { token: null }), env);
    expect(env.RL.limit).not.toHaveBeenCalled();
  });
});

describe('health', () => {
  it('returns {ok:true} without a token, upstream call or rate-limit hit', async () => {
    const env = makeEnv();
    const res = await worker.fetch(req('/v1/health', { token: null }), env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(env.RL.limit).not.toHaveBeenCalled();
  });
});

describe('routing table', () => {
  it('returns 404 on unknown paths', async () => {
    for (const path of ['/', '/v1', '/v1/route/extra', '/v2/route', '/route/v1', '/v1/place']) {
      const res = await worker.fetch(req(path), makeEnv());
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 405 with an Allow header on wrong methods', async () => {
    const cases: Array<[string, string, string]> = [
      ['GET', '/v1/route', 'POST'],
      ['PUT', '/v1/route', 'POST'],
      ['POST', '/v1/autocomplete', 'GET'],
      ['DELETE', '/v1/search', 'GET'],
      ['POST', '/v1/reverse', 'GET'],
      ['POST', '/v1/health', 'GET'],
      ['OPTIONS', '/v1/route', 'POST'],
      ['OPTIONS', '/v1/autocomplete', 'GET'],
    ];
    for (const [method, path, allow] of cases) {
      const res = await worker.fetch(req(path, { method }), makeEnv());
      expect(res.status, `${method} ${path}`).toBe(405);
      expect(res.headers.get('allow')).toBe(allow);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('response headers', () => {
  const env = (): Env => makeEnv();

  it('sets cache-control: no-store on every response, success and error', async () => {
    const responses = [
      await worker.fetch(req('/v1/health'), env()),
      await worker.fetch(req('/v1/autocomplete?text=coffee'), env()),
      await worker.fetch(
        req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
        env(),
      ),
      await worker.fetch(req('/v1/autocomplete?text=coffee', { token: null }), env()),
      await worker.fetch(req('/nope'), env()),
      await worker.fetch(req('/v1/route'), env()),
      await worker.fetch(req('/v1/search'), env()),
    ];
    for (const res of responses) {
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    }
  });

  it('sends no permissive CORS headers, including on preflight', async () => {
    const preflight = new Request(`${ORIGIN}/v1/route`, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'x-sightroute-client',
      },
    });
    const responses = [
      await worker.fetch(preflight, env()),
      await worker.fetch(
        req('/v1/autocomplete?text=coffee', { headers: { origin: 'https://evil.example' } }),
        env(),
      ),
      await worker.fetch(req('/v1/health', { headers: { origin: 'https://evil.example' } }), env()),
    ];
    expect(responses[0]?.status).toBe(405);
    for (const res of responses) {
      for (const name of res.headers.keys()) {
        expect(name.startsWith('access-control-'), name).toBe(false);
      }
    }
  });

  it('does not relay upstream response headers such as set-cookie', async () => {
    const res = await worker.fetch(req('/v1/autocomplete?text=coffee'), env());
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('x-upstream-debug')).toBeNull();
  });
});

describe('header stripping', () => {
  it('strips cf-connecting-ip, user-agent and x-forwarded-for from the upstream request', async () => {
    const res = await worker.fetch(
      clientReq('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { headers } = upstreamCall();
    expect(headers.get('cf-connecting-ip')).toBeNull();
    expect(headers.get('user-agent')).toBeNull();
    expect(headers.get('x-forwarded-for')).toBeNull();
    // The full set is exactly the allow-list; nothing else leaks.
    expect([...headers.keys()].sort()).toEqual(['accept', 'content-type']);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('sends only accept on geocoding GETs and never the app token', async () => {
    await worker.fetch(clientReq('/v1/search?text=library'), makeEnv());
    const { headers, init } = upstreamCall();
    expect([...headers.keys()]).toEqual(['accept']);
    expect(init.method).toBe('GET');
    expect(init.body ?? null).toBeNull();
  });

  it('does not forward cookies, credentials or the client token in the upstream request', async () => {
    await worker.fetch(clientReq('/v1/autocomplete?text=library'), makeEnv());
    const { url, init } = upstreamCall();
    expect(url.toString()).not.toContain(TOKEN);
    expect(init.credentials).toBeUndefined();
    expect(init.redirect).toBe('manual');
  });
});

describe('geocoding', () => {
  it('rounds the bias to 2 decimals and adds boundary.country=US', async () => {
    const res = await worker.fetch(
      req('/v1/autocomplete?text=blue%20bottle&lat=37.774929&lon=-122.419416'),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { url } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://valhalla.example/geocoding/v1/autocomplete');
    expect(url.searchParams.get('text')).toBe('blue bottle');
    expect(url.searchParams.get('focus.point.lat')).toBe('37.77');
    expect(url.searchParams.get('focus.point.lon')).toBe('-122.42');
    expect(url.searchParams.get('boundary.country')).toBe('US');
    expect(url.searchParams.get('api_key')).toBe(KEY);
    expect(url.toString()).not.toContain('774929');
    expect(url.toString()).not.toContain('419416');
  });

  it('maps /v1/search to the search endpoint with the rounded bias', async () => {
    await worker.fetch(req('/v1/search?text=library&lat=40.712776&lon=-74.005974'), makeEnv());
    const { url } = upstreamCall();
    expect(url.pathname).toBe('/geocoding/v1/search');
    expect(url.searchParams.get('focus.point.lat')).toBe('40.71');
    expect(url.searchParams.get('focus.point.lon')).toBe('-74.01');
  });

  it('works without a bias', async () => {
    await worker.fetch(req('/v1/search?text=library'), makeEnv());
    const { url } = upstreamCall();
    expect(url.searchParams.has('focus.point.lat')).toBe(false);
    expect(url.searchParams.has('focus.point.lon')).toBe(false);
  });

  it('forwards only allow-listed params; a client api_key or extra param is dropped', async () => {
    await worker.fetch(
      req(
        '/v1/autocomplete?text=cafe&api_key=attacker&boundary.country=CA&focus.point.lat=1.234567&sources=osm&layers=address',
      ),
      makeEnv(),
    );
    const { url } = upstreamCall();
    expect(url.searchParams.getAll('api_key')).toEqual([KEY]);
    expect(url.searchParams.getAll('boundary.country')).toEqual(['US']);
    expect([...url.searchParams.keys()].sort()).toEqual(['api_key', 'boundary.country', 'text']);
  });

  it('reverse sends point.lat/point.lon capped at 4 decimals (about 11 m)', async () => {
    await worker.fetch(req('/v1/reverse?lat=37.774929&lon=-122.419416'), makeEnv());
    const { url } = upstreamCall();
    expect(url.pathname).toBe('/geocoding/v1/reverse');
    expect(url.searchParams.get('point.lat')).toBe('37.7749');
    expect(url.searchParams.get('point.lon')).toBe('-122.4194');
    expect(url.searchParams.get('boundary.country')).toBe('US');
  });

  it('rejects text over the limit with 400 and no upstream call', async () => {
    const long = 'a'.repeat(MAX_TEXT_LENGTH + 1);
    const res = await worker.fetch(req(`/v1/autocomplete?text=${long}`), makeEnv());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'text_too_long' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts text exactly at the limit', async () => {
    const res = await worker.fetch(
      req(`/v1/autocomplete?text=${'a'.repeat(MAX_TEXT_LENGTH)}`),
      makeEnv(),
    );
    expect(res.status).toBe(200);
  });

  it('rejects missing text, half a bias, and out-of-range or non-numeric coordinates', async () => {
    const bad = [
      '/v1/autocomplete',
      '/v1/autocomplete?text=%20%20',
      '/v1/search?text=x&lat=37.7',
      '/v1/search?text=x&lon=-122.4',
      '/v1/search?text=x&lat=91&lon=0',
      '/v1/search?text=x&lat=0&lon=181',
      '/v1/search?text=x&lat=abc&lon=1',
      '/v1/search?text=x&lat=Infinity&lon=1',
      '/v1/reverse',
      '/v1/reverse?lat=37.7',
      '/v1/reverse?lat=&lon=',
    ];
    for (const path of bad) {
      const res = await worker.fetch(req(path), makeEnv());
      expect(res.status, path).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('omits api_key when UPSTREAM_API_KEY is unset (self-hosted Pelias)', async () => {
    await worker.fetch(req('/v1/search?text=x'), makeEnv({ UPSTREAM_API_KEY: '' }));
    const { url } = upstreamCall();
    expect(url.searchParams.has('api_key')).toBe(false);
  });

  it('uses GEOCODING_URL when set', async () => {
    await worker.fetch(
      req('/v1/reverse?lat=1&lon=2'),
      makeEnv({ GEOCODING_URL: 'https://pelias.example/v1/' }),
    );
    const { url } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://pelias.example/v1/reverse');
  });
});

describe('route', () => {
  it('passes the Valhalla body and response through', async () => {
    const res = await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(VALHALLA_OK);

    const { url, init } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://valhalla.example/route/v1');
    expect([...url.searchParams.entries()]).toEqual([['api_key', KEY]]);
    expect(init.method).toBe('POST');
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent).toEqual({
      locations: [
        { lat: 37.774929, lon: -122.419416, type: 'break' },
        { lat: 37.804363, lon: -122.271111, type: 'break' },
      ],
      costing: 'auto',
      directions_options: { units: 'miles' },
      alternates: 2,
      exclude_locations: [{ lat: 37.78, lon: -122.41 }],
      id: 'r1',
    });
  });

  it('keeps route endpoints at full precision (only the search bias is rounded)', async () => {
    await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv(),
    );
    const sent = JSON.parse(String(upstreamCall().init.body)) as typeof ROUTE_BODY;
    expect(sent.locations[0]?.lat).toBe(37.774929);
  });

  it('drops unknown top-level keys and waypoint fields such as name', async () => {
    const body = {
      ...ROUTE_BODY,
      device_id: 'abc',
      locations: ROUTE_BODY.locations.map((l) => ({ ...l, street: 'Main St', name: 'Home' })),
    };
    await worker.fetch(req('/v1/route', { method: 'POST', body: JSON.stringify(body) }), makeEnv());
    const sent = JSON.parse(String(upstreamCall().init.body)) as Record<string, unknown>;
    expect(sent).not.toHaveProperty('device_id');
    expect(JSON.stringify(sent)).not.toContain('Main St');
    expect(JSON.stringify(sent)).not.toContain('Home');
  });

  /** Forwards a route body and returns what reached the upstream. */
  async function forwarded(body: unknown): Promise<Record<string, unknown>> {
    fetchMock.mockClear();
    const res = await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(body) }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    return JSON.parse(String(upstreamCall().init.body)) as Record<string, unknown>;
  }

  it('forwards everything the app sends, unchanged', async () => {
    // What @sightroute/core's buildValhallaRequest makes for a Privacy reroute with a heading.
    const app = {
      locations: [
        { lat: 37.774929, lon: -122.419416, type: 'break', heading: 272, heading_tolerance: 60 },
        { lat: 37.791, lon: -122.33, type: 'via' },
        { lat: 37.804363, lon: -122.271111, type: 'break' },
      ],
      costing: 'auto',
      units: 'kilometers',
      language: 'en-US',
      directions_options: { units: 'kilometers', language: 'en-US' },
      id: 'sightroute',
      alternates: 2,
      exclude_locations: [{ lat: 37.78, lon: -122.41 }],
    };
    expect(await forwarded(app)).toEqual(app);
  });

  it('drops date_time, which the app never sends', async () => {
    const sent = await forwarded({
      ...ROUTE_BODY,
      date_time: { type: 1, value: '2026-12-18T08:00' },
    });
    expect(sent).not.toHaveProperty('date_time');
  });

  it('keeps only the road-avoid costing options the app sends, as numbers from 0 to 1', async () => {
    const sent = await forwarded({
      ...ROUTE_BODY,
      costing_options: {
        auto: { use_tolls: 0, use_highways: 0.5, use_ferry: 0, device_id: 'abc', top_speed: 90 },
        truck: { use_tolls: 0 },
      },
    });
    expect(sent.costing_options).toEqual({
      auto: { use_tolls: 0, use_highways: 0.5, use_ferry: 0 },
    });

    for (const costing_options of [
      { auto: { use_tolls: '0', use_highways: -1, use_ferry: 2, extra: 0 } },
      { auto: { use_tolls: Number.NaN } },
      { auto: [0] },
      { truck: { use_tolls: 0 } },
      'tolls',
      [{ auto: { use_tolls: 0 } }],
    ]) {
      const dropped = await forwarded({ ...ROUTE_BODY, costing_options });
      expect(dropped, JSON.stringify(costing_options)).not.toHaveProperty('costing_options');
    }
  });

  it('keeps id only when it is a short plain string', async () => {
    expect((await forwarded({ ...ROUTE_BODY, id: 'sightroute' })).id).toBe('sightroute');
    expect((await forwarded({ ...ROUTE_BODY, id: 'route_1-b' })).id).toBe('route_1-b');
    for (const id of [42, { user: 'me' }, ['a'], '', 'x'.repeat(65), 'me@example.com', 'a b']) {
      expect(await forwarded({ ...ROUTE_BODY, id }), JSON.stringify(id)).not.toHaveProperty('id');
    }
  });

  it('rebuilds directions_options from its units and language only', async () => {
    const sent = await forwarded({
      ...ROUTE_BODY,
      directions_options: {
        units: 'miles',
        language: 'en-US',
        narrative: { nested: true },
        device_id: 'abc',
      },
    });
    expect(sent.directions_options).toEqual({ units: 'miles', language: 'en-US' });

    const bad = await forwarded({
      ...ROUTE_BODY,
      directions_options: { units: 'furlongs', language: { evil: 1 } },
    });
    expect(bad).not.toHaveProperty('directions_options');
    for (const value of ['miles', ['miles'], null, 7]) {
      const sent2 = await forwarded({ ...ROUTE_BODY, directions_options: value });
      expect(sent2, JSON.stringify(value)).not.toHaveProperty('directions_options');
    }
    const lang = await forwarded({
      ...ROUTE_BODY,
      directions_options: { language: 'en-US; drop table' },
    });
    expect(lang).not.toHaveProperty('directions_options');
  });

  it('uses ROUTE_URL when set', async () => {
    await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv({ ROUTE_URL: 'https://valhalla.example/route', UPSTREAM_API_KEY: '' }),
    );
    const { url } = upstreamCall();
    expect(url.toString()).toBe('https://valhalla.example/route');
  });

  it('honours a path prefix on UPSTREAM_BASE', async () => {
    await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv({ UPSTREAM_BASE: 'https://maps.example/valhalla/' }),
    );
    expect(upstreamCall().url.pathname).toBe('/valhalla/route/v1');
  });

  it('rejects an oversized body with 413 (by bytes read, even without content-length)', async () => {
    const padding = 'x'.repeat(MAX_BODY_BYTES);
    const body = JSON.stringify({ ...ROUTE_BODY, pad: padding });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    });
    const res = await worker.fetch(
      new Request(`${ORIGIN}/v1/route`, {
        method: 'POST',
        body: stream,
        headers: { 'X-Sightroute-Client': TOKEN },
        duplex: 'half',
      } as RequestInit),
      makeEnv(),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'body_too_large' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an oversized body declared by content-length', async () => {
    const res = await worker.fetch(
      req('/v1/route', {
        method: 'POST',
        body: 'x'.repeat(MAX_BODY_BYTES + 1),
        headers: { 'content-length': String(MAX_BODY_BYTES + 1) },
      }),
      makeEnv(),
    );
    expect(res.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`rejects more than ${MAX_EXCLUDE_LOCATIONS} exclude_locations`, async () => {
    const many = Array.from({ length: MAX_EXCLUDE_LOCATIONS + 1 }, (_, i) => ({
      lat: 37 + i / 1000,
      lon: -122,
    }));
    const res = await worker.fetch(
      req('/v1/route', {
        method: 'POST',
        body: JSON.stringify({ ...ROUTE_BODY, exclude_locations: many }),
      }),
      makeEnv(),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'too_many_exclusions' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`accepts exactly ${MAX_EXCLUDE_LOCATIONS} exclude_locations`, async () => {
    const many = Array.from({ length: MAX_EXCLUDE_LOCATIONS }, () => ({ lat: 37, lon: -122 }));
    const res = await worker.fetch(
      req('/v1/route', {
        method: 'POST',
        body: JSON.stringify({ ...ROUTE_BODY, exclude_locations: many }),
      }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
  });

  it('rejects malformed JSON and invalid locations with 400', async () => {
    const bodies = [
      'not json',
      '[]',
      'null',
      JSON.stringify({ costing: 'auto' }),
      JSON.stringify({ ...ROUTE_BODY, locations: [{ lat: 1, lon: 2 }] }),
      JSON.stringify({ ...ROUTE_BODY, locations: [{ lat: 1 }, { lat: 2, lon: 3 }] }),
      JSON.stringify({
        ...ROUTE_BODY,
        locations: [
          { lat: 95, lon: 0 },
          { lat: 2, lon: 3 },
        ],
      }),
      JSON.stringify({ ...ROUTE_BODY, exclude_locations: 'nope' }),
      JSON.stringify({ ...ROUTE_BODY, exclude_locations: [{ lat: 'x', lon: 1 }] }),
    ];
    for (const body of bodies) {
      const res = await worker.fetch(req('/v1/route', { method: 'POST', body }), makeEnv());
      expect(res.status, body.slice(0, 80)).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('route limits (US only, bounded trip length)', () => {
  function route(locations: unknown[], exclude?: unknown[]): Request {
    const body = { ...ROUTE_BODY, locations, exclude_locations: exclude ?? [] };
    return req('/v1/route', { method: 'POST', body: JSON.stringify(body) });
  }
  const SF = { lat: 37.7749, lon: -122.4194 };
  const OAKLAND = { lat: 37.8044, lon: -122.2712 };

  it('accepts trips in the contiguous US, Alaska, Hawaii and Puerto Rico', async () => {
    const trips = [
      [SF, OAKLAND],
      // Long but real drives: New York to Miami, Seattle to Miami, Key West to Bellingham.
      [
        { lat: 40.7128, lon: -74.006 },
        { lat: 25.7617, lon: -80.1918 },
      ],
      [
        { lat: 47.6062, lon: -122.3321 },
        { lat: 25.7617, lon: -80.1918 },
      ],
      [
        { lat: 24.5551, lon: -81.78 },
        { lat: 48.7519, lon: -122.4787 },
      ],
      // Anchorage to Fairbanks, Honolulu to Kailua, San Juan to Ponce.
      [
        { lat: 61.2181, lon: -149.9003 },
        { lat: 64.8378, lon: -147.7164 },
      ],
      [
        { lat: 21.3069, lon: -157.8583 },
        { lat: 21.4022, lon: -157.7394 },
      ],
      [
        { lat: 18.4655, lon: -66.1057 },
        { lat: 18.0111, lon: -66.6141 },
      ],
      // The start, 3 stops and the destination.
      [SF, OAKLAND, SF, OAKLAND, SF],
    ];
    for (const locations of trips) {
      const res = await worker.fetch(route(locations, [OAKLAND]), makeEnv());
      expect(res.status, JSON.stringify(locations)).toBe(200);
    }
    expect(fetchMock).toHaveBeenCalledTimes(trips.length);
  });

  it('refuses a location or avoid point outside the US', async () => {
    const LONDON = { lat: 51.5074, lon: -0.1278 };
    const ATLANTIC = { lat: 43.65, lon: -49.38 };
    const cases = [
      route([SF, LONDON]),
      route([LONDON, SF]),
      route([SF, OAKLAND], [LONDON]),
      route([SF, OAKLAND], [OAKLAND, { lat: 0, lon: 0 }]),
      route([SF, ATLANTIC]),
    ];
    for (const r of cases) {
      const res = await worker.fetch(r, makeEnv());
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_coordinates' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`refuses a trip over ${MAX_TRIP_KM} km in straight lines between neighbouring locations`, async () => {
    const LA = { lat: 34.0522, lon: -118.2437 };
    const NYC = { lat: 40.7128, lon: -74.006 };
    // Los Angeles and New York, back and forth: about 15,700 km.
    const zigzag = await worker.fetch(route([LA, NYC, LA, NYC, LA]), makeEnv());
    expect(zigzag.status).toBe(400);
    expect(await zigzag.json()).toEqual({ error: 'trip_too_long' });
    // Two legs of one coast-to-coast trip are already over.
    const twice = await worker.fetch(route([LA, NYC, LA]), makeEnv());
    expect(twice.status).toBe(400);
    // Anchorage to Miami.
    const far = await worker.fetch(
      route([
        { lat: 61.2181, lon: -149.9003 },
        { lat: 25.7617, lon: -80.1918 },
      ]),
      makeEnv(),
    );
    expect(await far.json()).toEqual({ error: 'trip_too_long' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('upstream failures', () => {
  it('returns 502 {error:"upstream_unavailable"} when fetch throws', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network down'));
    const res = await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv(),
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('returns 502 on upstream 5xx without echoing the upstream body', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(`boom at https://valhalla.example/route/v1?api_key=${KEY}`, { status: 503 }),
    );
    const res = await worker.fetch(req('/v1/search?text=x'), makeEnv());
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toBe(JSON.stringify({ error: 'upstream_unavailable' }));
    expect(text).not.toContain(KEY);
  });

  it('returns 502 when the upstream rejects our key or quota (401/403/429)', async () => {
    for (const status of [401, 403, 429]) {
      fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'nope' }, status));
      const res = await worker.fetch(req('/v1/search?text=x'), makeEnv());
      expect(res.status, String(status)).toBe(502);
    }
  });

  it('returns 502 on an upstream 404 (misconfigured upstream URL), not upstream_rejected', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error_code: 442 }, 404));
    const res = await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv(),
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
  });

  it('returns 502 on an upstream redirect', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://elsewhere.example' } }),
    );
    const res = await worker.fetch(req('/v1/search?text=x'), makeEnv());
    expect(res.status).toBe(502);
  });

  it('maps an upstream 400 to 400 upstream_rejected with the Valhalla error_code', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { error_code: 442, error: 'No path could be found for input', status_code: 400 },
        400,
      ),
    );
    const res = await worker.fetch(
      req('/v1/route', { method: 'POST', body: JSON.stringify(ROUTE_BODY) }),
      makeEnv(),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'upstream_rejected', code: 442 });
  });

  it('maps an upstream 400 with a non-JSON body to upstream_rejected without a code', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad', { status: 400 }));
    const res = await worker.fetch(req('/v1/search?text=x'), makeEnv());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'upstream_rejected' });
  });
});

describe('rate limit', () => {
  it('returns 429 when the limiter says no, without calling upstream', async () => {
    const env = makeEnv();
    env.RL.limit.mockResolvedValueOnce({ success: false });
    const res = await worker.fetch(clientReq('/v1/search?text=x'), env);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'rate_limited' });
    expect(res.headers.get('retry-after')).toBe('60');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keys the limiter on a pseudonymous hash of the client IP, not the raw IP', async () => {
    const env = makeEnv();
    await worker.fetch(clientReq('/v1/search?text=x'), env);
    await worker.fetch(clientReq('/v1/search?text=y'), env);
    await worker.fetch(
      clientReq('/v1/search?text=z', { headers: { 'cf-connecting-ip': '198.51.100.9' } }),
      env,
    );
    const keys = env.RL.limit.mock.calls.map(([o]) => o.key);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    for (const key of keys) {
      expect(key).not.toContain('203.0.113.7');
      expect(key).not.toContain('198.51.100.9');
      expect(key).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it('fails closed (503) if the limiter itself throws', async () => {
    const env = makeEnv();
    env.RL.limit.mockRejectedValueOnce(new Error('limiter down'));
    const res = await worker.fetch(req('/v1/search?text=x'), env);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'rate_limiter_unavailable' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keys an IPv6 client on its /64, an IPv4 client on its full address', async () => {
    const keyOf = (ip: string): Promise<string> =>
      clientKey(new Request(ORIGIN, { headers: { 'cf-connecting-ip': ip } }));
    // One /64, written compressed and expanded, with different interface ids.
    const same = await Promise.all([
      keyOf('2001:db8:85a3:1::1'),
      keyOf('2001:0db8:85a3:0001:ffff:0000:0000:0042'),
      keyOf('2001:DB8:85A3:1:abcd::'),
      keyOf('2001:db8:85a3:1:1:2:3:4'),
    ]);
    expect(new Set(same).size).toBe(1);
    // Another /64 next door, and IPv4 addresses next to each other, all differ.
    const differ = await Promise.all([
      keyOf('2001:db8:85a3:1::1'),
      keyOf('2001:db8:85a3:2::1'),
      keyOf('203.0.113.7'),
      keyOf('203.0.113.8'),
    ]);
    expect(new Set(differ).size).toBe(4);
  });

  it('reads the /64 of compressed, expanded and mapped IPv6 addresses', () => {
    expect(ipv6Prefix64('2001:db8::1')).toBe('2001:db8:0:0');
    expect(ipv6Prefix64('2001:0db8:0000:0042:0000:8a2e:0370:7334')).toBe('2001:db8:0:42');
    expect(ipv6Prefix64('::1')).toBe('0:0:0:0');
    expect(ipv6Prefix64('::ffff:192.0.2.1')).toBe('0:0:0:0');
    expect(ipv6Prefix64('fe80::1%eth0')).toBe('fe80:0:0:0');
    expect(ipv6Prefix64('1:2:3:4:5:6:7::')).toBe('1:2:3:4');
    expect(ipv6Prefix64('203.0.113.7')).toBeNull();
    expect(ipv6Prefix64('1::2::3')).toBeNull();
    expect(ipv6Prefix64('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(ipv6Prefix64('12345::')).toBeNull();
    expect(clientNetwork('203.0.113.7')).toBe('203.0.113.7');
    expect(clientNetwork('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
  });
});

describe('costly limit (routes, speed limits)', () => {
  const ROUTE = JSON.stringify(ROUTE_BODY);
  const TRACE = JSON.stringify({
    points: [
      { lat: 38.5, lon: -121.5 },
      { lat: 38.501, lon: -121.5 },
    ],
  });

  it('counts routes and speed limits, each under its own key, and nothing else', async () => {
    const env = makeEnv({ PROVIDER: 'geoapify' } as Partial<Env>);
    fetchMock.mockImplementation(async () => new Response('down', { status: 503 }));
    await worker.fetch(clientReq('/v1/route', { method: 'POST', body: ROUTE }), env);
    await worker.fetch(clientReq('/v1/route', { method: 'POST', body: ROUTE }), env);
    await worker.fetch(clientReq('/v1/speedlimit', { method: 'POST', body: TRACE }), env);
    await worker.fetch(clientReq('/v1/search?text=x'), env);
    await worker.fetch(clientReq('/v1/reverse?lat=37.7&lon=-122.4'), env);
    const keys = env.RL_COSTLY.limit.mock.calls.map(([o]) => o.key);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
    // Every request still counts against the general limit, under another key.
    const general = env.RL.limit.mock.calls.map(([o]) => o.key);
    expect(general).toHaveLength(5);
    expect(general).not.toContain(keys[0]);
    expect(general).not.toContain(keys[2]);
  });

  it('answers 429 when the costly limit says no, without calling upstream', async () => {
    for (const [path, body] of [
      ['/v1/route', ROUTE],
      ['/v1/speedlimit', TRACE],
    ] as const) {
      const env = makeEnv({ PROVIDER: 'geoapify' } as Partial<Env>);
      env.RL_COSTLY.limit.mockResolvedValueOnce({ success: false });
      const res = await worker.fetch(req(path, { method: 'POST', body }), env);
      expect(res.status, path).toBe(429);
      expect(await res.json()).toEqual({ error: 'rate_limited' });
      expect(res.headers.get('retry-after')).toBe('60');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed (503) when the costly limiter throws or is not bound', async () => {
    const throwing = makeEnv();
    throwing.RL_COSTLY.limit.mockRejectedValueOnce(new Error('limiter down'));
    const unbound = makeEnv({ RL_COSTLY: undefined } as unknown as Partial<Env>);
    for (const env of [throwing, unbound]) {
      const res = await worker.fetch(req('/v1/route', { method: 'POST', body: ROUTE }), env);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: 'rate_limiter_unavailable' });
    }
    // Search does not need it.
    expect((await worker.fetch(req('/v1/search?text=x'), unbound)).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
