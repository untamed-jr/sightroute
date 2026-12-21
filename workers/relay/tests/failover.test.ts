/**
 * The overflow switch-over: when Geoapify is out of credits or down, search goes to LocationIQ
 * and routing to openrouteservice (HeiGIT), and the relay stops asking Geoapify for a while.
 *
 * The backup fixtures follow the documented answers: LocationIQ's OpenAPI 3.0 spec 1.5.1
 * (docs.locationiq.com/openapi.yaml, Dec 2026) examples for autocomplete, search and reverse, and
 * openrouteservice's GeoJSON directions result (giscience.github.io/openrouteservice, v9/v10
 * "Requests and Return Types", "Instruction Types"). Answers are run through core's real parsers,
 * so these tests prove the app <-> relay contract also holds on the backups.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isValhallaNoRouteCode,
  parsePeliasFeatures,
  parseValhallaResponse,
} from '../../../packages/core/src/index';
import {
  COOL_OFF_MS,
  LOCATIONIQ_PER_MINUTE,
  LOCATIONIQ_PER_SECOND,
  nextMidnightUtc,
  ORS_PER_MINUTE,
  resetFailoverState,
} from '../src/failover';
import worker, { type Env } from '../src/index';
import { PLACENAME_TIMEOUT_MS, UPSTREAM_TIMEOUT_MS, upstreamFailure } from '../src/upstream';
import {
  AVOID_SQUARE_METERS,
  ORS_MAX_AVOID_DISTANCE_METERS,
  ORS_ROUTE_URL,
  orsManeuverType,
} from '../src/ors';
import geoapifyAutocomplete from './fixtures/geoapify-autocomplete.json';
import mapMatching from './fixtures/geoapify-mapmatching.json';
import geoapifyRoute from './fixtures/geoapify-route.json';
import liqAutocomplete from './fixtures/locationiq-autocomplete.json';
import liqReverse from './fixtures/locationiq-reverse.json';
import liqSearch from './fixtures/locationiq-search.json';
import orsRoute from './fixtures/ors-route.json';
import orsTwoLegs from './fixtures/ors-route-two-legs.json';

const TOKEN = 'test-app-token';
const GEOAPIFY_KEY = 'secret-geoapify-key';
const LIQ_KEY = 'pk.secret-locationiq-key';
const ORS_KEY = 'secret-ors-key';
const ORIGIN = 'https://relay.example';
const NOON = Date.parse('2026-12-21T12:00:00Z');

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: 'https://api.geoapify.com',
    UPSTREAM_API_KEY: GEOAPIFY_KEY,
    LOCATIONIQ_API_KEY: LIQ_KEY,
    ORS_API_KEY: ORS_KEY,
    APP_TOKEN: TOKEN,
    RL: { limit: async () => ({ success: true }) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
    ...overrides,
  } as Env;
}

const NO_BACKUPS = { LOCATIONIQ_API_KEY: undefined, ORS_API_KEY: undefined };

function req(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('X-Sightroute-Client', TOKEN);
  return new Request(`${ORIGIN}${path}`, { ...init, headers });
}

/** A Privacy reroute as core's `buildValhallaRequest` makes it, in miles. */
const ROUTE_BODY = {
  locations: [
    { lat: 37.785, lon: -122.40571, type: 'break', heading: 40, heading_tolerance: 60 },
    { lat: 37.7896, lon: -122.40418, type: 'break' },
  ],
  costing: 'auto',
  units: 'miles',
  language: 'en-US',
  directions_options: { units: 'miles', language: 'en-US' },
  id: 'sightroute',
  exclude_locations: [
    { lat: 37.786123456, lon: -122.404987654 },
    { lat: 37.7881, lon: -122.4059 },
    { lat: 37.7881, lon: -122.405900001 },
  ],
  costing_options: { auto: { use_tolls: 0, use_ferry: 0 } },
};

function route(body: unknown = ROUTE_BODY): Request {
  return req('/v1/route', { method: 'POST', body: JSON.stringify(body) });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;
interface Upstreams {
  geoapify: Handler;
  locationiq: Handler;
  ors: Handler;
}

let upstreams: Upstreams;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

function calls(host?: 'geoapify' | 'locationiq' | 'ors'): { url: URL; init: RequestInit }[] {
  return fetchMock.mock.calls
    .map(([input, init = {}]) => ({
      url: new URL(input instanceof Request ? input.url : String(input)),
      init,
    }))
    .filter(({ url }) => host === undefined || hostOf(url) === host);
}

function hostOf(url: URL): 'geoapify' | 'locationiq' | 'ors' | 'other' {
  if (url.hostname === 'api.geoapify.com') return 'geoapify';
  if (url.hostname.endsWith('locationiq.com')) return 'locationiq';
  if (url.hostname === 'api.heigit.org') return 'ors';
  return 'other';
}

/** Geoapify is out of credits: what it answers is unknown, so the tests use a 429 that says so. */
const QUOTA = (): Response => json({ statusCode: 429, message: 'Daily quota exceeded' }, 429);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOON);
  resetFailoverState();
  upstreams = {
    geoapify: () => QUOTA(),
    locationiq: (url) => {
      if (url.pathname === '/v1/reverse') return json(liqReverse);
      if (url.pathname === '/v1/autocomplete') return json(liqAutocomplete);
      return json(liqSearch);
    },
    ors: () => json(orsRoute),
  };
  fetchMock = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const host = hostOf(url);
    if (host === 'other') throw new Error(`unexpected host ${url.host}`);
    return upstreams[host](url, init);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('when Geoapify is healthy', () => {
  it('never calls a backup, and sends Geoapify exactly the URL it got without backup keys', async () => {
    upstreams.geoapify = (url) =>
      url.pathname === '/v1/routing' ? json(geoapifyRoute) : json(geoapifyAutocomplete);
    const paths = [
      '/v1/autocomplete?text=coffee&lat=37.7749&lon=-122.4194',
      '/v1/search?text=coffee&lang=es',
      '/v1/reverse?lat=37.77493&lon=-122.41942',
      '/v1/placename?text=blue%20bottle&lat=37.7749&lon=-122.4194',
      '/v1/places?category=gas&lat=37.7749&lon=-122.4194',
    ];
    for (const env of [makeEnv(), makeEnv(NO_BACKUPS)]) {
      for (const path of paths) expect((await worker.fetch(req(path), env)).status).toBe(200);
      expect((await worker.fetch(route(), env)).status).toBe(200);
    }
    const geoapify = calls('geoapify').map(({ url, init }) => [url.toString(), init.headers]);
    expect(geoapify).toHaveLength(12);
    expect(geoapify.slice(0, 6)).toEqual(geoapify.slice(6));
    expect(calls('locationiq')).toHaveLength(0);
    expect(calls('ors')).toHaveLength(0);
  });

  it('does not fail over when Geoapify rejects the request (bad input or no route)', async () => {
    upstreams.geoapify = () => json({ statusCode: 400, message: 'No path could be found' }, 400);
    const res = await worker.fetch(route(), makeEnv());
    expect(res.status).toBe(400);
    expect(calls('ors')).toHaveLength(0);
    expect((await worker.fetch(req('/v1/search?text=x'), makeEnv())).status).toBe(400);
    expect(calls('locationiq')).toHaveLength(0);
    expect(calls('geoapify')).toHaveLength(2);
  });
});

describe('without backup keys', () => {
  it('answers 502 as before and keeps asking Geoapify on every request', async () => {
    const env = makeEnv(NO_BACKUPS);
    for (let i = 0; i < 3; i++) {
      expect((await worker.fetch(route(), env)).status).toBe(502);
      expect((await worker.fetch(req('/v1/search?text=x'), env)).status).toBe(502);
    }
    expect(calls('geoapify')).toHaveLength(6);
    expect(calls()).toHaveLength(6);
  });

  it('fails over only the half that has a key', async () => {
    const env = makeEnv({ ORS_API_KEY: undefined });
    expect((await worker.fetch(route(), env)).status).toBe(502);
    expect((await worker.fetch(req('/v1/search?text=x'), env)).status).toBe(200);
    expect(calls('locationiq')).toHaveLength(1);
    // Geoapify now rests, but routing has no backup, so it keeps asking Geoapify.
    expect((await worker.fetch(route(), env)).status).toBe(502);
    expect(calls('geoapify')).toHaveLength(3);
    expect(calls('ors')).toHaveLength(0);
  });
});

describe('when to fail over, and remembering it', () => {
  it('rests Geoapify until midnight UTC after a quota answer', async () => {
    const env = makeEnv();
    expect((await worker.fetch(req('/v1/search?text=coffee'), env)).status).toBe(200);
    expect(calls('geoapify')).toHaveLength(1);
    expect(calls('locationiq')).toHaveLength(1);

    vi.setSystemTime(Date.parse('2026-12-21T23:59:59Z'));
    await worker.fetch(req('/v1/search?text=tea'), env);
    await worker.fetch(route(), env);
    expect(calls('geoapify')).toHaveLength(1);
    expect(calls('ors')).toHaveLength(1);

    vi.setSystemTime(Date.parse('2026-12-22T00:00:00Z'));
    upstreams.geoapify = () => json(geoapifyAutocomplete);
    await worker.fetch(req('/v1/search?text=juice'), env);
    expect(calls('geoapify')).toHaveLength(2);
    expect(calls('locationiq')).toHaveLength(2);
  });

  it.each([401, 402, 403])(
    'treats %i (key refused or out of credits) as a quota answer',
    async (s) => {
      upstreams.geoapify = () => json({ statusCode: s, message: 'Invalid apiKey' }, s);
      await worker.fetch(req('/v1/search?text=a'), makeEnv());
      vi.setSystemTime(NOON + 6 * 3600_000);
      await worker.fetch(req('/v1/search?text=b'), makeEnv());
      expect(calls('geoapify')).toHaveLength(1);
    },
  );

  it.each([
    ['a 5xx', () => json({ message: 'Internal Server Error' }, 503)],
    [
      'a timeout',
      () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
    ],
  ])('after %s, fails over this request and rests Geoapify for a minute only', async (_, h) => {
    upstreams.geoapify = h;
    const env = makeEnv();
    expect((await worker.fetch(req('/v1/search?text=a'), env)).status).toBe(200);
    expect(calls('locationiq')).toHaveLength(1);
    vi.setSystemTime(NOON + COOL_OFF_MS - 1);
    await worker.fetch(req('/v1/search?text=b'), env);
    expect(calls('geoapify')).toHaveLength(1);
    vi.setSystemTime(NOON + COOL_OFF_MS);
    await worker.fetch(req('/v1/search?text=c'), env);
    expect(calls('geoapify')).toHaveLength(2);
  });

  it.each([
    ['Daily quota exceeded', 'quota'],
    ['Not enough credits on your plan', 'quota'],
    ['Quota exceeded', 'quota'],
    ['Too Many Requests', 'rate'],
    ['You have exceeded your rate limit of 5 requests per second', 'rate'],
    ['Per-second quota exceeded', 'rate'],
    ['Request limit exceeded', 'rate'],
  ])('reads the message of a 429 "%s" as %s', (message, failure) => {
    const body = JSON.stringify({ statusCode: 429, error: 'Too Many Requests', message });
    expect(upstreamFailure(429, body)).toBe(failure);
  });

  it('reads a 429 with no JSON body by its whole text', () => {
    expect(upstreamFailure(429, 'Daily limit reached')).toBe('quota');
    expect(upstreamFailure(429, '<html>Too Many Requests</html>')).toBe('rate');
    expect(upstreamFailure(429, '')).toBe('rate');
  });

  it.each([
    'You have exceeded your rate limit of 5 requests per second',
    'Too many requests in this second, try again later',
    'Request limit exceeded',
  ])('treats a 429 saying "%s" as a burst limit, not a daily quota', async (message) => {
    upstreams.geoapify = () => json({ statusCode: 429, error: 'Too Many Requests', message }, 429);
    const env = makeEnv();
    await worker.fetch(req('/v1/search?text=a'), env);
    upstreams.geoapify = () => json(geoapifyAutocomplete);
    await worker.fetch(req('/v1/search?text=b'), env);
    expect(calls('geoapify')).toHaveLength(2);
    expect(calls('locationiq')).toHaveLength(1);
  });

  it('fails over a plain 429 (burst limit) for that request only, without resting Geoapify', async () => {
    upstreams.geoapify = () => json({ message: 'Too Many Requests' }, 429);
    const env = makeEnv();
    expect((await worker.fetch(req('/v1/search?text=a'), env)).status).toBe(200);
    expect((await worker.fetch(route(), env)).status).toBe(200);
    expect(calls('geoapify')).toHaveLength(2);
    expect(calls('locationiq')).toHaveLength(1);
    expect(calls('ors')).toHaveLength(1);
  });

  const TRACE = JSON.stringify({
    points: [
      { lat: 37.7749, lon: -122.4194 },
      { lat: 37.775, lon: -122.4193 },
    ],
  });
  const speedLimit = (): Request => req('/v1/speedlimit', { method: 'POST', body: TRACE });
  const PLACES = '/v1/places?category=gas&lat=40.75&lon=-73.99';

  it('lets only a quota answer from category search rest Geoapify', async () => {
    const env = makeEnv();
    // A 5xx on an endpoint with no backup: 502 as before, and routing keeps using Geoapify.
    upstreams.geoapify = (url) =>
      url.pathname === '/v1/routing' ? json(geoapifyRoute) : json({ message: 'Bad Gateway' }, 503);
    expect((await worker.fetch(req(PLACES), env)).status).toBe(502);
    expect((await worker.fetch(route(), env)).status).toBe(200);
    expect(calls('geoapify')).toHaveLength(2);
    expect(calls('ors')).toHaveLength(0);
    // A quota answer there does rest it.
    upstreams.geoapify = () => QUOTA();
    await worker.fetch(req(PLACES), env);
    await worker.fetch(route(), env);
    expect(calls('geoapify')).toHaveLength(3);
    expect(calls('ors')).toHaveLength(1);
  });

  it.each([
    [401, 'Invalid apiKey'],
    [403, 'Forbidden'],
    [429, 'Quota exceeded'],
    [503, 'Bad Gateway'],
  ])('never rests Geoapify for a speed-limit %i', async (status, message) => {
    const env = makeEnv();
    upstreams.geoapify = (url) => {
      if (url.pathname === '/v1/routing') return json(geoapifyRoute);
      if (url.pathname === '/v1/mapmatching') return json({ message }, status);
      return json(geoapifyAutocomplete);
    };
    expect((await worker.fetch(speedLimit(), env)).status).toBe(502);
    expect((await worker.fetch(route(), env)).status).toBe(200);
    expect((await worker.fetch(req('/v1/search?text=x'), env)).status).toBe(200);
    expect(calls('geoapify')).toHaveLength(3);
    expect(calls('ors')).toHaveLength(0);
    expect(calls('locationiq')).toHaveLength(0);
  });

  it('keeps speed limits and routing on Geoapify after a place-name search times out', async () => {
    // What the smoke test met: the name search hit the 10 s timeout, LocationIQ answered it, and
    // the next speed-limit lookup was 502 without asking (Geoapify resting for a minute).
    const env = makeEnv();
    upstreams.geoapify = (url, init) => {
      if (url.pathname === '/v2/places') {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      }
      if (url.pathname === '/v1/mapmatching') return json(mapMatching);
      if (url.pathname === '/v1/routing') return json(geoapifyRoute);
      return init.method === 'POST' ? json({}) : json(geoapifyAutocomplete);
    };
    const placeName = '/v1/placename?text=Safeway&lat=37.77&lon=-122.42';
    expect((await worker.fetch(req(placeName), env)).status).toBe(200);
    expect(calls('locationiq')).toHaveLength(1);
    expect((await worker.fetch(speedLimit(), env)).status).toBe(200);
    expect((await worker.fetch(route(), env)).status).toBe(200);
    expect((await worker.fetch(req('/v1/search?text=x'), env)).status).toBe(200);
    expect(calls('geoapify').map(({ url }) => url.pathname)).toEqual([
      '/v2/places',
      '/v1/mapmatching',
      '/v1/routing',
      '/v1/geocode/search',
    ]);
    expect(calls('ors')).toHaveLength(0);
    expect(calls('locationiq')).toHaveLength(1);
    // Name search itself goes straight to LocationIQ for a minute instead of timing out again.
    const target = '/v1/placename?text=Target&lat=37.77&lon=-122.42';
    expect((await worker.fetch(req(target), env)).status).toBe(200);
    expect(calls('geoapify')).toHaveLength(4);
    expect(calls('locationiq')).toHaveLength(2);
    // After it, a quota answer from the name search still rests everything.
    vi.setSystemTime(NOON + COOL_OFF_MS);
    upstreams.geoapify = () => QUOTA();
    await worker.fetch(req('/v1/placename?text=Costco&lat=37.77&lon=-122.42'), env);
    expect((await worker.fetch(speedLimit(), env)).status).toBe(502);
    expect(calls('geoapify')).toHaveLength(5);
  });

  it('waits less for a place-name search when LocationIQ can stand in', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const placeName = '/v1/placename?text=Safeway&lat=37.77&lon=-122.42';
    await worker.fetch(req(placeName), makeEnv());
    expect(timeout.mock.calls[0]).toEqual([PLACENAME_TIMEOUT_MS]);
    timeout.mockClear();
    await worker.fetch(req(placeName), makeEnv({ LOCATIONIQ_API_KEY: undefined }));
    expect(timeout.mock.calls[0]).toEqual([UPSTREAM_TIMEOUT_MS]);
    timeout.mockRestore();
  });

  it('still asks Geoapify for speed limits and category search during an error cool-off', async () => {
    const env = makeEnv();
    upstreams.geoapify = () => json({ message: 'Bad Gateway' }, 503);
    expect((await worker.fetch(req('/v1/search?text=a'), env)).status).toBe(200);
    upstreams.geoapify = (url) => {
      if (url.pathname === '/v1/mapmatching') return json(mapMatching);
      if (url.pathname === '/v2/places') return json({ type: 'FeatureCollection', features: [] });
      return json(geoapifyAutocomplete);
    };
    // Endpoints with a backup go straight to it for the minute...
    expect((await worker.fetch(req('/v1/search?text=b'), env)).status).toBe(200);
    expect((await worker.fetch(route(), env)).status).toBe(200);
    expect(calls('locationiq')).toHaveLength(2);
    expect(calls('ors')).toHaveLength(1);
    // ...but those without one still ask Geoapify rather than answer a sure 502.
    expect((await worker.fetch(speedLimit(), env)).status).toBe(200);
    expect((await worker.fetch(req(PLACES), env)).status).toBe(200);
    expect(calls('geoapify').map(({ url }) => url.pathname)).toEqual([
      '/v1/geocode/search',
      '/v1/mapmatching',
      '/v2/places',
    ]);
  });

  it('still skips the speed-limit call while routing has Geoapify resting', async () => {
    const env = makeEnv();
    await worker.fetch(route(), env);
    expect((await worker.fetch(speedLimit(), env)).status).toBe(502);
    expect(calls('geoapify')).toHaveLength(1);
  });

  it('fails over, without resting Geoapify, when its 200 cannot be translated', async () => {
    upstreams.geoapify = () => json({ unexpected: true });
    await worker.fetch(req('/v1/search?text=a'), makeEnv());
    await worker.fetch(req('/v1/search?text=b'), makeEnv());
    expect(calls('geoapify')).toHaveLength(2);
    expect(calls('locationiq')).toHaveLength(2);
  });

  it('computes the next midnight UTC', () => {
    expect(nextMidnightUtc(NOON)).toBe(Date.parse('2026-12-22T00:00:00Z'));
    expect(nextMidnightUtc(Date.parse('2026-12-31T23:59:59.999Z'))).toBe(
      Date.parse('2027-01-01T00:00:00Z'),
    );
    expect(nextMidnightUtc(Date.parse('2026-12-22T00:00:00Z'))).toBe(
      Date.parse('2026-12-23T00:00:00Z'),
    );
  });

  it('answers category search 502 without calling Geoapify while it rests', async () => {
    await worker.fetch(req('/v1/search?text=a'), makeEnv());
    const before = calls().length;
    const res = await worker.fetch(req('/v1/places?category=gas&lat=40.75&lon=-73.99'), makeEnv());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
    expect(calls()).toHaveLength(before);
  });

  it('answers speed limits 502 (no limit) without calling Geoapify while it rests', async () => {
    await worker.fetch(req('/v1/search?text=a'), makeEnv());
    const before = calls().length;
    const body = JSON.stringify({
      points: [
        { lat: 37.7749, lon: -122.4194 },
        { lat: 37.775, lon: -122.4193 },
      ],
    });
    const res = await worker.fetch(req('/v1/speedlimit', { method: 'POST', body }), makeEnv());
    expect(res.status).toBe(502);
    expect(calls()).toHaveLength(before);
  });
});

describe('search on LocationIQ', () => {
  it('asks LocationIQ autocomplete with the US filter, the rounded bias and the language', async () => {
    const res = await worker.fetch(
      req('/v1/autocomplete?text=%20Empire%20&lat=40.74844&lon=-73.98566&lang=es'),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { url, init } = calls('locationiq')[0]!;
    expect(url.origin + url.pathname).toBe('https://api.locationiq.com/v1/autocomplete');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'Empire',
      countrycodes: 'us',
      limit: '10',
      'accept-language': 'es',
      dedupe: '1',
      viewbox: expect.stringMatching(/^-74\.\d{4},40\.\d{4},-73\.\d{4},41\.\d{4}$/),
      key: LIQ_KEY,
    });
    // The bias box is built from the point rounded to 0.01°, never the precise one.
    const [w, s, e, n] = url.searchParams.get('viewbox')!.split(',').map(Number);
    expect((s! + n!) / 2).toBeCloseTo(40.75, 6);
    expect((w! + e!) / 2).toBeCloseTo(-73.99, 6);
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
    expect([...new Headers(init.headers).keys()]).toEqual(['accept']);
  });

  it('returns US results only, as Pelias features core parses', async () => {
    const res = await worker.fetch(req('/v1/autocomplete?text=new%20york'), makeEnv());
    const places = parsePeliasFeatures(await res.json());
    expect(places.map((p) => p.name)).toEqual(['Empire State Building', 'New York City']);
    expect(places[0]).toMatchObject({
      lat: 40.7484284,
      lon: -73.9856546198733,
      label: 'Empire State Building, 350 5th Avenue, New York City, New York 10001',
      category: 'venue',
    });
    expect(places[1]).toMatchObject({ label: 'New York City, New York', category: 'locality' });
  });

  it('asks LocationIQ search for /v1/search, preferring but not restricting to the area', async () => {
    await worker.fetch(req('/v1/search?text=350%205th%20ave&lat=40.7484&lon=-73.9857'), makeEnv());
    const { url } = calls('locationiq')[0]!;
    expect(url.origin + url.pathname).toBe('https://us1.locationiq.com/v1/search');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: '350 5th ave',
      format: 'json',
      addressdetails: '1',
      normalizecity: '1',
      countrycodes: 'us',
      limit: '10',
      'accept-language': 'en',
      viewbox: expect.any(String),
      key: LIQ_KEY,
    });
  });

  it('maps a business to the venue layer and an address to the address layer', async () => {
    const res = await worker.fetch(req('/v1/search?text=350%205th%20ave'), makeEnv());
    const places = parsePeliasFeatures(await res.json());
    expect(places.map((p) => [p.name, p.category, p.label])).toEqual([
      [
        'Empire State Building',
        'venue',
        'Empire State Building, 350 5th Avenue, New York, New York 10001',
      ],
      ['350 5th Avenue', 'address', '350 5th Avenue, New York, New York 10118'],
    ]);
  });

  it('answers no results (200) when LocationIQ says "Unable to geocode" (404)', async () => {
    upstreams.locationiq = () => json({ error: 'Unable to geocode' }, 404);
    const res = await worker.fetch(req('/v1/search?text=zzzz'), makeEnv());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ type: 'FeatureCollection', features: [] });
  });

  it('reverse: sends the point at 4 decimals and maps the one result', async () => {
    const res = await worker.fetch(
      req('/v1/reverse?lat=40.748442123&lon=-73.985658456&lang=es'),
      makeEnv(),
    );
    const { url } = calls('locationiq')[0]!;
    expect(url.origin + url.pathname).toBe('https://us1.locationiq.com/v1/reverse');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      lat: '40.7484',
      lon: '-73.9857',
      format: 'json',
      addressdetails: '1',
      normalizecity: '1',
      'accept-language': 'es',
      key: LIQ_KEY,
    });
    const [place] = parsePeliasFeatures(await res.json());
    expect(place).toMatchObject({ name: 'Empire State Building', category: 'venue' });
  });

  it('reverse: drops a point outside the US', async () => {
    upstreams.locationiq = () =>
      json({ ...liqReverse, address: { ...liqReverse.address, country_code: 'mx' } });
    const res = await worker.fetch(req('/v1/reverse?lat=32.5&lon=-117.0'), makeEnv());
    expect(await res.json()).toEqual({ type: 'FeatureCollection', features: [] });
  });

  it('name search: asks LocationIQ search bounded to a 50 km box, up to 20 results', async () => {
    const res = await worker.fetch(
      req('/v1/placename?text=Empire%20State&lat=40.7484&lon=-73.9857'),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { url } = calls('locationiq')[0]!;
    expect(url.pathname).toBe('/v1/search');
    expect(url.searchParams.get('bounded')).toBe('1');
    expect(url.searchParams.get('limit')).toBe('20');
    expect(url.searchParams.get('countrycodes')).toBe('us');
    const [w, s, e, n] = url.searchParams.get('viewbox')!.split(',').map(Number);
    expect((n! - s!) * 111.32).toBeCloseTo(100, 0);
    expect(e! - w!).toBeGreaterThan(n! - s!);
  });

  it('category search has no LocationIQ backup: 502 as today', async () => {
    const res = await worker.fetch(req('/v1/places?category=gas&lat=40.75&lon=-73.99'), makeEnv());
    expect(res.status).toBe(502);
    expect(calls('locationiq')).toHaveLength(0);
  });

  it.each([429, 401, 500])('answers 502 when LocationIQ itself fails (%i)', async (s) => {
    upstreams.locationiq = () => json({ error: 'Rate Limited Day' }, s);
    const res = await worker.fetch(req('/v1/search?text=a'), makeEnv());
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain(LIQ_KEY);
  });

  it(`keeps LocationIQ within ${LOCATIONIQ_PER_SECOND} a second and ${LOCATIONIQ_PER_MINUTE} a minute`, async () => {
    const env = makeEnv();
    const statuses: number[] = [];
    for (let i = 0; i < LOCATIONIQ_PER_SECOND + 1; i++) {
      statuses.push((await worker.fetch(req(`/v1/search?text=s${i}`), env)).status);
    }
    expect(statuses).toEqual([...Array(LOCATIONIQ_PER_SECOND).fill(200), 502]);
    for (let i = 1; calls('locationiq').length < LOCATIONIQ_PER_MINUTE; i++) {
      vi.setSystemTime(NOON + i * 1000);
      await worker.fetch(req(`/v1/search?text=m${i}`), env);
    }
    vi.setSystemTime(NOON + 59_000);
    expect((await worker.fetch(req('/v1/search?text=over'), env)).status).toBe(502);
    expect(calls('locationiq')).toHaveLength(LOCATIONIQ_PER_MINUTE);
  });
});

describe('routing on openrouteservice', () => {
  function orsBody(i = 0): Record<string, unknown> {
    const call = calls('ors')[i];
    if (!call) throw new Error('openrouteservice was not called');
    return JSON.parse(String(call.init.body)) as Record<string, unknown>;
  }

  it('POSTs the trip to the GeoJSON directions endpoint with the key in a header only', async () => {
    const res = await worker.fetch(route(), makeEnv());
    expect(res.status).toBe(200);
    const { url, init } = calls('ors')[0]!;
    expect(url.toString()).toBe(ORS_ROUTE_URL);
    expect(ORS_ROUTE_URL).toBe(
      'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson',
    );
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('authorization')).toBe(ORS_KEY);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('accept')).toContain('application/geo+json');
    expect(String(init.body)).not.toContain(ORS_KEY);
    const body = orsBody();
    expect(body).toMatchObject({
      coordinates: [
        [-122.40571, 37.785],
        [-122.40418, 37.7896],
      ],
      instructions: true,
      language: 'en',
      units: 'mi',
    });
    expect(Object.keys(body).sort()).toEqual([
      'coordinates',
      'instructions',
      'language',
      'options',
      'units',
    ]);
  });

  it('maps tolls, highways and ferries to avoid_features', async () => {
    await worker.fetch(
      route({
        ...ROUTE_BODY,
        costing_options: { auto: { use_tolls: 0, use_highways: 0, use_ferry: 0 } },
      }),
      makeEnv(),
    );
    const options = orsBody().options as Record<string, unknown>;
    expect(options.avoid_features).toEqual(['tollways', 'highways', 'ferries']);
  });

  it('turns every excluded camera point into a small square, never dropping one', async () => {
    await worker.fetch(route(), makeEnv());
    const options = orsBody().options as {
      avoid_polygons: { type: string; coordinates: number[][][][] };
    };
    expect(options.avoid_polygons.type).toBe('MultiPolygon');
    const squares = options.avoid_polygons.coordinates;
    // Three points, two the same at 5 decimals.
    expect(squares).toHaveLength(2);
    const points = [
      { lat: 37.786123456, lon: -122.404987654 },
      { lat: 37.7881, lon: -122.4059 },
    ];
    squares.forEach((polygon, i) => {
      const ring = polygon[0]!;
      expect(polygon).toHaveLength(1);
      expect(ring).toHaveLength(5);
      expect(ring[0]).toEqual(ring[4]);
      const lons = ring.map(([lon]) => lon!);
      const lats = ring.map(([, lat]) => lat!);
      const p = points[i]!;
      expect(Math.min(...lons)).toBeLessThan(p.lon);
      expect(Math.max(...lons)).toBeGreaterThan(p.lon);
      expect(Math.min(...lats)).toBeLessThan(p.lat);
      expect(Math.max(...lats)).toBeGreaterThan(p.lat);
      const heightM = (Math.max(...lats) - Math.min(...lats)) * 111_320;
      const widthM =
        (Math.max(...lons) - Math.min(...lons)) * 111_320 * Math.cos((p.lat * Math.PI) / 180);
      expect(heightM).toBeCloseTo(AVOID_SQUARE_METERS, 0);
      expect(widthM).toBeCloseTo(AVOID_SQUARE_METERS, 0);
    });
  });

  it('sends no options when there is nothing to avoid', async () => {
    const { exclude_locations: _e, costing_options: _c, ...plain } = ROUTE_BODY;
    await worker.fetch(route(plain), makeEnv());
    expect(orsBody()).not.toHaveProperty('options');
  });

  it('returns a Valhalla trip that core parses, in miles, with mapped maneuvers', async () => {
    const res = await worker.fetch(route(), makeEnv());
    const body = (await res.json()) as { trip: { units: string; legs: unknown[] }; id: string };
    expect(body.id).toBe('sightroute');
    expect(body.trip.units).toBe('miles');
    expect(body.trip.legs[0]).not.toHaveProperty('speed_limits');
    const [r] = parseValhallaResponse(body);
    expect(r!.shape).toHaveLength(5);
    expect(r!.shape[0]).toEqual({ lat: 37.785, lon: -122.40571 });
    expect(r!.distanceMeters).toBeCloseTo(0.39 * 1609.344, 3);
    expect(r!.durationSeconds).toBe(98.4);
    expect(
      r!.maneuvers.map((m) => [m.type, m.instruction, m.beginShapeIndex, m.endShapeIndex]),
    ).toEqual([
      ['depart', 'Head northeast on 4th Street', 0, 1],
      ['left', 'Turn left onto Mission Street', 1, 2],
      ['right', 'Turn right onto 3rd Street', 2, 4],
      ['arrive', 'Arrive at 3rd Street, on the left', 4, 4],
    ]);
    expect(r!.maneuvers[0]!.streetNames).toEqual(['4th Street']);
    expect(r!.maneuvers[3]!.streetNames ?? []).toEqual([]);
  });

  it('never asks openrouteservice for speed limits (it has no maxspeed extra info)', async () => {
    await worker.fetch(route({ ...ROUTE_BODY, speed_limits: true }), makeEnv());
    expect(orsBody()).not.toHaveProperty('extra_info');
  });

  it('keeps one leg per stop, with maneuver indexes rebased onto each leg', async () => {
    upstreams.ors = () => json(orsTwoLegs);
    const body = {
      locations: [
        { lat: 37.78, lon: -122.4, type: 'break' },
        { lat: 37.7854, lon: -122.4, type: 'break' },
        { lat: 37.7935, lon: -122.3975, type: 'break' },
      ],
      costing: 'auto',
      directions_options: { units: 'kilometers', language: 'es-US' },
      id: 'sightroute',
    };
    const res = await worker.fetch(route(body), makeEnv());
    expect(orsBody()).toMatchObject({ units: 'km', language: 'es' });
    const raw = (await res.json()) as {
      trip: { legs: { maneuvers: { begin_shape_index: number }[] }[] };
    };
    expect(raw.trip.legs).toHaveLength(2);
    expect(raw.trip.legs[1]!.maneuvers.map((m) => m.begin_shape_index)).toEqual([0, 1, 3]);
    const [r] = parseValhallaResponse(raw);
    expect(r!.legs).toHaveLength(2);
    expect(r!.shape).toHaveLength(6);
    expect(r!.distanceMeters).toBeCloseTo(1500, 6);
    expect(r!.maneuvers.map((m) => m.beginShapeIndex)).toEqual([0, 2, 2, 3, 5]);
  });

  it('folds a via stop into one leg: its arrival is dropped and its departure goes straight on', async () => {
    upstreams.ors = () => json(orsTwoLegs);
    const body = {
      locations: [
        { lat: 37.78, lon: -122.4, type: 'break' },
        { lat: 37.7854, lon: -122.4, type: 'via' },
        { lat: 37.7935, lon: -122.3975, type: 'break' },
      ],
      costing: 'auto',
      directions_options: { units: 'kilometers' },
    };
    const res = await worker.fetch(route(body), makeEnv());
    const [r] = parseValhallaResponse(await res.json());
    expect(r!.legs).toBeUndefined();
    expect(r!.maneuvers.map((m) => [m.type, m.beginShapeIndex, m.endShapeIndex])).toEqual([
      ['depart', 0, 2],
      ['straight', 2, 3],
      ['fork', 3, 5],
      ['arrive', 5, 5],
    ]);
  });

  it('maps openrouteservice instruction types to Valhalla maneuver types', () => {
    const expected: [number, number][] = [
      [0, 15],
      [1, 10],
      [2, 14],
      [3, 11],
      [4, 16],
      [5, 9],
      [6, 8],
      [7, 26],
      [8, 27],
      [9, 13],
      [10, 4],
      [11, 1],
      [12, 24],
      [13, 23],
    ];
    for (const [ors, valhalla] of expected) expect(orsManeuverType(ors)).toBe(valhalla);
    expect(orsManeuverType(99)).toBe(0);
  });

  it.each([2009, 2010])(
    'maps "no route" (404, code %i) to a Valhalla no-route rejection',
    async (code) => {
      upstreams.ors = () =>
        json({ error: { code, message: `Route could not be found ${ORS_KEY}` }, info: {} }, 404);
      const res = await worker.fetch(route(), makeEnv());
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string; code: number };
      expect(body.error).toBe('upstream_rejected');
      expect(isValhallaNoRouteCode(body.code)).toBe(true);
    },
  );

  it.each([
    [400, 2004],
    [400, 2003],
    [404, 2099],
    [413, undefined],
    [429, undefined],
    [500, 2099],
    [503, undefined],
  ])('answers 502 (busy) for anything else, never no-route: %i %s', async (s, code) => {
    upstreams.ors = () =>
      json({ error: code === undefined ? 'Quota exceeded' : { code, message: ORS_KEY } }, s);
    const res = await worker.fetch(route(), makeEnv());
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain(ORS_KEY);
  });

  it('answers 502 for a 200 it cannot translate', async () => {
    upstreams.ors = () => json({ type: 'FeatureCollection', features: [{ properties: {} }] });
    expect((await worker.fetch(route(), makeEnv())).status).toBe(502);
  });
});

describe('Privacy routes on openrouteservice', () => {
  /** Two points `km` apart along a meridian. */
  function trip(km: number, excludes = true): Record<string, unknown> {
    return {
      ...ROUTE_BODY,
      locations: [
        { lat: 37, lon: -120, type: 'break' },
        { lat: 37 + km / 111.195, lon: -120, type: 'break' },
      ],
      ...(excludes ? {} : { exclude_locations: undefined }),
    };
  }

  it(`refuses (busy) without calling it when avoids would break its ${ORS_MAX_AVOID_DISTANCE_METERS / 1000} km limit`, async () => {
    const res = await worker.fetch(route(trip(151)), makeEnv());
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
    expect(calls('ors')).toHaveLength(0);
  });

  it('measures the limit as openrouteservice does: straight lines between consecutive stops', async () => {
    const body = {
      ...ROUTE_BODY,
      locations: [
        { lat: 37, lon: -120, type: 'break' },
        { lat: 37 + 80 / 111.195, lon: -120, type: 'break' },
        { lat: 37, lon: -120, type: 'break' },
      ],
    };
    expect((await worker.fetch(route(body), makeEnv())).status).toBe(502);
    expect(calls('ors')).toHaveLength(0);
  });

  it('routes a Privacy trip under the limit with every avoid', async () => {
    await worker.fetch(route(trip(140)), makeEnv());
    expect(calls('ors')).toHaveLength(1);
  });

  it('does not spend a rate-limit slot on a refused Privacy route', async () => {
    const env = makeEnv();
    for (let i = 0; i < ORS_PER_MINUTE; i++) await worker.fetch(route(trip(151)), env);
    expect(calls('ors')).toHaveLength(0);
    expect((await worker.fetch(route(), env)).status).toBe(200);
    expect(calls('ors')).toHaveLength(1);
  });

  it('routes a long trip without avoids', async () => {
    await worker.fetch(route(trip(400, false)), makeEnv());
    expect(calls('ors')).toHaveLength(1);
  });

  it(`keeps openrouteservice within ${ORS_PER_MINUTE} a minute`, async () => {
    const env = makeEnv();
    const statuses: number[] = [];
    for (let i = 0; i <= ORS_PER_MINUTE; i++)
      statuses.push((await worker.fetch(route(), env)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(ORS_PER_MINUTE);
    expect(statuses[ORS_PER_MINUTE]).toBe(502);
    expect(calls('ors')).toHaveLength(ORS_PER_MINUTE);
    vi.setSystemTime(NOON + 60_000);
    expect((await worker.fetch(route(), env)).status).toBe(200);
  });
});
