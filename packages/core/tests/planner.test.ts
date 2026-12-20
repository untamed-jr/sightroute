import { describe, expect, it } from 'vitest';
import { destinationPoint, haversineMeters } from '../src/geo';
import { degradedReasonOf, MAX_EXCLUDE_LOCATIONS, NoRouteError, planRoutes } from '../src/planner';
import { CameraIndex } from '../src/spatial';
import type { Camera, LatLng, Route, RouteProvider, RouteRequest } from '../src/types';
import { ValhallaError } from '../src/valhalla';

const O = { lat: 40, lon: -75 };
const D = destinationPoint(O, 0, 2000);
const req: RouteRequest = { origin: O, destination: D, units: 'imperial' };

/** A straight 2 km northbound route shifted `east` meters east of the origin. */
function lane(id: string, east: number, durationSeconds: number): Route {
  const base = destinationPoint(O, 90, east);
  const shape = Array.from({ length: 21 }, (_, i) => destinationPoint(base, 0, i * 100));
  return { id, shape, distanceMeters: 2000, durationSeconds, maneuvers: [], summary: id };
}

function camOn(id: string, east: number, north: number, type: Camera['type'] = 'alpr'): Camera {
  const p = destinationPoint(destinationPoint(O, 90, east), 0, north);
  return { id, lat: p.lat, lon: p.lon, type };
}

function fakeProvider(
  respond: (r: RouteRequest, call: number) => Route[] | Promise<Route[]>,
): RouteProvider & { calls: RouteRequest[] } {
  const calls: RouteRequest[] = [];
  return {
    calls,
    async route(r) {
      calls.push(r);
      return respond(r, calls.length - 1);
    },
  };
}

/** True when the request excludes a point within 1 m of `c` (the planner sends on-road points). */
const excludes = (r: RouteRequest, c: LatLng): boolean =>
  (r.excludeLocations ?? []).some((p: LatLng) => haversineMeters(p, c) < 1);

/** An error carrying an HTTP status, as the app's relay client throws. */
function httpError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

describe('planRoutes', () => {
  it('returns a camera-free alternate within the cap', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider(() => [lane('fast', 0, 600), lane('free', 500, 700)]);
    const plan = await planRoutes(provider, req, index, { privacy: true, avoidTypes: ['alpr'] });
    expect(provider.calls).toHaveLength(1);
    expect(provider.calls[0]?.alternates).toBe(2);
    expect(plan.mode).toBe('privacy');
    const rec = plan.routes.find((r) => r.id === plan.recommendedId)!;
    expect(rec.summary).toBe('free');
    expect(rec.cameraCount).toBe(0);
    expect(plan.baselineCameraCount).toBe(1);
    expect(plan.avoidedCount).toBe(1);
    expect(plan.unavoidableCount).toBe(0);
    expect(plan.routes.map((r) => r.summary)).toEqual(['fast', 'free']);
    const fast = plan.routes.find((r) => r.summary === 'fast')!;
    expect(fast.hits.map((h) => h.camera.id)).toEqual(['c1']);
  });

  it('drops an alternate over the cap', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    // cap = max(600 × 1.35, 600 + 900) = 1500 s
    const provider = fakeProvider(() => [lane('fast', 0, 600), lane('slow', 500, 1600)]);
    const plan = await planRoutes(provider, req, index, { privacy: true, avoidTypes: ['alpr'] });
    expect(plan.routes.map((r) => r.summary)).toEqual(['fast']);
    expect(plan.unavoidableCount).toBe(1);
    expect(plan.avoidedCount).toBe(0);
  });

  it('uses the ratio when it is the larger cap', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    // cap = max(4000 × 1.35, 4000 + 900) = 5400 s
    const provider = fakeProvider(() => [lane('fast', 0, 4000), lane('free', 500, 5300)]);
    const plan = await planRoutes(provider, req, index, { privacy: true, avoidTypes: ['alpr'] });
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('free');
    const tight = await planRoutes(provider, req, index, {
      privacy: true,
      avoidTypes: ['alpr'],
      detourRatio: 1.1,
      detourSeconds: 60,
    });
    expect(tight.routes.find((r) => r.id === tight.recommendedId)?.summary).toBe('fast');
  });

  it('stops after maxRounds and reports unavoidable', async () => {
    // Dense area: every route the provider finds passes a new camera.
    const cams = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => camOn(`d${n}`, n * 100, 1000));
    const index = new CameraIndex(cams);
    const provider = fakeProvider((_r, call) => [lane(`lane${call}`, call * 100, 600 + call * 10)]);
    const plan = await planRoutes(provider, req, index, { privacy: true, avoidTypes: ['alpr'] });
    expect(provider.calls).toHaveLength(1 + 6);
    expect(plan.unavoidableCount).toBeGreaterThan(0);
    expect(plan.unavoidableCount).toBe(1);
    expect(plan.avoidedCount).toBe(0);
    expect(plan.baselineCameraCount).toBe(1);
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('lane0');
    expect(provider.calls[6]?.excludeLocations).toHaveLength(6);
  });

  it('honors a custom maxRounds', async () => {
    const cams = [0, 1, 2].map((n) => camOn(`d${n}`, n * 100, 1000));
    const provider = fakeProvider((_r, call) => [lane(`lane${call}`, call * 100, 600)]);
    await planRoutes(provider, req, new CameraIndex(cams), {
      privacy: true,
      avoidTypes: ['alpr'],
      maxRounds: 1,
    });
    expect(provider.calls).toHaveLength(2);
  });

  it('makes no extra requests when privacy is false', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000), camOn('c2', 0, 1500)]);
    const provider = fakeProvider(() => [lane('fast', 0, 600), lane('free', 500, 700)]);
    const plan = await planRoutes(provider, req, index, { privacy: false, avoidTypes: ['alpr'] });
    expect(provider.calls).toHaveLength(1);
    expect(plan.mode).toBe('fastest');
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('fast');
    expect(plan.baselineCameraCount).toBe(2);
    expect(plan.unavoidableCount).toBe(2);
    expect(plan.avoidedCount).toBe(0);
  });

  it('re-requests with the hit cameras excluded and finds a camera-free route', async () => {
    const c1 = camOn('c1', 0, 1000);
    const index = new CameraIndex([c1]);
    const provider = fakeProvider((r) =>
      excludes(r, c1) ? [lane('around', 300, 660)] : [lane('fast', 0, 600)],
    );
    const plan = await planRoutes(
      provider,
      { ...req, excludeLocations: [{ lat: 1, lon: 1 }] },
      index,
      { privacy: true, avoidTypes: ['alpr'] },
    );
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]).toMatchObject({ alternates: 2 });
    const sent = provider.calls[1]?.excludeLocations ?? [];
    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual({ lat: 1, lon: 1 });
    expect(haversineMeters(sent[1]!, c1)).toBeLessThan(1);
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('around');
    expect(plan.avoidedCount).toBe(1);
    expect(plan.unavoidableCount).toBe(0);
    expect(plan.avoidedCount + plan.unavoidableCount).toBe(plan.baselineCameraCount);
  });

  it('keeps the origin heading on every request, avoidance rounds included', async () => {
    const c1 = camOn('c1', 0, 1000);
    const provider = fakeProvider((r) =>
      excludes(r, c1) ? [lane('around', 300, 660)] : [lane('fast', 0, 600)],
    );
    await planRoutes(provider, { ...req, originHeading: 12 }, new CameraIndex([c1]), {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls.map((r) => r.originHeading)).toEqual([12, 12]);
  });

  it('keeps the road avoids on every request, avoidance rounds included', async () => {
    const c1 = camOn('c1', 0, 1000);
    const provider = fakeProvider((r) =>
      excludes(r, c1) ? [lane('around', 300, 660)] : [lane('fast', 0, 600)],
    );
    await planRoutes(provider, { ...req, avoid: ['tolls', 'ferries'] }, new CameraIndex([c1]), {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls.map((r) => r.avoid)).toEqual([
      ['tolls', 'ferries'],
      ['tolls', 'ferries'],
    ]);
  });

  it('only counts and excludes the avoid types', async () => {
    const index = new CameraIndex([camOn('s1', 0, 500, 'speed'), camOn('a1', 0, 1500, 'alpr')]);
    const provider = fakeProvider(() => [lane('fast', 0, 600)]);
    const plan = await planRoutes(provider, req, index, { privacy: true, avoidTypes: ['alpr'] });
    expect(plan.baselineCameraCount).toBe(1);
    expect(provider.calls[1]?.excludeLocations).toHaveLength(1);
    const both = await planRoutes(provider, req, index, {
      privacy: true,
      avoidTypes: ['alpr', 'speed', 'red_light'],
    });
    expect(both.baselineCameraCount).toBe(2);
  });

  it('stops early when there is nothing new to exclude', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider(() => [lane('fast', 0, 600)]);
    await planRoutes(provider, req, index, { privacy: true, avoidTypes: ['alpr'] });
    // Round 1 excludes c1 but the provider still returns the same route; round 2 has nothing new.
    expect(provider.calls).toHaveLength(2);
  });

  it('keeps the best route found so far when an avoidance round fails', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider((_r, call) => {
      if (call > 0) throw new Error('relay down');
      return [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, index, {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(plan.routes.map((r) => r.summary)).toEqual(['fast']);
    expect(plan.unavoidableCount).toBe(1);
  });

  it('propagates a failure of the first request', async () => {
    const provider = fakeProvider(() => {
      throw new Error('relay down');
    });
    await expect(
      planRoutes(provider, req, new CameraIndex([]), { privacy: true, avoidTypes: ['alpr'] }),
    ).rejects.toThrow('relay down');
  });

  it('throws NoRouteError when the provider returns no routes', async () => {
    const provider = fakeProvider(() => []);
    await expect(
      planRoutes(provider, req, new CameraIndex([]), { privacy: false, avoidTypes: ['alpr'] }),
    ).rejects.toBeInstanceOf(NoRouteError);
  });

  it('rethrows when aborted during an avoidance round', async () => {
    const controller = new AbortController();
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider((_r, call) => {
      if (call > 0) {
        controller.abort();
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      return [lane('fast', 0, 600)];
    });
    await expect(
      planRoutes(provider, req, index, {
        privacy: true,
        avoidTypes: ['alpr'],
        signal: controller.signal,
      }),
    ).rejects.toThrow('aborted');
  });

  it('passes the abort signal to the provider', async () => {
    const controller = new AbortController();
    const seen: Array<AbortSignal | undefined> = [];
    const provider: RouteProvider = {
      async route(_r, signal) {
        seen.push(signal);
        return [lane('fast', 0, 600)];
      },
    };
    await planRoutes(provider, req, new CameraIndex([]), {
      privacy: false,
      avoidTypes: ['alpr'],
      signal: controller.signal,
    });
    expect(seen).toEqual([controller.signal]);
  });

  it('gives pooled routes unique ids and drops duplicates', async () => {
    const c1 = camOn('c1', 0, 1000);
    const provider = fakeProvider((r) =>
      excludes(r, c1)
        ? [
            { ...lane('around', 300, 660), id: 'route-0' },
            { ...lane('fast', 0, 600), id: 'route-1' },
          ]
        : [{ ...lane('fast', 0, 600), id: 'route-0' }],
    );
    const plan = await planRoutes(provider, req, new CameraIndex([c1]), {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(plan.routes).toHaveLength(2);
    expect(new Set(plan.routes.map((r) => r.id)).size).toBe(2);
    expect(plan.routes.some((r) => r.id === plan.recommendedId)).toBe(true);
  });

  it('returns at most 3 routes and always includes the recommended and fastest', async () => {
    const c = [0, 1, 2, 3].map((n) => camOn(`c${n}`, n * 100, 1000));
    const provider = fakeProvider(() => [
      lane('a', 0, 600),
      lane('b', 100, 610),
      lane('c', 200, 620),
      lane('d', 300, 630),
      lane('free', 500, 800),
    ]);
    const plan = await planRoutes(provider, req, new CameraIndex(c), {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(plan.routes).toHaveLength(3);
    const names = plan.routes.map((r) => r.summary);
    expect(names).toContain('a');
    expect(names).toContain('free');
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('free');
  });

  it(`caps excluded locations at ${MAX_EXCLUDE_LOCATIONS}`, async () => {
    const cams = Array.from({ length: 60 }, (_, i) => camOn(`c${i}`, 0, 10 + i * 30));
    const provider = fakeProvider(() => [lane('fast', 0, 600)]);
    await planRoutes(
      provider,
      { ...req, excludeLocations: [{ lat: 1, lon: 1 }] },
      new CameraIndex(cams),
      { privacy: true, avoidTypes: ['alpr'] },
    );
    expect(provider.calls[1]?.excludeLocations).toHaveLength(MAX_EXCLUDE_LOCATIONS);
    expect(provider.calls[1]?.excludeLocations?.[0]).toEqual({ lat: 1, lon: 1 });
    expect(provider.calls).toHaveLength(2);
  });

  it("keeps the current best route's cameras first when the exclusion cap is reached", async () => {
    const aCams = Array.from({ length: 30 }, (_, i) => camOn(`a${i}`, 0, 10 + i * 60));
    const bCams = Array.from({ length: 25 }, (_, i) => camOn(`b${i}`, 200, 10 + i * 70));
    const provider = fakeProvider((_r, call) =>
      call === 0 ? [lane('A', 0, 600)] : call === 1 ? [lane('B', 200, 610)] : [lane('C', 400, 620)],
    );
    const plan = await planRoutes(provider, req, new CameraIndex([...aCams, ...bCams]), {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(provider.calls[1]?.excludeLocations).toHaveLength(30);
    const third = provider.calls[2]?.excludeLocations ?? [];
    expect(third).toHaveLength(MAX_EXCLUDE_LOCATIONS);
    for (const c of bCams) expect(excludes({ ...req, excludeLocations: third }, c)).toBe(true);
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('C');
    expect(plan.avoidedCount).toBe(30);
  });

  it('stops when there is nothing new to exclude, even with duplicate user exclusions', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider(() => [lane('fast', 0, 600)]);
    const mine = { lat: 1, lon: 1 };
    const plan = await planRoutes(
      provider,
      { ...req, excludeLocations: [mine, { ...mine }] },
      index,
      {
        privacy: true,
        avoidTypes: ['alpr'],
      },
    );
    // One avoidance round; the second would repeat the same request.
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1]?.excludeLocations).toHaveLength(2);
    expect(plan.unavoidableCount).toBe(1);
  });

  it('stops with an abort error when aborted between rounds, even if the provider ignores the signal', async () => {
    const controller = new AbortController();
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider(() => {
      controller.abort();
      return [lane('fast', 0, 600)];
    });
    await expect(
      planRoutes(provider, req, index, {
        privacy: true,
        avoidTypes: ['alpr'],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider.calls).toHaveLength(1);
  });

  it('does not call the provider when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const provider = fakeProvider(() => [lane('fast', 0, 600)]);
    await expect(
      planRoutes(provider, req, new CameraIndex([]), {
        privacy: false,
        avoidTypes: ['alpr'],
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider.calls).toHaveLength(0);
  });

  it('flags the plan as degraded when an avoidance round fails twice', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    const provider = fakeProvider((_r, call) => {
      if (call > 0) throw new Error('relay down');
      return [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, index, {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(plan.degraded).toBe(true);
    // No HTTP status: the request never got an answer.
    expect(plan.degradedReason).toBe('network');
    expect(plan.unavoidableCount).toBe(1);
    // The first request, the failed round and its one retry, with the same exclusions.
    expect(provider.calls).toHaveLength(3);
    expect(provider.calls[2]).toEqual(provider.calls[1]);
  });

  it('retries a failed avoidance round once and is not degraded when the retry works', async () => {
    const c1 = camOn('c1', 0, 1000);
    const provider = fakeProvider((r, call) => {
      if (call === 1) throw new Error('connection reset');
      return excludes(r, c1) ? [lane('around', 300, 660)] : [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, new CameraIndex([c1]), {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(provider.calls).toHaveLength(3);
    expect(plan.degraded).toBeUndefined();
    expect(plan.degradedReason).toBeUndefined();
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('around');
    expect(plan.unavoidableCount).toBe(0);
  });

  it('waits before the retry', async () => {
    const provider = fakeProvider((_r, call) => {
      if (call === 1) throw new Error('connection reset');
      return [lane('fast', 0, 600)];
    });
    const started = Date.now();
    await planRoutes(provider, req, new CameraIndex([camOn('c1', 0, 1000)]), {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 40,
    });
    expect(provider.calls).toHaveLength(3);
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
  });

  it('reports an HTTP error that fails twice as error', async () => {
    const provider = fakeProvider((_r, call) => {
      if (call > 0) throw httpError(502);
      return [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, new CameraIndex([camOn('c1', 0, 1000)]), {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(provider.calls).toHaveLength(3);
    expect(plan.degraded).toBe(true);
    expect(plan.degradedReason).toBe('error');
  });

  it('reports the reason of the retry when it fails differently', async () => {
    const provider = fakeProvider((_r, call) => {
      if (call === 1) throw new Error('connection reset');
      if (call === 2) throw httpError(429);
      return [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, new CameraIndex([camOn('c1', 0, 1000)]), {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(provider.calls).toHaveLength(3);
    expect(plan.degradedReason).toBe('rate_limited');
  });

  it('does not retry when rate limited and reports rate_limited', async () => {
    const provider = fakeProvider((_r, call) => {
      if (call > 0) throw httpError(429);
      return [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, new CameraIndex([camOn('c1', 0, 1000)]), {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(provider.calls).toHaveLength(2);
    expect(plan.degraded).toBe(true);
    expect(plan.degradedReason).toBe('rate_limited');
    expect(plan.unavoidableCount).toBe(1);
  });

  it.each([
    ['NoRouteError', new NoRouteError()],
    ['a Valhalla no-route code', new ValhallaError(442, 'No path could be found for input')],
  ])('does not retry when the router answers with %s', async (_name, error) => {
    const provider = fakeProvider((_r, call) => {
      if (call > 0) throw error;
      return [lane('fast', 0, 600)];
    });
    const plan = await planRoutes(provider, req, new CameraIndex([camOn('c1', 0, 1000)]), {
      privacy: true,
      avoidTypes: ['alpr'],
      retryDelayMs: 0,
    });
    expect(provider.calls).toHaveLength(2);
    expect(plan.degraded).toBe(true);
    expect(plan.degradedReason).toBe('error');
  });

  it('rethrows when aborted while waiting to retry, without retrying', async () => {
    const controller = new AbortController();
    const provider = fakeProvider((_r, call) => {
      if (call > 0) {
        // Abort once the planner has caught this and started waiting.
        setTimeout(() => controller.abort(), 5);
        throw new Error('connection reset');
      }
      return [lane('fast', 0, 600)];
    });
    const started = Date.now();
    await expect(
      planRoutes(provider, req, new CameraIndex([camOn('c1', 0, 1000)]), {
        privacy: true,
        avoidTypes: ['alpr'],
        retryDelayMs: 10_000,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider.calls).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('classifies failures by HTTP status', () => {
    expect(degradedReasonOf(httpError(429))).toBe('rate_limited');
    expect(degradedReasonOf(httpError(502))).toBe('error');
    expect(degradedReasonOf(httpError(401))).toBe('error');
    expect(degradedReasonOf(new Error('Network request failed'))).toBe('network');
    expect(degradedReasonOf(Object.assign(new Error('timeout'), { status: undefined }))).toBe(
      'network',
    );
    expect(degradedReasonOf(Object.assign(new Error('odd'), { status: '429' }))).toBe('network');
    expect(degradedReasonOf('not an error')).toBe('network');
    expect(degradedReasonOf(new NoRouteError())).toBe('error');
    expect(degradedReasonOf(new ValhallaError(400, 'Bad request'))).toBe('error');
  });

  it('does not flag a plan as degraded when every round answered', async () => {
    const index = new CameraIndex([camOn('c1', 0, 1000)]);
    // Unavoidable for real: every round returns the same route.
    const stuck = await planRoutes(
      fakeProvider(() => [lane('fast', 0, 600)]),
      req,
      index,
      { privacy: true, avoidTypes: ['alpr'] },
    );
    expect(stuck.unavoidableCount).toBe(1);
    expect(stuck.degraded).toBeUndefined();
    const fastest = await planRoutes(
      fakeProvider(() => [lane('fast', 0, 600)]),
      req,
      index,
      { privacy: false, avoidTypes: ['alpr'] },
    );
    expect(fastest.degraded).toBeUndefined();
  });
  it('excludes the point on the route beside an off-road camera, not the camera itself', async () => {
    // The camera is mapped 20 m east of the road. A router snaps an excluded point to the nearest
    // road, so the raw position would block a side road and leave this one open.
    const cam = camOn('c1', 20, 1000);
    const onRoad = destinationPoint(O, 0, 1000);
    const provider = fakeProvider((r) =>
      excludes(r, onRoad) ? [lane('around', 300, 660)] : [lane('fast', 0, 600)],
    );
    const plan = await planRoutes(provider, req, new CameraIndex([cam]), {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(plan.routes.find((r) => r.id === plan.recommendedId)?.summary).toBe('around');
    expect(plan.unavoidableCount).toBe(0);
  });
});

describe('planRoutes with stops', () => {
  const stop = destinationPoint(O, 0, 1000);
  const withStop: RouteRequest = { ...req, stops: [stop] };
  /** `lane`, split into two legs at its midpoint (the stop). */
  const twoLegs = (id: string, east: number, durationSeconds: number): Route => ({
    ...lane(id, east, durationSeconds),
    legs: [
      { endShapeIndex: 10, distanceMeters: 1000, durationSeconds: durationSeconds / 2 },
      { endShapeIndex: 20, distanceMeters: 1000, durationSeconds: durationSeconds / 2 },
    ],
  });

  it('keeps the stops on every request, avoidance rounds included', async () => {
    const cam = camOn('c2', 0, 1500); // on the second leg, after the stop
    const index = new CameraIndex([cam]);
    const provider = fakeProvider((_, call) =>
      call === 0 ? [twoLegs('fast', 0, 600)] : [twoLegs('free', 300, 650)],
    );
    const plan = await planRoutes(provider, withStop, index, {
      privacy: true,
      avoidTypes: ['alpr'],
    });
    expect(provider.calls).toHaveLength(2);
    for (const call of provider.calls) expect(call.stops).toEqual([stop]);
    expect(excludes(provider.calls[1]!, cam)).toBe(true);
    const rec = plan.routes.find((r) => r.id === plan.recommendedId)!;
    expect(rec.summary).toBe('free');
    expect(rec.legs).toHaveLength(2);
    expect(plan.baselineCameraCount).toBe(1);
    expect(plan.avoidedCount).toBe(1);
  });

  it('counts cameras on every leg of the trip', async () => {
    const index = new CameraIndex([camOn('a', 0, 500), camOn('b', 0, 1500)]);
    const provider = fakeProvider(() => [twoLegs('only', 0, 600)]);
    const plan = await planRoutes(provider, withStop, index, {
      privacy: false,
      avoidTypes: ['alpr'],
    });
    expect(plan.routes[0]!.cameraCount).toBe(2);
    expect(plan.routes[0]!.hits.map((h) => h.camera.id)).toEqual(['a', 'b']);
  });
});
