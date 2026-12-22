/**
 * Speed limits through the relay: the app's opt-in `speed_limits` flag adds Geoapify's
 * `route_details`, and the per-segment steps that come back are folded into the same maneuvers
 * as without it, with the limits as shape-index spans core reads into `Route.speedLimits`.
 *
 * `geoapify-route-details.json` is hand-built from the Routing API's documented RouteStep fields
 * (OpenAPI 1.2.2): the `geoapify-route.json` trip split into road segments, where segments that
 * need no turn have no `instruction`. It is not a recorded live response.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseValhallaResponse } from '../../../packages/core/src/index';
import { geoapifyRouteUrl, kmhToPostedMph } from '../src/geoapify';
import worker, { type Env } from '../src/index';
import { sanitizeRouteBody } from '../src/sanitize';
import detailsFixture from './fixtures/geoapify-route-details.json';
import routeFixture from './fixtures/geoapify-route.json';

const TOKEN = 'test-app-token';
const BASE = 'https://api.geoapify.com';

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    PROVIDER: 'geoapify',
    UPSTREAM_BASE: BASE,
    UPSTREAM_API_KEY: 'secret-geoapify-key',
    APP_TOKEN: TOKEN,
    RL: { limit: async () => ({ success: true }) },
    RL_COSTLY: { limit: async () => ({ success: true }) },
    ...overrides,
  } as Env;
}

const BODY = {
  locations: [
    { lat: 37.785, lon: -122.40571, type: 'break' },
    { lat: 37.7896, lon: -122.40418, type: 'break' },
  ],
  costing: 'auto',
  units: 'kilometers',
  directions_options: { units: 'kilometers', language: 'en-US' },
  id: 'sightroute',
};

function route(body: unknown): Request {
  return new Request('https://relay.example/v1/route', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'X-Sightroute-Client': TOKEN },
  });
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

function respond(body: unknown): void {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }),
  );
}

function calledUrl(): URL {
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('fetch was not called');
  const [input] = call;
  return new URL(input instanceof Request ? input.url : String(input));
}

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('speed limit request', () => {
  it('asks Geoapify for route_details only when the app sends speed_limits: true', () => {
    const cfg = makeEnv();
    const plain = geoapifyRouteUrl(cfg, sanitizeRouteBody(JSON.stringify(BODY))).url;
    expect(plain.searchParams.get('details')).toBe('instruction_details');
    const asked = geoapifyRouteUrl(
      cfg,
      sanitizeRouteBody(JSON.stringify({ ...BODY, speed_limits: true })),
    ).url;
    expect(asked.searchParams.get('details')).toBe('instruction_details,route_details');
  });

  it('accepts only a literal true', () => {
    for (const value of ['true', 1, { yes: true }, false, null]) {
      expect(
        sanitizeRouteBody(JSON.stringify({ ...BODY, speed_limits: value })),
      ).not.toHaveProperty('speed_limits');
    }
  });

  it('does not pass the flag to a Valhalla server', async () => {
    respond({ trip: {} });
    const env = makeEnv({ PROVIDER: 'valhalla', UPSTREAM_BASE: 'https://valhalla.example' });
    await worker.fetch(route({ ...BODY, speed_limits: true, road_classes: true }), env);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('speed_limits');
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('road_classes');
  });
});

describe('speed limit response', () => {
  async function through(body: unknown) {
    respond(body);
    const res = await worker.fetch(route({ ...BODY, speed_limits: true }), makeEnv());
    expect(res.status).toBe(200);
    expect(calledUrl().searchParams.get('details')).toContain('route_details');
    return (await res.json()) as {
      trip: { legs: { speed_limits?: unknown[] }[] };
    };
  }

  it('folds segment steps into the same maneuvers as without route_details', async () => {
    const json = await through(detailsFixture);
    respond(routeFixture);
    const plainRes = await worker.fetch(route(BODY), makeEnv());
    const [withDetails] = parseValhallaResponse(json);
    const [plain] = parseValhallaResponse(await plainRes.json());

    const shape = (r: typeof plain) =>
      r!.maneuvers.map((m) => ({
        ...m,
        lengthMeters: Math.round(m.lengthMeters * 1000) / 1000,
        timeSeconds: Math.round(m.timeSeconds * 1000) / 1000,
      }));
    expect(shape(withDetails)).toEqual(shape(plain));
    expect(withDetails!.shape).toEqual(plain!.shape);
    expect(plain!.speedLimits).toBeUndefined();
  });

  it('turns per-segment limits into merged spans, with a gap where the limit is unknown', async () => {
    const json = await through(detailsFixture);
    expect(json.trip.legs[0]!.speed_limits).toEqual([
      { begin_shape_index: 0, end_shape_index: 3, speed_limit: 40, unit: 'km/h' },
      { begin_shape_index: 4, end_shape_index: 7, speed_limit: 30, unit: 'km/h' },
    ]);
    const [r] = parseValhallaResponse(json);
    expect(r!.speedLimits).toEqual([
      { beginShapeIndex: 0, endShapeIndex: 3, value: 40, unit: 'kmh' },
      { beginShapeIndex: 4, endShapeIndex: 7, value: 30, unit: 'kmh' },
    ]);
  });

  it('converts limits to posted mph when the result is in miles', async () => {
    // Geoapify answers in km/h whatever `units` asks for: on I-5 (posted 70 mph) it said 113 for
    // both units=imperial and units=metric (relay smoke test, 2026-12-20).
    const result = detailsFixture.results[0]!;
    const json = await through({
      results: [{ ...result, units: 'imperial', distance_units: 'miles', distance: 0.298 }],
    });
    const [r] = parseValhallaResponse(json);
    expect(r!.speedLimits).toEqual([
      { beginShapeIndex: 0, endShapeIndex: 3, value: 25, unit: 'mph' },
      { beginShapeIndex: 4, endShapeIndex: 7, value: 20, unit: 'mph' },
    ]);
  });

  it('rounds km/h to the US posted limit it came from', () => {
    // The values Geoapify returned on I-5 and in San Francisco.
    expect([113, 89, 80, 72, 48, 40].map(kmhToPostedMph)).toEqual([70, 55, 50, 45, 30, 25]);
  });

  it('leaves out missing, zero and implausible limits instead of guessing', async () => {
    const result = detailsFixture.results[0]!;
    const steps = result.legs[0]!.steps.map((s, i) => ({
      ...s,
      speed_limit: [0, -5, 400, Number.NaN, 'fast', undefined, undefined][i],
    }));
    const json = await through({
      results: [{ ...result, legs: [{ ...result.legs[0]!, steps }] }],
    });
    expect(json.trip.legs[0]).not.toHaveProperty('speed_limits');
    const [r] = parseValhallaResponse(json);
    expect(r!.speedLimits).toBeUndefined();
    expect(r!.maneuvers).toHaveLength(4);
  });
});
