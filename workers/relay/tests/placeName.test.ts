/**
 * `GET /v1/placename`: places whose name matches the search text, near the user, through
 * Geoapify's Places API `name` filter. The app calls it only when a search found no businesses.
 *
 * Also pins the upstream URLs of every request 0.2.1 and 0.3.0 apps make, so adding this endpoint
 * (or anything later) can't change what an installed app sends to Geoapify.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePeliasFeatures } from '../../../packages/core/src/index';
import { GEOAPIFY_NAME_CATEGORIES, PLACES_LIMIT, PLACE_NAME_RADIUS_METERS } from '../src/geoapify';
import worker, { type Env } from '../src/index';
import { MAX_TEXT_LENGTH } from '../src/sanitize';
import autocompleteFixture from './fixtures/geoapify-autocomplete.json';
import placesFixture from './fixtures/geoapify-places.json';
import reverseFixture from './fixtures/geoapify-reverse.json';

const TOKEN = 'test-app-token';
const KEY = 'secret-geoapify-key';
const ORIGIN = 'https://relay.example';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: 'https://api.geoapify.com',
    UPSTREAM_API_KEY: KEY,
    APP_TOKEN: TOKEN,
    RL: { limit: async () => ({ success: true }) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
    ...overrides,
  } as Env;
}

function req(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('X-Sightroute-Client', TOKEN);
  return new Request(`${ORIGIN}${path}`, { ...init, headers });
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
let fetchMock: FetchMock;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function upstreamUrl(i = 0): URL {
  const call = fetchMock.mock.calls[i];
  if (!call) throw new Error(`fetch was not called ${i + 1} time(s)`);
  const [input] = call;
  return new URL(input instanceof Request ? input.url : String(input));
}

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(placesFixture));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('place name search', () => {
  it('asks Places for business categories with the name, in a circle around the rounded point', async () => {
    const res = await worker.fetch(
      req(
        '/v1/placename?text=%20Rosa%27s%20Tacos%20&lat=37.774929&lon=-122.419416&apiKey=x&limit=500',
      ),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const url = upstreamUrl();
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v2/places');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      categories: GEOAPIFY_NAME_CATEGORIES,
      name: "Rosa's Tacos",
      filter: `circle:-122.42,37.77,${PLACE_NAME_RADIUS_METERS}`,
      bias: 'proximity:-122.42,37.77',
      limit: String(PLACES_LIMIT),
      lang: 'en',
      apiKey: KEY,
    });
    expect(url.toString()).not.toContain('774929');
    // Businesses and other named places people search for, never roads, land or boundaries.
    expect(GEOAPIFY_NAME_CATEGORIES.split(',')).toEqual(
      expect.arrayContaining(['commercial', 'catering', 'service', 'office', 'healthcare']),
    );
    expect(GEOAPIFY_NAME_CATEGORIES).not.toMatch(/highway|natural|administrative|building/);
  });

  it('returns US places as Pelias-like features, with the most specific Geoapify category', async () => {
    const res = await worker.fetch(
      req('/v1/placename?text=shell&lat=37.77&lon=-122.42'),
      makeEnv(),
    );
    const body = (await res.json()) as { features: Array<{ properties: Record<string, unknown> }> };
    for (const f of body.features) {
      expect(Object.keys(f.properties).sort()).toEqual(['category', 'gid', 'label', 'name']);
    }
    const places = parsePeliasFeatures(body);
    expect(places.map((p) => [p.name, p.category])).toEqual([
      ['Shell', 'service.vehicle.fuel'],
      ['500 Valencia Street', 'service.vehicle.fuel'],
    ]);
  });

  it('passes lang=es on, and nothing else', async () => {
    await worker.fetch(req('/v1/placename?text=cafe&lat=37.77&lon=-122.42'), makeEnv());
    await worker.fetch(req('/v1/placename?text=cafe&lat=37.77&lon=-122.42&lang=es'), makeEnv());
    await worker.fetch(req('/v1/placename?text=cafe&lat=37.77&lon=-122.42&lang=fr'), makeEnv());
    expect(upstreamUrl(1).toString().replace('lang=es', 'lang=en')).toBe(upstreamUrl(0).toString());
    expect(upstreamUrl(2).toString()).toBe(upstreamUrl(0).toString());
  });

  it('refuses missing text or a missing point without calling Geoapify', async () => {
    const cases: Array<[string, string]> = [
      ['/v1/placename?lat=37.77&lon=-122.42', 'missing_text'],
      ['/v1/placename?text=%20&lat=37.77&lon=-122.42', 'missing_text'],
      [`/v1/placename?text=${'a'.repeat(MAX_TEXT_LENGTH + 1)}&lat=1&lon=2`, 'text_too_long'],
      ['/v1/placename?text=cafe', 'invalid_coordinates'],
      ['/v1/placename?text=cafe&lat=37.77', 'invalid_coordinates'],
      ['/v1/placename?text=cafe&lat=91&lon=0', 'invalid_coordinates'],
      // On Earth but outside the US: London, the North Pole.
      ['/v1/placename?text=cafe&lat=51.51&lon=-0.13', 'invalid_coordinates'],
      ['/v1/placename?text=cafe&lat=89.99&lon=10', 'invalid_coordinates'],
    ];
    for (const [path, error] of cases) {
      const res = await worker.fetch(req(path), makeEnv());
      expect(res.status, path).toBe(400);
      expect(await res.json(), path).toEqual({ error });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('needs the app token and GET, counts against the rate limit, and is Geoapify only', async () => {
    const path = '/v1/placename?text=cafe&lat=37.77&lon=-122.42';
    expect((await worker.fetch(new Request(`${ORIGIN}${path}`), makeEnv())).status).toBe(401);
    const limited = await worker.fetch(
      req(path),
      makeEnv({ RL: { limit: async () => ({ success: false }) } } as Partial<Env>),
    );
    expect(limited.status).toBe(429);
    expect((await worker.fetch(req(path, { method: 'POST' }), makeEnv())).status).toBe(405);
    expect((await worker.fetch(req(path), makeEnv({ PROVIDER: 'valhalla' }))).status).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps Geoapify failures to 502 or upstream_rejected, never echoing the key', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: KEY }, 500));
    const down = await worker.fetch(req('/v1/placename?text=x&lat=37.77&lon=-122.42'), makeEnv());
    expect(down.status).toBe(502);
    expect(await down.text()).not.toContain(KEY);
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: KEY }, 400));
    const rejected = await worker.fetch(
      req('/v1/placename?text=x&lat=37.77&lon=-122.42'),
      makeEnv(),
    );
    expect(await rejected.json()).toEqual({ error: 'upstream_rejected' });
  });
});

describe('requests from released apps (0.2.1 and 0.3.0)', () => {
  /** Every GET those apps make, and the exact Geoapify URL it has always produced. */
  const EXPECTED: Array<[string, string]> = [
    [
      '/v1/autocomplete?text=blue%20bottle&lat=37.77&lon=-122.42',
      'https://api.geoapify.com/v1/geocode/autocomplete?text=blue+bottle&bias=proximity%3A-122.42%2C37.77&filter=countrycode%3Aus&lang=en&limit=10&format=geojson&apiKey=secret-geoapify-key',
    ],
    [
      '/v1/search?text=blue%20bottle&lat=37.77&lon=-122.42',
      'https://api.geoapify.com/v1/geocode/search?text=blue+bottle&bias=proximity%3A-122.42%2C37.77&filter=countrycode%3Aus&lang=en&limit=10&format=geojson&apiKey=secret-geoapify-key',
    ],
    [
      '/v1/search?text=library',
      'https://api.geoapify.com/v1/geocode/search?text=library&filter=countrycode%3Aus&lang=en&limit=10&format=geojson&apiKey=secret-geoapify-key',
    ],
    [
      '/v1/reverse?lat=42.3653&lon=-71.0527',
      'https://api.geoapify.com/v1/geocode/reverse?lat=42.3653&lon=-71.0527&countrycodes=us&lang=en&limit=1&format=geojson&apiKey=secret-geoapify-key',
    ],
    [
      '/v1/places?category=coffee&lat=37.77&lon=-122.42',
      'https://api.geoapify.com/v2/places?categories=catering.cafe&filter=circle%3A-122.42%2C37.77%2C10000&bias=proximity%3A-122.42%2C37.77&limit=20&lang=en&apiKey=secret-geoapify-key',
    ],
  ];

  it('produces byte for byte the same upstream URLs as before', async () => {
    const fixtures = [
      autocompleteFixture,
      autocompleteFixture,
      autocompleteFixture,
      reverseFixture,
    ];
    for (const [i, [path]] of EXPECTED.entries()) {
      fetchMock.mockResolvedValueOnce(jsonResponse(fixtures[i] ?? placesFixture));
      expect((await worker.fetch(req(path), makeEnv())).status, path).toBe(200);
    }
    EXPECTED.forEach(([path, url], i) => expect(upstreamUrl(i).toString(), path).toBe(url));
    expect(fetchMock).toHaveBeenCalledTimes(EXPECTED.length);
  });

  it('makes exactly one upstream call per request: search never adds a name search of its own', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ type: 'FeatureCollection', features: [] }),
    );
    await worker.fetch(req('/v1/search?text=rosas%20tacos&lat=37.77&lon=-122.42'), makeEnv());
    await worker.fetch(req('/v1/autocomplete?text=rosas%20tacos&lat=37.77&lon=-122.42'), makeEnv());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
