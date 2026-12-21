/**
 * How many routing requests (Geoapify calls) a plan costs, on the planner test fixtures' straight
 * 2 km lanes. These pin the planner's existing early exits (a camera-free route ends the search,
 * nothing new to exclude ends it) and measure what `memoizeRouteProvider` saves when the route
 * preview plans the fastest route and the Privacy route for the same trip.
 */

import { describe, expect, it } from 'vitest';
import { destinationPoint, haversineMeters } from '../src/geo';
import { memoizeRouteProvider, planRoutes } from '../src/planner';
import { CameraIndex } from '../src/spatial';
import type { Camera, LatLng, Route, RouteProvider, RouteRequest } from '../src/types';

const O = { lat: 40, lon: -75 };
const D = destinationPoint(O, 0, 2000);
const req: RouteRequest = { origin: O, destination: D, units: 'imperial' };

function lane(id: string, east: number, durationSeconds: number): Route {
  const base = destinationPoint(O, 90, east);
  const shape = Array.from({ length: 21 }, (_, i) => destinationPoint(base, 0, i * 100));
  return { id, shape, distanceMeters: 2000, durationSeconds, maneuvers: [], summary: id };
}

function camOn(id: string, east: number, north: number): Camera {
  const p = destinationPoint(destinationPoint(O, 90, east), 0, north);
  return { id, lat: p.lat, lon: p.lon, type: 'alpr' };
}

function countingProvider(
  respond: (r: RouteRequest) => Route[],
): RouteProvider & { calls: RouteRequest[] } {
  const calls: RouteRequest[] = [];
  return {
    calls,
    async route(r) {
      calls.push(r);
      return respond(r);
    },
  };
}

/** The planner excludes the point on the route beside a camera; these cameras sit on the lane. */
const excludesCam = (r: RouteRequest, c: Camera): boolean =>
  (r.excludeLocations ?? []).some((p: LatLng) => haversineMeters(p, c) < 5);

/**
 * A camera-dense city: lane k (k*200 m east) has camera k on it. Each request returns the lane
 * just past the cameras excluded so far, so every detour meets one new camera until `freeAt`.
 */
function denseCity(freeAt: number) {
  const cams = Array.from({ length: freeAt }, (_, k) => camOn(`c${k}`, k * 200, 1000));
  const provider = countingProvider((r) => {
    let k = 0;
    while (k < freeAt && excludesCam(r, cams[k]!)) k++;
    return [lane(`lane${k}`, k * 200, 600 + k * 20)];
  });
  return { index: new CameraIndex(cams), provider };
}

const PRIVACY = { privacy: true, avoidTypes: ['alpr' as const], retryDelayMs: 0 };
const FASTEST = { privacy: false, avoidTypes: ['alpr' as const] };

describe('requests per plan (unchanged by this work)', () => {
  it('fastest: 1 request', async () => {
    const { index, provider } = denseCity(3);
    await planRoutes(provider, req, index, FASTEST);
    expect(provider.calls).toHaveLength(1);
  });

  it('privacy, camera-free first answer: 1 request (no round is run)', async () => {
    const provider = countingProvider(() => [lane('free', 0, 600)]);
    await planRoutes(provider, req, new CameraIndex([camOn('x', 900, 1000)]), PRIVACY);
    expect(provider.calls).toHaveLength(1);
  });

  it('privacy, one detour needed: 2 requests', async () => {
    const { index, provider } = denseCity(1);
    const plan = await planRoutes(provider, req, index, PRIVACY);
    expect(plan.unavoidableCount).toBe(0);
    expect(provider.calls).toHaveLength(2);
  });

  it('privacy, dense city converging after 3 detours: 4 requests', async () => {
    const { index, provider } = denseCity(3);
    const plan = await planRoutes(provider, req, index, PRIVACY);
    expect(plan.unavoidableCount).toBe(0);
    expect(provider.calls).toHaveLength(4);
  });

  it('privacy, unavoidable camera: 2 requests (stops when nothing new can be excluded)', async () => {
    const provider = countingProvider(() => [lane('only', 0, 600)]);
    const plan = await planRoutes(provider, req, new CameraIndex([camOn('c', 0, 1000)]), PRIVACY);
    expect(plan.unavoidableCount).toBe(1);
    expect(provider.calls).toHaveLength(2);
  });

  it('privacy, worst case (never converges): 1 + 6 rounds = 7 requests', async () => {
    const { index, provider } = denseCity(20);
    await planRoutes(provider, req, index, PRIVACY);
    expect(provider.calls).toHaveLength(7);
  });
});

describe('memoizeRouteProvider', () => {
  it('answers an identical request from memory, and asks again for any difference', async () => {
    const inner = countingProvider(() => [lane('a', 0, 600)]);
    const memo = memoizeRouteProvider(inner);
    await memo.route({ ...req, alternates: 2 });
    await memo.route({ alternates: 2, units: 'imperial', destination: D, origin: O });
    expect(inner.calls).toHaveLength(1);
    await memo.route({ ...req, alternates: 2, avoid: ['tolls'] });
    await memo.route({ ...req, alternates: 2, origin: { lat: 40.00001, lon: -75 } });
    await memo.route({ ...req, alternates: 2, excludeLocations: [{ lat: 40.001, lon: -75 }] });
    expect(inner.calls).toHaveLength(4);
  });

  it('never keeps a failure or an aborted answer', async () => {
    let fail = true;
    const inner = countingProvider(() => {
      if (fail) throw new Error('down');
      return [lane('a', 0, 600)];
    });
    const memo = memoizeRouteProvider(inner);
    await expect(memo.route(req)).rejects.toThrow('down');
    fail = false;
    const controller = new AbortController();
    const pending = memo.route(req, controller.signal);
    controller.abort();
    await pending;
    await memo.route(req);
    await memo.route(req);
    expect(inner.calls).toHaveLength(3);
  });

  it('forgets everything on clear() and after its time limit', async () => {
    let now = 0;
    const inner = countingProvider(() => [lane('a', 0, 600)]);
    const memo = memoizeRouteProvider(inner, { ttlMs: 1000, now: () => now });
    await memo.route(req);
    memo.clear();
    await memo.route(req);
    now = 1001;
    await memo.route(req);
    expect(inner.calls).toHaveLength(3);
  });

  it('hands back copies, so a caller changing a route cannot change the remembered one', async () => {
    const memo = memoizeRouteProvider(countingProvider(() => [lane('a', 0, 600)]));
    const first = await memo.route(req);
    first[0]!.id = 'changed';
    first.pop();
    const second = await memo.route(req);
    expect(second).toHaveLength(1);
    expect(second[0]!.id).toBe('a');
  });
});

describe('route preview: the fastest and the Privacy plan for the same trip', () => {
  async function previewRequests(
    memoize: boolean,
    freeAt: number,
    order: Array<typeof FASTEST | typeof PRIVACY>,
  ): Promise<number> {
    const { index, provider } = denseCity(freeAt);
    const used = memoize ? memoizeRouteProvider(provider) : provider;
    for (const opts of order) await planRoutes(used, req, index, opts);
    return provider.calls.length;
  }

  it('Compare (fastest, then Privacy): dense city 5 -> 4 requests, one detour 3 -> 2', async () => {
    expect(await previewRequests(false, 3, [FASTEST, PRIVACY])).toBe(5);
    expect(await previewRequests(true, 3, [FASTEST, PRIVACY])).toBe(4);
    expect(await previewRequests(false, 1, [FASTEST, PRIVACY])).toBe(3);
    expect(await previewRequests(true, 1, [FASTEST, PRIVACY])).toBe(2);
  });

  it('switch off after a Privacy plan: the fastest plan costs nothing more', async () => {
    expect(await previewRequests(false, 3, [PRIVACY, FASTEST])).toBe(5);
    expect(await previewRequests(true, 3, [PRIVACY, FASTEST])).toBe(4);
  });

  it('gives the same plans with or without the memo', async () => {
    const a = denseCity(3);
    const b = denseCity(3);
    const plain = await planRoutes(a.provider, req, a.index, PRIVACY);
    const memo = memoizeRouteProvider(b.provider);
    await planRoutes(memo, req, b.index, FASTEST);
    const reused = await planRoutes(memo, req, b.index, PRIVACY);
    expect(reused).toEqual(plain);
  });
});
