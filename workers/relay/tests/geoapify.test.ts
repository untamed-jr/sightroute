/**
 * The default provider, Geoapify. The relay turns the app's Valhalla route body into a Geoapify
 * routing GET and Geoapify's answers back into Valhalla and Pelias shapes. The responses are run
 * through core's real parsers, so these tests prove the app <-> relay contract still holds.
 *
 * The fixtures follow the documented `format=json` routing result and GeoJSON geocoding results
 * (Geoapify OpenAPI 3.1 specs, Dec 2026); the reverse fixture is the spec's own example.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decodePolyline,
  isValhallaNoRouteCode,
  MAX_TRIP_STOPS,
  parsePeliasFeatures,
  parseValhallaResponse,
} from '../../../packages/core/src/index';
import {
  AVOID_DECIMALS,
  GEOAPIFY_PLACE_CATEGORIES,
  geoapifyRouteUrl,
  MAX_ROUTE_URL_LENGTH,
  NO_ROUTE_CODE,
  PLACES_LIMIT,
  PLACES_RADIUS_METERS,
  roadAvoidRules,
  routingLang,
  valhallaManeuverType,
} from '../src/geoapify';
import worker, { type Env } from '../src/index';
import { encodePolyline } from '../src/polyline';
import { MAX_EXCLUDE_LOCATIONS, MAX_LOCATIONS, PLACE_CATEGORIES } from '../src/sanitize';
import autocompleteFixture from './fixtures/geoapify-autocomplete.json';
import placesFixture from './fixtures/geoapify-places.json';
import reverseFixture from './fixtures/geoapify-reverse.json';
import routeFixture from './fixtures/geoapify-route.json';
import twoLegFixture from './fixtures/geoapify-route-two-legs.json';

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

function req(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('X-Sightroute-Client', TOKEN);
  return new Request(`${ORIGIN}${path}`, { ...init, headers });
}

/** What `buildValhallaRequest` in core makes for a Privacy reroute in San Francisco. */
const ROUTE_BODY = {
  locations: [
    { lat: 37.785, lon: -122.40571, type: 'break', heading: 40, heading_tolerance: 60 },
    { lat: 37.7896, lon: -122.40418, type: 'break' },
  ],
  costing: 'auto',
  units: 'kilometers',
  language: 'en-US',
  directions_options: { units: 'kilometers', language: 'en-US' },
  id: 'sightroute',
  alternates: 2,
  exclude_locations: [
    { lat: 37.786123456, lon: -122.404987654 },
    { lat: 37.7881, lon: -122.4059 },
  ],
};

function route(body: unknown = ROUTE_BODY): Request {
  return req('/v1/route', { method: 'POST', body: JSON.stringify(body) });
}

/** The smoke test's diagnostics secret (`DIAG_TOKEN`) and a route request that sends it. */
const DIAG = 'test-diag-token';

function diagRoute(body: unknown = ROUTE_BODY): Request {
  return req('/v1/route', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'X-Sightroute-Diagnostics': DIAG },
  });
}

type FetchMock = ReturnType<typeof vi.fn<typeof fetch>>;
let fetchMock: FetchMock;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'set-cookie': 'upstream=1' },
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
  fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(routeFixture));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('provider switch', () => {
  it('uses Geoapify when PROVIDER is unset', async () => {
    const res = await worker.fetch(route(), makeEnv({ PROVIDER: undefined }));
    expect(res.status).toBe(200);
    expect(upstreamCall().url.pathname).toBe('/v1/routing');
  });

  it('refuses an unknown PROVIDER without calling anything', async () => {
    const env = makeEnv({ PROVIDER: 'stadia' });
    for (const r of [route(), req('/v1/search?text=x'), req('/v1/reverse?lat=1&lon=2')]) {
      const res = await worker.fetch(r, env);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('route request', () => {
  it('maps the Valhalla body to a Geoapify routing GET with only allow-listed parameters', async () => {
    const res = await worker.fetch(route(), makeEnv());
    expect(res.status).toBe(200);

    const { url, init, headers } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v1/routing');
    expect(init.method).toBe('GET');
    expect(init.body ?? null).toBeNull();
    expect(init.redirect).toBe('manual');
    expect([...headers.keys()]).toEqual(['accept']);

    const p = url.searchParams;
    expect(Object.fromEntries(p)).toEqual({
      waypoints: '37.785,-122.40571|37.7896,-122.40418',
      mode: 'drive',
      units: 'metric',
      lang: 'en',
      details: 'instruction_details',
      format: 'json',
      apiKey: KEY,
      avoid: 'location:37.78612,-122.40499|location:37.7881,-122.4059',
    });
    expect(p.has('api_key')).toBe(false);
    // Not forwarded: Geoapify has no alternates, heading or costing equivalents.
    expect(url.toString()).not.toMatch(/alternates|heading|costing|sightroute/);
  });

  it('maps miles to imperial', async () => {
    await worker.fetch(
      route({ ...ROUTE_BODY, units: 'miles', directions_options: { units: 'miles' } }),
      makeEnv(),
    );
    expect(upstreamCall().url.searchParams.get('units')).toBe('imperial');
  });

  it('maps BCP 47 language tags to the languages Geoapify routing takes', () => {
    expect(routingLang('en-US')).toBe('en');
    expect(routingLang('en-GB')).toBe('en-GB');
    expect(routingLang('fr-CA')).toBe('fr');
    expect(routingLang('pt-BR')).toBe('pt-BR');
    expect(routingLang('xx-YY')).toBe('en');
    expect(routingLang(undefined)).toBe('en');
  });

  it('sends via stops as pass_through, and break stops as Geoapify’s default stopover', async () => {
    const via = {
      ...ROUTE_BODY,
      alternates: undefined,
      locations: [
        ROUTE_BODY.locations[0],
        { lat: 37.787, lon: -122.405, type: 'via' },
        ROUTE_BODY.locations[1],
      ],
    };
    await worker.fetch(route(via), makeEnv());
    const p = upstreamCall().url.searchParams;
    expect(p.get('waypoints')).toBe('37.785,-122.40571|37.787,-122.405|37.7896,-122.40418');
    expect(p.get('intermediate_waypoint_mode')).toBe('pass_through');

    fetchMock.mockClear();
    const stop = { ...via, locations: via.locations.map((l) => ({ ...l, type: 'break' })) };
    await worker.fetch(route(stop), makeEnv());
    expect(upstreamCall().url.searchParams.has('intermediate_waypoint_mode')).toBe(false);
  });

  it('omits avoid when there is nothing to exclude', async () => {
    await worker.fetch(route({ ...ROUTE_BODY, exclude_locations: [] }), makeEnv());
    expect(upstreamCall().url.searchParams.has('avoid')).toBe(false);
    fetchMock.mockClear();
    const { exclude_locations: _omit, ...without } = ROUTE_BODY;
    await worker.fetch(route(without), makeEnv());
    expect(upstreamCall().url.searchParams.has('avoid')).toBe(false);
  });

  it(`rounds avoid points to ${AVOID_DECIMALS} decimals and drops duplicates, keeping the app’s order`, async () => {
    const exclude = [
      { lat: 37.1234561, lon: -122.0000049 },
      { lat: 37.1234559, lon: -122.0000001 }, // same point after rounding
      { lat: 36.5, lon: -121 },
      { lat: 37.1234561, lon: -122.0000049 },
    ];
    await worker.fetch(route({ ...ROUTE_BODY, exclude_locations: exclude }), makeEnv());
    expect(upstreamCall().url.searchParams.get('avoid')).toBe(
      'location:37.12346,-122|location:36.5,-121',
    );
  });

  it(`keeps all ${MAX_EXCLUDE_LOCATIONS} exclusions well under the URL cap`, async () => {
    const many = Array.from({ length: MAX_EXCLUDE_LOCATIONS }, (_, i) => ({
      lat: 37.123456 + i / 1000,
      lon: -122.123456 - i / 1000,
    }));
    await worker.fetch(route({ ...ROUTE_BODY, exclude_locations: many }), makeEnv());
    const { url } = upstreamCall();
    expect(url.searchParams.get('avoid')?.split('|')).toHaveLength(MAX_EXCLUDE_LOCATIONS);
    expect(url.toString().length).toBeLessThan(MAX_ROUTE_URL_LENGTH / 2);
  });

  it('cuts the avoid list to fit the URL cap, keeping the points the app sent first', () => {
    const body = {
      locations: ROUTE_BODY.locations,
      directions_options: { units: 'miles', language: 'en-US' },
      exclude_locations: Array.from({ length: 30 }, (_, i) => ({ lat: 40 + i / 100, lon: -74 })),
    };
    const cfg = { UPSTREAM_BASE: BASE, UPSTREAM_API_KEY: KEY };
    const full = geoapifyRouteUrl(cfg, body);
    expect(full.avoidCount).toBe(30);

    const max = full.url.toString().length - 200;
    const cut = geoapifyRouteUrl(cfg, body, max);
    expect(cut.url.toString().length).toBeLessThanOrEqual(max);
    expect(cut.avoidCount).toBeGreaterThan(0);
    expect(cut.avoidCount).toBeLessThan(30);
    const sent = cut.url.searchParams.get('avoid')?.split('|');
    expect(sent).toEqual(
      body.exclude_locations
        .slice(0, cut.avoidCount)
        .map((p) => `location:${Number(p.lat.toFixed(5))},-74`),
    );
    // One more point would not have fit.
    expect(geoapifyRouteUrl(cfg, body, max + 1000).avoidCount).toBeGreaterThan(cut.avoidCount);
    // The key and the route itself are never cut.
    expect(cut.url.searchParams.get('apiKey')).toBe(KEY);
    expect(cut.url.searchParams.get('waypoints')).toBe(full.url.searchParams.get('waypoints'));
  });

  it('adds tolls, highways and ferries to the avoid list before the excluded points', async () => {
    await worker.fetch(
      route({
        ...ROUTE_BODY,
        costing_options: { auto: { use_ferry: 0, use_tolls: 0, use_highways: 0 } },
      }),
      makeEnv(),
    );
    expect(upstreamCall().url.searchParams.get('avoid')).toBe(
      'tolls|highways|ferries|location:37.78612,-122.40499|location:37.7881,-122.4059',
    );
  });

  it('avoids road features without any excluded points, and only the ones set to 0', async () => {
    const { exclude_locations: _omit, ...without } = ROUTE_BODY;
    await worker.fetch(
      route({ ...without, costing_options: { auto: { use_tolls: 0, use_highways: 0.5 } } }),
      makeEnv(),
    );
    const p = upstreamCall().url.searchParams;
    expect(p.getAll('avoid')).toEqual(['tolls']);
    expect(roadAvoidRules({ auto: { use_tolls: 1, use_ferry: 0 } })).toEqual(['ferries']);
    expect(roadAvoidRules(undefined)).toEqual([]);
  });

  it('never cuts the road-feature rules to fit the URL cap', () => {
    const body = {
      locations: ROUTE_BODY.locations,
      directions_options: { units: 'miles', language: 'en-US' },
      costing_options: { auto: { use_tolls: 0, use_highways: 0, use_ferry: 0 } },
      exclude_locations: Array.from({ length: 30 }, (_, i) => ({ lat: 40 + i / 100, lon: -74 })),
    };
    const cfg = { UPSTREAM_BASE: BASE, UPSTREAM_API_KEY: KEY };
    const full = geoapifyRouteUrl(cfg, body);
    const cut = geoapifyRouteUrl(cfg, body, full.url.toString().length - 200);
    expect(cut.avoidCount).toBeLessThan(30);
    const sent = cut.url.searchParams.get('avoid')?.split('|') ?? [];
    expect(sent.slice(0, 3)).toEqual(['tolls', 'highways', 'ferries']);
    expect(sent).toHaveLength(3 + cut.avoidCount);
    // Even with no room for any point, the road rules stay.
    const none = geoapifyRouteUrl(cfg, body, 0);
    expect(none.avoidCount).toBe(0);
    expect(none.url.searchParams.get('avoid')).toBe('tolls|highways|ferries');
  });

  it('still validates the body before calling Geoapify', async () => {
    const res = await worker.fetch(
      route({ ...ROUTE_BODY, exclude_locations: [{ lat: 'x', lon: 1 }] }),
      makeEnv(),
    );
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('route response', () => {
  async function routeThrough(body: unknown, request = route()): Promise<Response> {
    fetchMock.mockResolvedValueOnce(jsonResponse(body));
    return worker.fetch(request, makeEnv());
  }

  it('returns a Valhalla trip that core parses into the same route', async () => {
    const res = await routeThrough(routeFixture);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
    const json = (await res.json()) as { trip: { units: string; status: number }; id: string };
    expect(json.id).toBe('sightroute');
    expect(json.trip.status).toBe(0);
    expect(json.trip.units).toBe('kilometers');

    const [r, ...rest] = parseValhallaResponse(json);
    expect(rest).toHaveLength(0);
    expect(r!.id).toBe('sightroute-0');
    expect(r!.distanceMeters).toBeCloseTo(480, 6);
    expect(r!.durationSeconds).toBe(81.5);
    expect(r!.shape).toEqual(routeFixture.results[0]!.geometry[0]);
    expect(r!.maneuvers.map((m) => m.type)).toEqual(['depart', 'right', 'left', 'arrive']);
    expect(r!.maneuvers.map((m) => [m.beginShapeIndex, m.endShapeIndex])).toEqual([
      [0, 2],
      [2, 4],
      [4, 7],
      [7, 7],
    ]);
    expect(r!.maneuvers.map((m) => m.lengthMeters)).toEqual([140, 175, 165, 0]);
    expect(r!.maneuvers[1]).toMatchObject({
      instruction: 'Turn right onto Stockton Street.',
      streetNames: ['Stockton Street'],
      verbalPre: 'Turn right onto Stockton Street.',
      verbalPost: 'Continue for 200 meters.',
      timeSeconds: 31.4,
    });
    expect(r!.summary).toBe('Stockton Street, Post Street');
  });

  function imperialResult(distanceUnits: string | undefined): unknown {
    const result = routeFixture.results[0]!;
    return {
      results: [
        {
          ...result,
          units: 'imperial',
          distance_units: distanceUnits,
          distance: 0.298,
          legs: result.legs.map((leg) => ({
            ...leg,
            distance: 0.298,
            steps: leg.steps.map((s) => ({ ...s, distance: s.distance / 1609.344 })),
          })),
        },
      ],
    };
  }

  // The OpenAPI enum says "miles"; the docs' prose says "Miles". Missing or unknown values fall
  // back to the unit system Geoapify reports.
  for (const distanceUnits of ['miles', 'Miles', undefined]) {
    it(`keeps miles as miles (imperial, distance_units ${String(distanceUnits)})`, async () => {
      const res = await routeThrough(imperialResult(distanceUnits));
      const json = (await res.json()) as { trip: { units: string } };
      expect(json.trip.units).toBe('miles');
      const [r] = parseValhallaResponse(json);
      expect(r!.distanceMeters).toBeCloseTo(0.298 * 1609.344, 6);
      expect(r!.maneuvers[1]!.lengthMeters).toBeCloseTo(175, 6);
    });
  }

  it('reads "Meters" as meters whatever the unit system says', async () => {
    const result = routeFixture.results[0]!;
    const res = await routeThrough({
      results: [{ ...result, units: 'imperial', distance_units: 'Meters' }],
    });
    const json = (await res.json()) as { trip: { units: string } };
    expect(json.trip.units).toBe('kilometers');
    expect(parseValhallaResponse(json)[0]!.distanceMeters).toBeCloseTo(480, 6);
  });

  it('keeps every leg, with maneuver indexes that core offsets onto the whole shape', async () => {
    const result = routeFixture.results[0]!;
    const leg1 = result.geometry[0]!.slice(0, 5);
    const leg2 = result.geometry[0]!.slice(4);
    const steps = result.legs[0]!.steps;
    const twoLegs = {
      results: [
        {
          ...result,
          legs: [
            {
              distance: 315,
              time: 53.5,
              steps: [
                steps[0],
                steps[1],
                { ...steps[3], from_index: 4, to_index: 4, instruction: { text: 'Stop.' } },
              ],
            },
            {
              distance: 165,
              time: 28,
              steps: [
                { ...steps[2], from_index: 0, to_index: 3, instruction: { text: 'Drive on.' } },
                { ...steps[3], from_index: 3, to_index: 3 },
              ],
            },
          ],
          geometry: [leg1, leg2],
        },
      ],
    };
    const [r] = parseValhallaResponse(await (await routeThrough(twoLegs)).json());
    expect(r!.shape).toEqual(result.geometry[0]);
    // Steps without an instruction type: start on a leg's first step, arrive on its last.
    expect(r!.maneuvers.map((m) => m.type)).toEqual([
      'depart',
      'right',
      'arrive',
      'depart',
      'arrive',
    ]);
    expect(r!.maneuvers.map((m) => [m.beginShapeIndex, m.endShapeIndex])).toEqual([
      [0, 2],
      [2, 4],
      [4, 4],
      [4, 7],
      [7, 7],
    ]);
  });

  it('uses a leg’s polyline6 when the result has no geometry', async () => {
    const result = routeFixture.results[0]!;
    const { geometry: _omit, ...rest } = result;
    const encoded = {
      results: [
        {
          ...rest,
          legs: result.legs.map((leg, i) => ({
            ...leg,
            polyline6: encodePolyline(result.geometry[i]!, 6),
          })),
        },
      ],
    };
    const [r] = parseValhallaResponse(await (await routeThrough(encoded)).json());
    expect(r!.shape).toEqual(result.geometry[0]);
  });

  it('encodes shapes the way core decodes them', () => {
    const pts = [
      { lat: 37.123456, lon: -122.654321 },
      { lat: -33.8, lon: 151.2 },
      { lat: 0, lon: 0 },
    ];
    expect(decodePolyline(encodePolyline(pts, 6), 6)).toEqual(pts);
  });

  it('maps Geoapify maneuver names to Valhalla types, with a fallback for unknown names', () => {
    const cases: Array<[string, number]> = [
      ['StartAt', 1],
      ['StartAtLeft', 3],
      ['DestinationReached', 4],
      ['DestinationReachedLeft', 6],
      ['Straight', 8],
      ['SlightRight', 9],
      ['Right', 10],
      ['SharpRight', 11],
      ['TurnAroundRight', 12],
      ['TurnAroundLeft', 13],
      ['SharpLeft', 14],
      ['Left', 15],
      ['SlightLeft', 16],
      ['ExitRight', 20],
      ['ExitLeft', 21],
      ['StayRight', 23],
      ['StayLeft', 24],
      ['Merge', 25],
      ['Roundabout', 26],
      ['FerryEnter', 28],
      ['MergeRight', 37],
      ['MergeLeft', 38],
    ];
    for (const [name, code] of cases) expect(valhallaManeuverType(name, 3, 9), name).toBe(code);
    expect(valhallaManeuverType('Teleport', 0, 3)).toBe(1);
    expect(valhallaManeuverType('Teleport', 2, 3)).toBe(4);
    expect(valhallaManeuverType('Teleport', 1, 3)).toBe(0);
    expect(valhallaManeuverType('toString', 1, 3)).toBe(0);
    expect(valhallaManeuverType(undefined, 1, 3)).toBe(0);
  });

  it('returns 502 for a 200 it cannot translate, never a body the app cannot parse', async () => {
    const bad = [
      'not json',
      { features: [] },
      { results: [{ legs: [] }] },
      { results: [{ ...routeFixture.results[0], distance: 'far' }] },
      { results: [{ ...routeFixture.results[0], geometry: [[{ lon: 'x', lat: 1 }]] }] },
      {
        results: [
          {
            ...routeFixture.results[0],
            legs: [{ ...routeFixture.results[0]!.legs[0], steps: [{ from_index: -1 }] }],
          },
        ],
      },
    ];
    for (const body of bad) {
      fetchMock.mockResolvedValueOnce(
        new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 }),
      );
      const res = await worker.fetch(route(), makeEnv());
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(502);
      expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
    }
  });
});

describe('no route and upstream failures', () => {
  it('maps a Geoapify "no route" 400 to upstream_rejected with a Valhalla no-route code', async () => {
    const messages = [
      'Unable to find a route between waypoints',
      'No path could be found for input',
      'Route not found',
      'Could not find a route between the locations.',
      // Geoapify's routing how-to and Valhalla's errors 170 and 171.
      'No suitable edges near location. Please check waypoint coordinate order (lat/lon).',
      'Locations are in unconnected regions. Go check/edit the map at osm.org',
    ];
    for (const message of messages) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ statusCode: 400, error: 'Bad Request', message }, 400),
      );
      const res = await worker.fetch(diagRoute(), makeEnv({ DIAG_TOKEN: DIAG }));
      expect(res.status, message).toBe(400);
      expect(await res.json()).toEqual({
        error: 'upstream_rejected',
        code: NO_ROUTE_CODE,
        detail: `geoapify HTTP 400: ${message}`,
      });
    }
    expect(isValhallaNoRouteCode(NO_ROUTE_CODE)).toBe(true);
  });

  it('maps a 200 with no results to no route', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ results: [], properties: {} }));
    const res = await worker.fetch(diagRoute(), makeEnv({ DIAG_TOKEN: DIAG }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'upstream_rejected', code: NO_ROUTE_CODE });
  });

  it('keeps a Valhalla error_code if Geoapify passes one through', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error_code: 171, message: 'x' }, 400));
    const res = await worker.fetch(diagRoute(), makeEnv({ DIAG_TOKEN: DIAG }));
    expect(await res.json()).toEqual({
      error: 'upstream_rejected',
      code: 171,
      detail: 'geoapify HTTP 400: x',
    });
  });

  it('maps other 400s to upstream_rejected without a code, and never echoes the body or key', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          statusCode: 400,
          error: 'Bad Request',
          message: `"waypoints" is required (https://api.geoapify.com/v1/routing?apiKey=${KEY})`,
        },
        400,
      ),
    );
    const res = await worker.fetch(diagRoute(), makeEnv({ DIAG_TOKEN: DIAG }));
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      error: 'upstream_rejected',
      detail: 'geoapify HTTP 400: "waypoints" is required (<url>',
    });
    expect(text).not.toContain(KEY);
  });

  it('sends no detail as the app asks: without the diagnostics header or DIAG_TOKEN', async () => {
    const cases: Array<[Request, Env]> = [
      [route(), makeEnv()],
      [route(), makeEnv({ DIAG_TOKEN: DIAG })],
      [diagRoute(), makeEnv()],
      [
        req('/v1/route', {
          method: 'POST',
          body: JSON.stringify(ROUTE_BODY),
          headers: { 'X-Sightroute-Diagnostics': 'wrong' },
        }),
        makeEnv({ DIAG_TOKEN: DIAG }),
      ],
    ];
    for (const [request, env] of cases) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ statusCode: 400, message: `bad input ${KEY}` }, 400),
      );
      const res = await worker.fetch(request, env);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'upstream_rejected' });
    }
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ statusCode: 400, message: 'Route not found' }, 400),
    );
    const noRoute = await worker.fetch(route(), makeEnv({ DIAG_TOKEN: DIAG }));
    expect(await noRoute.json()).toEqual({ error: 'upstream_rejected', code: NO_ROUTE_CODE });
  });

  it('keeps the key, URLs and coordinates out of the detail, and cuts it short', async () => {
    const message = `bad ${KEY} apiKey=${KEY} at 37.79549,-122.39368 ${'x '.repeat(300)}`;
    fetchMock.mockResolvedValueOnce(jsonResponse({ statusCode: 400, message }, 400));
    const res = await worker.fetch(diagRoute(), makeEnv({ DIAG_TOKEN: DIAG }));
    const { detail } = (await res.json()) as { detail: string };
    expect(detail.startsWith('geoapify HTTP 400: bad <key> apiKey=<key> at <n>,<n> x x')).toBe(
      true,
    );
    expect(detail).toHaveLength(200);
  });

  it('leaves input errors and distance limits without a no-route code', async () => {
    const messages = [
      'Insufficient number of locations provided',
      'Failed to parse location',
      '"waypoints[0]" does not match any of the allowed types',
      'Too long distance between locations. Distance should not exceed 300000 meters.',
    ];
    for (const message of messages) {
      fetchMock.mockResolvedValueOnce(jsonResponse({ statusCode: 400, message }, 400));
      const res = await worker.fetch(route(), makeEnv());
      expect(await res.json(), message).not.toHaveProperty('code');
    }
  });

  it('returns 502 when Geoapify is down, times out or refuses our key or quota', async () => {
    const failures: Array<() => Promise<Response>> = [
      async () => {
        throw new TypeError('network down');
      },
      async () => {
        throw new DOMException('timed out', 'TimeoutError');
      },
      async () => new Response(`boom ${BASE}/v1/routing?apiKey=${KEY}`, { status: 500 }),
      async () => jsonResponse({ statusCode: 401, message: 'Invalid apiKey' }, 401),
      async () => jsonResponse({ statusCode: 429, message: 'Quota exceeded' }, 429),
    ];
    for (const failure of failures) {
      fetchMock.mockImplementationOnce(failure);
      const res = await worker.fetch(route(), makeEnv());
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(text).toBe(JSON.stringify({ error: 'upstream_unavailable' }));
      expect(text).not.toContain(KEY);
    }
  });

  it('returns 502 for geocoding when Geoapify is down', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network down'));
    const res = await worker.fetch(req('/v1/autocomplete?text=coffee'), makeEnv());
    expect(res.status).toBe(502);
  });
});

describe('geocoding', () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(autocompleteFixture));
  });

  it('sends autocomplete text, the rounded bias as lon,lat, the US filter, lang and limit', async () => {
    const res = await worker.fetch(
      req('/v1/autocomplete?text=blue%20bottle&lat=37.774929&lon=-122.419416&apiKey=attacker'),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { url, init, headers } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v1/geocode/autocomplete');
    expect(init.method).toBe('GET');
    expect([...headers.keys()]).toEqual(['accept']);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      text: 'blue bottle',
      bias: 'proximity:-122.42,37.77',
      filter: 'countrycode:us',
      lang: 'en',
      limit: '10',
      format: 'geojson',
      apiKey: KEY,
    });
    expect(url.searchParams.getAll('apiKey')).toEqual([KEY]);
    expect(url.toString()).not.toContain('774929');
  });

  it('maps /v1/search to the search endpoint, without a bias when none is given', async () => {
    await worker.fetch(req('/v1/search?text=library'), makeEnv());
    const { url } = upstreamCall();
    expect(url.pathname).toBe('/v1/geocode/search');
    expect(url.searchParams.has('bias')).toBe(false);
    expect(url.searchParams.get('filter')).toBe('countrycode:us');
  });

  it('sends reverse lat/lon capped at 4 decimals, with the parameters reverse takes', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(reverseFixture));
    await worker.fetch(req('/v1/reverse?lat=42.365344&lon=-71.052655'), makeEnv());
    const { url } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v1/geocode/reverse');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      lat: '42.3653',
      lon: '-71.0527',
      countrycodes: 'us',
      lang: 'en',
      limit: '1',
      format: 'geojson',
      apiKey: KEY,
    });
  });

  it('returns Pelias-like features that core parses into places', async () => {
    const res = await worker.fetch(req('/v1/autocomplete?text=blue'), makeEnv());
    const json = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(['features', 'type']);
    expect(JSON.stringify(json)).not.toMatch(/timezone|rank|query|datasource/);

    const places = parsePeliasFeatures(json);
    expect(places).toEqual([
      {
        id: autocompleteFixture.features[0]!.properties.place_id,
        name: 'Blue Bottle Coffee',
        label: 'Blue Bottle Coffee, 66 Mint Plaza, San Francisco, CA 94102',
        lat: 37.7825483,
        lon: -122.4079073,
        category: 'catering.cafe',
      },
      {
        id: autocompleteFixture.features[1]!.properties.place_id,
        name: '1355 Market Street',
        label: '1355 Market Street, San Francisco, CA 94103',
        lat: 37.7766432,
        lon: -122.4172394,
        category: 'address',
      },
      {
        id: autocompleteFixture.features[2]!.properties.place_id,
        name: 'Oakland',
        label: 'Oakland, CA',
        lat: 37.8044557,
        lon: -122.2713563,
        category: 'locality',
      },
    ]);
  });

  it('maps a reverse result to the place core reads first', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(reverseFixture));
    const res = await worker.fetch(req('/v1/reverse?lat=42.3653&lon=-71.0527'), makeEnv());
    const [place] = parsePeliasFeatures(await res.json());
    expect(place).toMatchObject({
      name: 'Old Saint Stephens Church',
      label: 'Old Saint Stephens Church, 24 Clark Street, Boston, MA 02109',
      lat: 42.3653541,
      lon: -71.0526773,
      category: 'venue',
    });
  });

  it('skips features without a point or any name, and takes the point from geometry if needed', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { lat: 1, lon: 2 }, geometry: null },
          { type: 'Feature', properties: { name: 'Nowhere' } },
          {
            type: 'Feature',
            properties: { name: 'Geometry only' },
            geometry: { type: 'Point', coordinates: [-100.5, 40.25] },
          },
          null,
        ],
      }),
    );
    const res = await worker.fetch(req('/v1/search?text=x'), makeEnv());
    expect(parsePeliasFeatures(await res.json())).toEqual([
      {
        id: '40.25,-100.5',
        name: 'Geometry only',
        label: 'Geometry only',
        lat: 40.25,
        lon: -100.5,
      },
    ]);
  });

  it('maps a geocoding 400 to upstream_rejected (the app shows no results) and junk to 502', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ statusCode: 400, message: 'bad' }, 400));
    const rejected = await worker.fetch(req('/v1/search?text=x'), makeEnv());
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: 'upstream_rejected' });

    fetchMock.mockResolvedValueOnce(jsonResponse({ results: [] }));
    const junk = await worker.fetch(req('/v1/search?text=x'), makeEnv());
    expect(junk.status).toBe(502);
  });
});

describe('places (category search)', () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(placesFixture));
  });

  it('sends the mapped categories, a circle and proximity around the rounded point, and a limit of 20', async () => {
    const res = await worker.fetch(
      req('/v1/places?category=gas&lat=37.774929&lon=-122.419416&apiKey=attacker&limit=500'),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    const { url, init, headers } = upstreamCall();
    expect(url.origin + url.pathname).toBe('https://api.geoapify.com/v2/places');
    expect(init.method).toBe('GET');
    expect([...headers.keys()]).toEqual(['accept']);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      categories: 'service.vehicle.fuel',
      filter: `circle:-122.42,37.77,${PLACES_RADIUS_METERS}`,
      bias: 'proximity:-122.42,37.77',
      limit: '20',
      lang: 'en',
      apiKey: KEY,
    });
    // One credit per 20 places: never ask for more.
    expect(PLACES_LIMIT).toBe(20);
  });

  it('maps every app category to Geoapify categories', async () => {
    expect(Object.keys(GEOAPIFY_PLACE_CATEGORIES).sort()).toEqual([...PLACE_CATEGORIES].sort());
    const sent: Record<string, string | null> = {};
    for (const category of PLACE_CATEGORIES) {
      fetchMock.mockClear();
      await worker.fetch(req(`/v1/places?category=${category}&lat=40.7&lon=-74`), makeEnv());
      sent[category] = upstreamCall().url.searchParams.get('categories');
    }
    expect(sent).toEqual({
      gas: 'service.vehicle.fuel',
      food: 'catering.restaurant,catering.fast_food',
      coffee: 'catering.cafe',
      ev_charging: 'service.vehicle.charging_station',
      parking: 'parking.cars',
      groceries: 'commercial.supermarket',
    });
  });

  it('returns US places only, as Pelias-like features core parses, tagged with the category', async () => {
    const res = await worker.fetch(req('/v1/places?category=gas&lat=37.77&lon=-122.42'), makeEnv());
    const body = (await res.json()) as { features: Array<{ properties: Record<string, unknown> }> };
    expect(body.features).toHaveLength(2);
    // Raw OSM tags, contact details and Geoapify's distance from the rounded point are dropped.
    for (const f of body.features) {
      expect(Object.keys(f.properties).sort()).toEqual(['category', 'gid', 'label', 'name']);
    }
    expect(parsePeliasFeatures(body)).toEqual([
      {
        id: '51a8c64b3789a65ec059f4fdd478e9e24240f00103f9015c5c7d0b00000000',
        name: 'Shell',
        label: 'Shell, 1298 Mission Street, San Francisco, CA 94103',
        lat: 37.7765,
        lon: -122.4155,
        category: 'gas',
      },
      {
        id: '51e3c798bb96a65ec059c5feb27bbbe14240f00103f901b168dd3a00000000',
        name: '500 Valencia Street',
        label: '500 Valencia Street, San Francisco, CA 94110',
        lat: 37.7651,
        lon: -122.4218,
        category: 'gas',
      },
    ]);
  });

  it('refuses an unknown category or a missing point without calling Geoapify', async () => {
    const bad = [
      '/v1/places?lat=37.77&lon=-122.42',
      '/v1/places?category=service.vehicle.fuel&lat=37.77&lon=-122.42',
      '/v1/places?category=GAS&lat=37.77&lon=-122.42',
      '/v1/places?category=gas',
      '/v1/places?category=gas&lat=37.77',
      '/v1/places?category=gas&lat=91&lon=0',
      '/v1/places?category=gas&lat=x&lon=0',
      // On Earth but outside the US.
      '/v1/places?category=gas&lat=51.51&lon=-0.13',
    ];
    const codes: string[] = [];
    for (const path of bad) {
      const res = await worker.fetch(req(path), makeEnv());
      expect(res.status, path).toBe(400);
      codes.push(((await res.json()) as { error: string }).error);
    }
    expect(codes).toEqual([
      'invalid_category',
      'invalid_category',
      'invalid_category',
      'invalid_coordinates',
      'invalid_coordinates',
      'invalid_coordinates',
      'invalid_coordinates',
      'invalid_coordinates',
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('needs the app token and counts against the rate limit, like search', async () => {
    const path = '/v1/places?category=gas&lat=37.77&lon=-122.42';
    expect((await worker.fetch(new Request(`${ORIGIN}${path}`), makeEnv())).status).toBe(401);
    const limited = await worker.fetch(
      req(path),
      makeEnv({ RL: { limit: async () => ({ success: false }) } } as Partial<Env>),
    );
    expect(limited.status).toBe(429);
    const post = await worker.fetch(req(path, { method: 'POST' }), makeEnv());
    expect(post.status).toBe(405);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps Geoapify failures to 502 or upstream_rejected, never echoing the key', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ statusCode: 500, message: KEY }, 500));
    const down = await worker.fetch(
      req('/v1/places?category=gas&lat=37.77&lon=-122.42'),
      makeEnv(),
    );
    expect(down.status).toBe(502);
    expect(await down.text()).not.toContain(KEY);

    fetchMock.mockResolvedValueOnce(jsonResponse({ statusCode: 400, message: KEY }, 400));
    const rejected = await worker.fetch(
      req('/v1/places?category=gas&lat=37.77&lon=-122.42'),
      makeEnv(),
    );
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: 'upstream_rejected' });

    fetchMock.mockResolvedValueOnce(jsonResponse({ nope: true }));
    const junk = await worker.fetch(
      req('/v1/places?category=gas&lat=37.77&lon=-122.42'),
      makeEnv(),
    );
    expect(junk.status).toBe(502);
  });

  it('answers 502 in valhalla mode, which has no category search, without calling out', async () => {
    const res = await worker.fetch(
      req('/v1/places?category=gas&lat=37.77&lon=-122.42'),
      makeEnv({ PROVIDER: 'valhalla' }),
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'upstream_unavailable' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('trips with stops', () => {
  /**
   * Bodies the released apps send (0.2.1, and 0.3.0 with Route options and speed limits): two
   * break locations. The upstream URL must stay byte for byte what it was before stops existed.
   */
  const V021_BODY = { ...ROUTE_BODY, units: 'miles', directions_options: { units: 'miles' } };
  const V030_BODY = {
    ...V021_BODY,
    directions_options: { units: 'miles', language: 'en-US' },
    speed_limits: true,
    costing_options: { auto: { use_tolls: 0, use_ferry: 0 } },
  };

  it('sends the same upstream URL as before for the two-location bodies of 0.2.1 and 0.3.0', async () => {
    await worker.fetch(route(V021_BODY), makeEnv());
    await worker.fetch(route(V030_BODY), makeEnv());
    expect(upstreamCall(0).url.toString()).toBe(
      'https://api.geoapify.com/v1/routing?waypoints=37.785%2C-122.40571%7C37.7896%2C-122.40418&mode=drive&units=imperial&lang=en&details=instruction_details&format=json&apiKey=secret-geoapify-key&avoid=location%3A37.78612%2C-122.40499%7Clocation%3A37.7881%2C-122.4059',
    );
    expect(upstreamCall(1).url.toString()).toBe(
      'https://api.geoapify.com/v1/routing?waypoints=37.785%2C-122.40571%7C37.7896%2C-122.40418&mode=drive&units=imperial&lang=en&details=instruction_details%2Croute_details&format=json&apiKey=secret-geoapify-key&avoid=tolls%7Cferries%7Clocation%3A37.78612%2C-122.40499%7Clocation%3A37.7881%2C-122.4059',
    );
  });

  const stop = (i: number) => ({ lat: 37.786 + i / 1000, lon: -122.405, type: 'break' });
  const withStops = (n: number) => ({
    ...ROUTE_BODY,
    alternates: undefined,
    locations: [
      ROUTE_BODY.locations[0],
      ...Array.from({ length: n }, (_, i) => stop(i)),
      ROUTE_BODY.locations[1],
    ],
  });

  it(`sends up to ${MAX_TRIP_STOPS} stops as stopover waypoints, in order`, async () => {
    const res = await worker.fetch(route(withStops(MAX_TRIP_STOPS)), makeEnv());
    expect(res.status).toBe(200);
    const p = upstreamCall().url.searchParams;
    expect(p.get('waypoints')).toBe(
      '37.785,-122.40571|37.786,-122.405|37.787,-122.405|37.788,-122.405|37.7896,-122.40418',
    );
    expect(p.has('intermediate_waypoint_mode')).toBe(false);
    expect(p.get('avoid')).toBe('location:37.78612,-122.40499|location:37.7881,-122.4059');
  });

  it(`refuses more than ${MAX_LOCATIONS} locations without calling Geoapify`, async () => {
    expect(MAX_LOCATIONS).toBe(MAX_TRIP_STOPS + 2);
    const res = await worker.fetch(route(withStops(MAX_TRIP_STOPS + 1)), makeEnv());
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_request' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns one Valhalla leg per Geoapify leg, which core reads as the legs of the trip', async () => {
    const result = routeFixture.results[0]!;
    const twoLegs = {
      results: [
        {
          ...result,
          legs: [result.legs[0], result.legs[0]],
          geometry: [result.geometry[0], result.geometry[0]],
        },
      ],
    };
    fetchMock.mockResolvedValueOnce(jsonResponse(twoLegs));
    const res = await worker.fetch(route(withStops(1)), makeEnv());
    expect(res.status).toBe(200);
    const json = (await res.json()) as { trip: { legs: unknown[] } };
    expect(json.trip.legs).toHaveLength(2);
    const [r] = parseValhallaResponse(json);
    expect(r!.legs).toHaveLength(2);
    expect(r!.legs![1]!.endShapeIndex).toBe(r!.shape.length - 1);
  });
  it('translates Geoapify’s own two-leg example (OpenAPI spec 1.2.2) into one trip with two legs', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(twoLegFixture));
    const res = await worker.fetch(route(withStops(1)), makeEnv());
    expect(res.status).toBe(200);
    const [r] = parseValhallaResponse(await res.json());
    const geometry = twoLegFixture.results[0]!.geometry;
    // Geometry comes per leg, and step indexes restart in each leg.
    expect(r!.shape).toHaveLength(geometry[0]!.length + geometry[1]!.length - 1);
    expect(r!.legs!.map((l) => l.endShapeIndex)).toEqual([
      geometry[0]!.length - 1,
      r!.shape.length - 1,
    ]);
    // The first leg ends in an arrival at the stop, and the second starts there.
    const atStop = r!.maneuvers.findIndex((m) => m.type === 'arrive');
    expect(r!.maneuvers[atStop]!.beginShapeIndex).toBe(geometry[0]!.length - 1);
    expect(atStop).toBeLessThan(r!.maneuvers.length - 1);
    expect(r!.maneuvers.at(-1)!.type).toBe('arrive');
  });
});

describe('Spanish', () => {
  const V021 = { ...ROUTE_BODY, units: 'miles', directions_options: { units: 'miles' } };
  const V030 = { ...V021, directions_options: { units: 'miles', language: 'en-US' } };
  const ES = {
    ...ROUTE_BODY,
    units: 'miles',
    language: 'es-US',
    directions_options: { units: 'miles', language: 'es-US' },
  };

  beforeEach(() => {
    fetchMock.mockImplementation(async () => jsonResponse(routeFixture));
  });

  it('asks Geoapify for Spanish directions only when the app sends a Spanish language tag', async () => {
    await worker.fetch(route(V021), makeEnv());
    await worker.fetch(route(V030), makeEnv());
    await worker.fetch(route(ES), makeEnv());
    expect(upstreamCall(0).url.searchParams.get('lang')).toBe('en');
    expect(upstreamCall(1).url.searchParams.get('lang')).toBe('en');
    expect(upstreamCall(2).url.searchParams.get('lang')).toBe('es');
    // Spanish changes nothing else about the URL.
    const swap = (u: URL) => u.toString().replace('lang=es', 'lang=en');
    expect(swap(upstreamCall(2).url)).toBe(upstreamCall(1).url.toString());
  });

  it('keeps the upstream URL of every geocoding and places request without lang the same', async () => {
    fetchMock.mockImplementation(async () => jsonResponse(autocompleteFixture));
    for (const path of [
      '/v1/autocomplete?text=cafe&lat=37.77&lon=-122.42',
      '/v1/search?text=cafe',
      '/v1/reverse?lat=42.3653&lon=-71.0527',
      '/v1/places?category=gas&lat=37.77&lon=-122.42',
      // Not Spanish: ignored, as any other parameter is.
      '/v1/autocomplete?text=cafe&lat=37.77&lon=-122.42&lang=en',
      '/v1/autocomplete?text=cafe&lat=37.77&lon=-122.42&lang=fr',
    ]) {
      await worker.fetch(req(path), makeEnv());
    }
    const urls = fetchMock.mock.calls.map((_, i) => upstreamCall(i).url);
    for (const u of urls) expect(u.searchParams.get('lang')).toBe('en');
    expect(urls[4]!.toString()).toBe(urls[0]!.toString());
    expect(urls[5]!.toString()).toBe(urls[0]!.toString());
  });

  it('passes lang=es to autocomplete, search, reverse and places, and nothing else changes', async () => {
    const paths = [
      '/v1/autocomplete?text=cafe&lat=37.77&lon=-122.42',
      '/v1/search?text=cafe',
      '/v1/reverse?lat=42.3653&lon=-71.0527',
      '/v1/places?category=gas&lat=37.77&lon=-122.42',
    ];
    for (const path of paths) await worker.fetch(req(path), makeEnv());
    for (const path of paths) await worker.fetch(req(`${path}&lang=es`), makeEnv());
    for (let i = 0; i < paths.length; i++) {
      const en = upstreamCall(i).url;
      const es = upstreamCall(i + paths.length).url;
      expect(es.searchParams.get('lang')).toBe('es');
      expect(es.toString().replace('lang=es', 'lang=en')).toBe(en.toString());
    }
  });
});
