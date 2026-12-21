/**
 * `POST /v1/speedlimit`: the posted limit on the road the driver is on, from a short trace of
 * recent fixes, through Geoapify's Map Matching API.
 *
 * `geoapify-mapmatching.json` is hand-built from the Map Matching docs' documented response
 * (apidocs.geoapify.com/docs/map-matching, Dec 2026): a `MultiLineString` feature whose
 * `properties` hold `waypoints` (`original_index`, `match_type`, `match_distance`, `leg_index`,
 * `step_index`) and `legs[].steps[]` (`speed_limit`, `road_class`, `from_index`, `to_index`, ...).
 * It is not a recorded live response.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodePolyline } from '../../../packages/core/src/index';
import {
  noteGeoapifyFailure,
  resetFailoverState,
  SPEEDLIMIT_RETRY_DELAY_MS,
} from '../src/failover';
import {
  MAX_MATCH_DISTANCE_METERS,
  TRACE_EPOCH,
  geoapifyMapMatchToSpeedLimit,
} from '../src/geoapify';
import worker, { type Env } from '../src/index';
import {
  MAX_SPEEDLIMIT_BODY_BYTES,
  MAX_TRACE_GAP_METERS,
  MAX_TRACE_POINTS,
  MIN_TRACE_POINTS,
} from '../src/sanitize';
import { upstreamFailureDetail } from '../src/upstream';
import fixture from './fixtures/geoapify-mapmatching.json';
import docsExample from './fixtures/geoapify-mapmatching-docs.json';

const TOKEN = 'test-app-token';
const KEY = 'secret-geoapify-key';
const ORIGIN = 'https://relay.example';
const BASE = 'https://api.geoapify.com';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: BASE,
    UPSTREAM_API_KEY: KEY,
    APP_TOKEN: TOKEN,
    RL: { limit: async () => ({ success: true }) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
    ...overrides,
  } as Env;
}

/** What the app sends: recent fixes, oldest first, `t` in seconds since the first one. */
const TRACE = {
  points: [
    { lat: 38.500004, lon: -121.500041, bearing: 1, t: 0 },
    { lat: 38.50201, lon: -121.49998, bearing: 359.6, t: 8 },
    { lat: 38.504, lon: -121.50003, t: 16 },
    { lat: 38.50601, lon: -121.49999, bearing: 0, t: 24 },
  ],
};

function speedLimit(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${ORIGIN}/v1/speedlimit`, {
    method: 'POST',
    headers: { 'X-Sightroute-Client': TOKEN, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
let fetchMock: FetchMock;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function upstreamCall(i = 0): { url: URL; init: RequestInit; body: unknown } {
  const call = fetchMock.mock.calls[i];
  if (!call) throw new Error(`fetch was not called ${i + 1} time(s)`);
  const [input, init = {}] = call;
  const url = new URL(input instanceof Request ? input.url : String(input));
  return { url, init, body: JSON.parse(String(init.body)) as unknown };
}

/** The fixture with the last waypoint changed. */
function withLastWaypoint(patch: Record<string, unknown>): unknown {
  const copy = structuredClone(fixture) as typeof fixture;
  const waypoints = copy.features[0]!.properties.waypoints;
  Object.assign(waypoints[waypoints.length - 1]!, patch);
  return copy;
}

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(fixture));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetFailoverState();
});

describe('speed limit request', () => {
  it('POSTs the trace to Map Matching, rounded, with relative times and nothing else', async () => {
    const res = await worker.fetch(
      speedLimit({ ...TRACE, apiKey: 'attacker', units: 'x', extra: { a: 1 } }),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { url, init, body } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v1/mapmatching');
    expect(Object.fromEntries(url.searchParams)).toEqual({ apiKey: KEY });
    expect(init.method).toBe('POST');
    expect([...new Headers(init.headers).keys()].sort()).toEqual(['accept', 'content-type']);
    expect(body).toEqual({
      mode: 'drive',
      waypoints: [
        { location: [-121.50004, 38.5], timestamp: '2000-01-01T00:00:00.000Z', bearing: 1 },
        { location: [-121.49998, 38.50201], timestamp: '2000-01-01T00:00:08.000Z', bearing: 0 },
        { location: [-121.50003, 38.504], timestamp: '2000-01-01T00:00:16.000Z' },
        { location: [-121.49999, 38.50601], timestamp: '2000-01-01T00:00:24.000Z', bearing: 0 },
      ],
    });
    // The real time of day never leaves the relay: times start at a fixed epoch.
    expect(TRACE_EPOCH).toBe(Date.UTC(2000, 0, 1));
  });

  it('leaves out timestamps unless every point has one, in order, and accepts points without bearing', async () => {
    const points = TRACE.points.map(({ lat, lon }, i) =>
      i === 1 ? { lat, lon, t: 3 } : { lat, lon },
    );
    await worker.fetch(speedLimit({ points }), makeEnv());
    const { body } = upstreamCall();
    expect(body).toEqual({
      mode: 'drive',
      waypoints: [
        { location: [-121.50004, 38.5] },
        { location: [-121.49998, 38.50201] },
        { location: [-121.50003, 38.504] },
        { location: [-121.49999, 38.50601] },
      ],
    });
  });

  it('refuses bad traces without calling Geoapify', async () => {
    const p = TRACE.points;
    const far = { lat: 38.6, lon: -121.5 };
    const cases: Array<[unknown, number, string]> = [
      ['{', 400, 'invalid_json'],
      [[], 400, 'invalid_request'],
      [{}, 400, 'invalid_request'],
      [{ points: p.slice(0, MIN_TRACE_POINTS - 1) }, 400, 'invalid_request'],
      [
        {
          points: Array.from({ length: MAX_TRACE_POINTS + 1 }, (_, i) => ({
            lat: 38.5 + i * 1e-4,
            lon: -121.5,
          })),
        },
        400,
        'invalid_request',
      ],
      [{ points: [p[0], 'x'] }, 400, 'invalid_coordinates'],
      [{ points: [p[0], { lat: 91, lon: 0 }] }, 400, 'invalid_coordinates'],
      [{ points: [p[0], { lat: '38.5', lon: -121.5 }] }, 400, 'invalid_coordinates'],
      // Outside the US: London, Mexico City, Calgary.
      [
        {
          points: [
            { lat: 51.5, lon: -0.12 },
            { lat: 51.5001, lon: -0.12 },
          ],
        },
        400,
        'invalid_coordinates',
      ],
      [
        {
          points: [
            { lat: 19.43, lon: -99.13 },
            { lat: 19.4301, lon: -99.13 },
          ],
        },
        400,
        'invalid_coordinates',
      ],
      [
        {
          points: [
            { lat: 51.05, lon: -114.07 },
            { lat: 51.0501, lon: -114.07 },
          ],
        },
        400,
        'invalid_coordinates',
      ],
      // A jump between points longer than a short trace can have.
      [{ points: [p[0], far] }, 400, 'invalid_coordinates'],
      [{ points: [p[0], { ...p[1], bearing: 361 }] }, 400, 'invalid_request'],
      [{ points: [p[0], { ...p[1], bearing: -1 }] }, 400, 'invalid_request'],
      [{ points: [p[0], { ...p[1], bearing: 'n' }] }, 400, 'invalid_request'],
      [
        {
          points: [
            { ...p[0], t: 5 },
            { ...p[1], t: 2 },
          ],
        },
        400,
        'invalid_request',
      ],
      [
        {
          points: [
            { ...p[0], t: 0 },
            { ...p[1], t: 10_000 },
          ],
        },
        400,
        'invalid_request',
      ],
      [
        {
          points: [
            { ...p[0], t: -1 },
            { ...p[1], t: 2 },
          ],
        },
        400,
        'invalid_request',
      ],
    ];
    for (const [body, status, error] of cases) {
      const res = await worker.fetch(speedLimit(body as object), makeEnv());
      expect(res.status, JSON.stringify(body)).toBe(status);
      expect(await res.json(), JSON.stringify(body)).toEqual({ error });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it(`accepts every US region and caps the trace at ${MAX_TRACE_GAP_METERS} m between points`, async () => {
    const places = [
      [38.5, -121.5], // California
      [40.75, -73.99], // New York
      [25.77, -80.19], // Miami
      [61.22, -149.9], // Anchorage
      [21.31, -157.86], // Honolulu
      [18.47, -66.1], // San Juan
    ] as const;
    for (const [lat, lon] of places) {
      const res = await worker.fetch(
        speedLimit({
          points: [
            { lat, lon },
            { lat: lat + 0.001, lon },
          ],
        }),
        makeEnv(),
      );
      expect(res.status, `${lat},${lon}`).toBe(200);
    }
  });

  it(`refuses a body over ${MAX_SPEEDLIMIT_BODY_BYTES} bytes`, async () => {
    const res = await worker.fetch(
      speedLimit(' '.repeat(MAX_SPEEDLIMIT_BODY_BYTES + 1)),
      makeEnv(),
    );
    expect(res.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('needs the app token and POST, and counts against the rate limit', async () => {
    const noToken = new Request(`${ORIGIN}/v1/speedlimit`, {
      method: 'POST',
      body: JSON.stringify(TRACE),
    });
    expect((await worker.fetch(noToken, makeEnv())).status).toBe(401);
    const limited = await worker.fetch(
      speedLimit(TRACE),
      makeEnv({ RL: { limit: async () => ({ success: false }) } } as Partial<Env>),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    const get = await worker.fetch(
      new Request(`${ORIGIN}/v1/speedlimit`, { headers: { 'X-Sightroute-Client': TOKEN } }),
      makeEnv(),
    );
    expect(get.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never forwards client headers to Geoapify', async () => {
    await worker.fetch(
      speedLimit(TRACE, {
        'cf-connecting-ip': '203.0.113.7',
        'x-forwarded-for': '203.0.113.7',
        'user-agent': 'Sightroute/0.4',
        cookie: 'a=b',
      }),
      makeEnv(),
    );
    const { init } = upstreamCall();
    expect([...new Headers(init.headers).keys()].sort()).toEqual(['accept', 'content-type']);
  });

  it('answers 502 in valhalla mode without calling out', async () => {
    const res = await worker.fetch(speedLimit(TRACE), makeEnv({ PROVIDER: 'valhalla' }));
    expect(res.status).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('speed limit response', () => {
  it('returns the posted mph limit and the matched road of the step the last point is on', async () => {
    const res = await worker.fetch(speedLimit(TRACE), makeEnv());
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(['road_class', 'shape', 'speed_limit', 'unit']);
    // 113 km/h is a 70 mph sign.
    expect(json).toMatchObject({ speed_limit: 70, unit: 'mph', road_class: 'motorway' });
    // The step's stretch of the matched line, from_index 2 to to_index 4, as precision-6 polyline.
    expect(decodePolyline(json.shape as string, 6)).toEqual([
      { lat: 38.504, lon: -121.50001 },
      { lat: 38.505, lon: -121.50001 },
      { lat: 38.506, lon: -121.50001 },
    ]);
    // Street names, speeds and the matched points are not passed on.
    expect(JSON.stringify(json)).not.toMatch(/Interstate|osm|waypoints/);
  });

  it('uses the step of the last point, not the first', async () => {
    const copy = withLastWaypoint({ step_index: 0 });
    fetchMock.mockResolvedValueOnce(jsonResponse(copy));
    const json = (await (await worker.fetch(speedLimit(TRACE), makeEnv())).json()) as Record<
      string,
      unknown
    >;
    // 89 km/h is a 55 mph sign.
    expect(json).toMatchObject({ speed_limit: 55, road_class: 'trunk' });
  });

  it('reads a last point merged into its neighbour like a matched one', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(withLastWaypoint({ match_type: 'merged' })));
    const json = (await (await worker.fetch(speedLimit(TRACE), makeEnv())).json()) as Record<
      string,
      unknown
    >;
    expect(json).toMatchObject({ speed_limit: 70, road_class: 'motorway' });
  });

  it('returns a null limit with the road when the step has no plausible limit', async () => {
    for (const limit of [undefined, 0, 3, 500, 'fast']) {
      const copy = structuredClone(fixture) as typeof fixture;
      const step = copy.features[0]!.properties.legs[0]!.steps[1] as Record<string, unknown>;
      if (limit === undefined) delete step.speed_limit;
      else step.speed_limit = limit;
      fetchMock.mockResolvedValueOnce(jsonResponse(copy));
      const json = (await (await worker.fetch(speedLimit(TRACE), makeEnv())).json()) as Record<
        string,
        unknown
      >;
      expect(json.speed_limit, String(limit)).toBeNull();
      expect(typeof json.shape).toBe('string');
    }
  });

  it('returns no limit and no road when the last point did not match, never a guess', async () => {
    const cases = [
      withLastWaypoint({ match_type: 'unmatched' }),
      withLastWaypoint({ match_distance: MAX_MATCH_DISTANCE_METERS + 1 }),
      withLastWaypoint({ step_index: 9 }),
      withLastWaypoint({ leg_index: 3 }),
      // The last point is missing from the matched waypoints.
      (() => {
        const copy = structuredClone(fixture) as typeof fixture;
        copy.features[0]!.properties.waypoints.pop();
        return copy;
      })(),
      { type: 'FeatureCollection', features: [] },
    ];
    for (const body of cases) {
      fetchMock.mockResolvedValueOnce(jsonResponse(body));
      const res = await worker.fetch(speedLimit(TRACE), makeEnv());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ speed_limit: null, unit: 'mph' });
    }
  });

  it('maps Geoapify failures to 502 or upstream_rejected, never echoing the key', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: KEY }, 500));
    const down = await worker.fetch(speedLimit(TRACE), makeEnv());
    expect(down.status).toBe(502);
    expect(await down.text()).not.toContain(KEY);

    fetchMock.mockResolvedValueOnce(jsonResponse({ message: KEY }, 400));
    const rejected = await worker.fetch(speedLimit(TRACE), makeEnv());
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: 'upstream_rejected' });

    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'quota' }, 429));
    expect((await worker.fetch(speedLimit(TRACE), makeEnv())).status).toBe(502);

    fetchMock.mockResolvedValueOnce(new Response('not json'));
    expect((await worker.fetch(speedLimit(TRACE), makeEnv())).status).toBe(502);
  });
});

describe('speed limit on a burst limit (a plain 429)', () => {
  const burst = (): Response => jsonResponse({ message: 'Too Many Requests' }, 429);

  it('retries once, after a short wait, and answers with the retry', async () => {
    fetchMock.mockResolvedValueOnce(burst());
    const started = Date.now();
    const res = await worker.fetch(speedLimit(TRACE), makeEnv());
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(SPEEDLIMIT_RETRY_DELAY_MS - 50);
    expect(upstreamCall(1).body).toEqual(upstreamCall(0).body);
  });

  it('gives up with 502 when the retry is limited too', async () => {
    fetchMock.mockResolvedValueOnce(burst()).mockResolvedValueOnce(burst());
    expect((await worker.fetch(speedLimit(TRACE), makeEnv())).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [429, { message: 'Daily quota exceeded' }],
    [503, { message: 'Service Unavailable' }],
    [401, { message: 'Invalid apiKey' }],
  ])('does not retry a %i that is not a burst limit', async (status, body) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(body, status));
    expect((await worker.fetch(speedLimit(TRACE), makeEnv())).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

const DIAG = 'test-diag-token';

describe('speed limit failure detail', () => {
  /** A failing lookup as the smoke test makes it: with `DIAG_TOKEN` set and the header sent. */
  async function detailOf(
    env: Env = makeEnv(),
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await worker.fetch(speedLimit(TRACE, { 'X-Sightroute-Diagnostics': DIAG }), {
      ...env,
      DIAG_TOKEN: DIAG,
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  it("names Geoapify's status and message, without the key, URLs or coordinates", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          statusCode: 500,
          error: 'Internal Server Error',
          message: `Request failed at -121.50004,38.5 for https://api.geoapify.com/v1/mapmatching?apiKey=${KEY} (${KEY})`,
        },
        500,
      ),
    );
    const { status, body } = await detailOf();
    expect(status).toBe(502);
    expect(body.error).toBe('upstream_unavailable');
    const detail = String(body.detail);
    expect(detail).toMatch(/^geoapify HTTP 500: Request failed at /);
    expect(detail).not.toContain(KEY);
    expect(detail).not.toContain('121.5');
    expect(detail).not.toContain('38.5');
    expect(detail).not.toContain('geoapify.com');
  });

  it('cuts a long message to about 200 characters', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'x '.repeat(2500) }, 503));
    const { body } = await detailOf();
    expect(String(body.detail).length).toBeLessThanOrEqual(200);
    expect(String(body.detail)).toMatch(/^geoapify HTTP 503: x( x)+$/);
  });

  it('gives only the status when the error body is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(`<html>${KEY} 38.5,-121.5</html>`, { status: 502 }),
    );
    const { body } = await detailOf();
    expect(body.detail).toBe('geoapify HTTP 502');
  });

  it('says so when Geoapify gave no answer at all', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect((await detailOf()).body.detail).toBe(
      'geoapify: no HTTP answer (network error or timeout)',
    );
  });

  it('says so when a 200 answer could not be read, never echoing it', async () => {
    fetchMock.mockResolvedValueOnce(new Response(`not json ${KEY} 38.5`));
    const { status, body } = await detailOf();
    expect(status).toBe(502);
    expect(body.detail).toBe('geoapify HTTP 200: answer is not a FeatureCollection');
  });

  it('says so when Geoapify was resting after an earlier quota answer and was not asked', async () => {
    const env = makeEnv({ LOCATIONIQ_API_KEY: 'liq' } as Partial<Env>);
    noteGeoapifyFailure('quota');
    const { status, body } = await detailOf(env);
    expect(status).toBe(502);
    expect(body.detail).toBe('geoapify resting after a quota or key refusal, not asked');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still asks Geoapify during a short cool-off after another endpoint failed', async () => {
    const env = makeEnv({ LOCATIONIQ_API_KEY: 'liq' } as Partial<Env>);
    noteGeoapifyFailure('error');
    const res = await worker.fetch(speedLimit(TRACE), env);
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe('only with diagnostics', () => {
    async function bodyOf(env: Env, headers: Record<string, string> = {}): Promise<unknown> {
      fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'boom' }, 500));
      const res = await worker.fetch(speedLimit(TRACE, headers), env);
      expect(res.status).toBe(502);
      return res.json();
    }
    const header = { 'X-Sightroute-Diagnostics': DIAG };

    it('sends no detail without the header', async () => {
      expect(await bodyOf(makeEnv({ DIAG_TOKEN: DIAG }))).toEqual({
        error: 'upstream_unavailable',
      });
    });

    it('sends no detail with a wrong header', async () => {
      const wrong = { 'X-Sightroute-Diagnostics': `${DIAG}x` };
      expect(await bodyOf(makeEnv({ DIAG_TOKEN: DIAG }), wrong)).toEqual({
        error: 'upstream_unavailable',
      });
    });

    it('sends no detail to anyone when DIAG_TOKEN is unset or blank', async () => {
      expect(await bodyOf(makeEnv(), header)).toEqual({ error: 'upstream_unavailable' });
      const blank = { 'X-Sightroute-Diagnostics': '' };
      expect(await bodyOf(makeEnv({ DIAG_TOKEN: '' }), blank)).toEqual({
        error: 'upstream_unavailable',
      });
      expect(await bodyOf(makeEnv({ DIAG_TOKEN: ' \n' }), blank)).toEqual({
        error: 'upstream_unavailable',
      });
    });

    it('matches a DIAG_TOKEN stored with surrounding spaces', async () => {
      expect(await bodyOf(makeEnv({ DIAG_TOKEN: `${DIAG}\n` }), header)).toEqual({
        error: 'upstream_unavailable',
        detail: 'geoapify HTTP 500: boom',
      });
    });
  });

  it('leaves successful answers and rejections without a detail', async () => {
    expect((await detailOf()).body.detail).toBeUndefined();
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: 'bad' }, 400));
    expect((await detailOf()).body).toEqual({ error: 'upstream_rejected' });
  });
});

describe("speed limit from the docs' real response example", () => {
  // `geoapify-mapmatching-docs.json` is the 200 example of Geoapify's Map Matching OpenAPI spec
  // (apidocs.geoapify.com, Dec 2026): 35 waypoints in Bavaria, one leg of 84 steps. Its last
  // waypoint (original_index 34) is on step 83, a tertiary road with speed_limit 15 (km/h).
  it('reads the last waypoint, its step and its stretch', () => {
    const result = geoapifyMapMatchToSpeedLimit(JSON.stringify(docsExample), 34);
    expect(result.kind).toBe('ok');
    const out = JSON.parse((result as { body: string }).body) as Record<string, unknown>;
    expect(out.unit).toBe('mph');
    expect(out.road_class).toBe('tertiary');
    expect(out.speed_limit).toBe(10);
    const line = docsExample.features[0]!.geometry.coordinates[0]!;
    const shape = decodePolyline(String(out.shape), 6);
    expect(shape).toHaveLength(3);
    expect(shape[0]!.lat).toBeCloseTo(line[244]![1]!, 5);
    expect(shape[2]!.lon).toBeCloseTo(line[246]![0]!, 5);
  });
});

describe('upstreamFailureDetail', () => {
  const K = '0123456789abcdef0123456789abcdef';
  function detail(message: string, secret: string | undefined = K): string {
    const raw = { kind: 'response' as const, status: 400, text: JSON.stringify({ message }) };
    return upstreamFailureDetail('geoapify', raw, secret);
  }

  it('removes the key in any letter case', () => {
    const out = detail(`Invalid key ${K.toUpperCase()} and ${K}`);
    expect(out).toBe('geoapify HTTP 400: Invalid key <key> and <key>');
  });

  it('removes the key when the stored secret has surrounding spaces', () => {
    const out = detail(`Invalid key ${K}`, `${K}\n`);
    expect(out).not.toContain(K);
    expect(detail(`Invalid key ${K}`, ' \n')).not.toContain(K);
  });

  it('removes values after key:, key=, token: and their URL-encoded forms', () => {
    for (const message of [
      'apiKey: abc123',
      'api_key=abc123',
      'key=abc123',
      'KEY : abc123',
      'token:abc123',
      'apiKey%3Dabc123',
      'apikey%3aabc123',
    ]) {
      const out = detail(message, undefined);
      expect(out, message).not.toContain('abc123');
      expect(out, message).toMatch(/=<key>$/);
    }
  });

  it('removes long key-like strings it was not told about', () => {
    const other = 'ZZZZ0000yyyy1111xxxx2222';
    expect(detail(`bad ${other} here`, undefined)).toBe('geoapify HTTP 400: bad <redacted> here');
  });

  it('keeps an ordinary message readable', () => {
    expect(detail('"waypoints" is required')).toBe('geoapify HTTP 400: "waypoints" is required');
  });
});
