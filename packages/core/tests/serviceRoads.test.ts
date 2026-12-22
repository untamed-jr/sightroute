/**
 * Getting off alleys and other service roads. The map is made up: an alley runs north from the
 * start `O`, crossed by a street every 100 m; "Main" runs beside it, 100 m east, to the
 * destination 2 km north. The fake router leaves the alley just before the first excluded block.
 */

import { describe, expect, it, vi } from 'vitest';
import { destinationPoint, haversineMeters } from '../src/geo';
import { encodePolyline } from '../src/polyline';
import { MAX_EXCLUDE_LOCATIONS, memoizeRouteProvider, planRoutes } from '../src/planner';
import { serviceAvoidPoints } from '../src/serviceRoads';
import { CameraIndex } from '../src/spatial';
import type { Camera, LatLng, Maneuver, Route, RouteProvider, RouteRequest } from '../src/types';
import { buildValhallaRequest, parseValhallaResponse, ValhallaError } from '../src/valhalla';

const O = { lat: 40, lon: -100 };
const at = (east: number, north: number): LatLng =>
  destinationPoint(destinationPoint(O, 90, east), 0, north);
const D = at(100, 2000);
const req: RouteRequest = { origin: O, destination: D };
const NO_CAMERAS = new CameraIndex([]);
const FASTEST = { privacy: false, avoidTypes: ['alpr' as const] };
const PRIVACY = { privacy: true, avoidTypes: ['alpr' as const], retryDelayMs: 0 };

const line = (east: number, from: number, to: number): LatLng[] =>
  Array.from({ length: (to - from) / 100 + 1 }, (_, i) => at(east, from + i * 100));

function route(id: string, shape: LatLng[], seconds: number, spans?: [number, number][]): Route {
  return {
    id,
    shape,
    distanceMeters: 2000,
    durationSeconds: seconds,
    maneuvers: [],
    summary: id,
    ...(spans
      ? { serviceRoads: spans.map(([b, e]) => ({ beginShapeIndex: b, endShapeIndex: e })) }
      : {}),
  };
}

/** Up the alley for `blocks` blocks, then over to the street `east` and north. */
function viaAlley(blocks: number, { east = 100, seconds = 300 } = {}): Route {
  return route(
    `alley${blocks}-${east}`,
    [...line(0, 0, blocks * 100), ...line(east, blocks * 100, 2000)],
    seconds,
    blocks > 0 ? [[0, blocks]] : [],
  );
}

function provider(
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

const excluded = (r: RouteRequest): LatLng[] => r.excludeLocations ?? [];
const near = (r: RouteRequest, p: LatLng, meters = 5): boolean =>
  excluded(r).some((e) => haversineMeters(e, p) < meters);
/** Whether block `k` of the alley (from k*100 m to (k+1)*100 m) is excluded. */
const blocked = (r: RouteRequest, k: number): boolean => near(r, at(0, k * 100 + 50), 45);
/** The alley blocks a driver can still take before meeting an excluded one, at most `most`. */
function open(r: RouteRequest, most: number): number {
  let k = 0;
  while (k < most && !blocked(r, k)) k++;
  return k;
}

const recommended = (p: Awaited<ReturnType<typeof planRoutes>>) =>
  p.routes.find((r) => r.id === p.recommendedId)!;
const camera = (id: string, p: LatLng): Camera => ({ id, ...p, type: 'alpr' });

describe('alley at the start', () => {
  it('leaves a long alley at the first street, with one more request', async () => {
    const p = provider((r) => {
      const k = open(r, 5);
      return [viaAlley(k, { seconds: 300 + (5 - k) * 5 })];
    });
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('alley1-100');
    expect(plan.routes).toHaveLength(1); // the alley route is not offered beside it
    expect(plan.degraded).toBeUndefined();
    expect(p.calls).toHaveLength(2);
    expect(p.calls[0]!.roadClasses).toBe(true);
    // Points are in the middle of blocks, never at a crossing, where they could close the street.
    for (const e of excluded(p.calls[1]!)) {
      for (let k = 0; k <= 5; k++) expect(haversineMeters(e, at(0, k * 100))).toBeGreaterThan(40);
    }
  });

  it('keeps a short alley, with no extra request', async () => {
    const p = provider(() => [viaAlley(1)]);
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('alley1-100');
    expect(p.calls).toHaveLength(1);
  });

  it('tries once more further along when the first points close the only way out', async () => {
    // The first street is at 200 m; the point of the line at 100 m is only a driveway.
    const p = provider((r) => {
      const k = open(r, 5);
      if (k < 2) throw new ValhallaError(442, 'No path could be found for input');
      return [viaAlley(k)];
    });
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(p.calls).toHaveLength(3);
    expect(blocked(p.calls[1]!, 1)).toBe(true);
    expect(blocked(p.calls[2]!, 1)).toBe(false);
    expect(blocked(p.calls[2]!, 2)).toBe(true);
    expect(recommended(plan).id).toBe('alley2-100');
    expect(plan.degraded).toBeUndefined();
  });

  it('keeps a service road that is the only way out, asking at most twice', async () => {
    const p = provider(() => [viaAlley(5)]);
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('alley5-100');
    expect(p.calls).toHaveLength(3);
  });

  it('keeps the first route when the way around is too long', async () => {
    const p = provider((r) => [viaAlley(open(r, 5), { seconds: blocked(r, 4) ? 421 : 300 })]);
    expect(recommended(await planRoutes(p, req, NO_CAMERAS, FASTEST)).id).toBe('alley5-100');
  });
});

describe('elsewhere on the route', () => {
  /** Main Street with a shortcut through service roads between two of its points. */
  const shortcut = (begin: number, end: number): Route =>
    route('shortcut', line(100, 0, 2000), 300, [[begin, end]]);

  it('avoids an alley in the middle of the route', async () => {
    const p = provider((r) =>
      near(r, at(100, 1050)) ? [route('streets', line(200, 0, 2000), 330, [])] : [shortcut(10, 11)],
    );
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('streets');
    expect(p.calls).toHaveLength(2);
  });

  it('keeps the last block of a long alley to the destination open', async () => {
    const p = provider((r) =>
      near(r, at(100, 1750), 45)
        ? [{ ...shortcut(19, 20), id: 'street-first', durationSeconds: 320 }]
        : [shortcut(15, 20)],
    );
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('street-first');
    expect(near(p.calls[1]!, at(100, 1850))).toBe(true);
    expect(near(p.calls[1]!, at(100, 1950), 45)).toBe(false);
  });

  it('treats the alley around a stop as an end, not a shortcut', () => {
    const withStop: Route = {
      ...shortcut(9, 11),
      legs: [10, 20].map((endShapeIndex) => ({
        endShapeIndex,
        distanceMeters: 1000,
        durationSeconds: 150,
      })),
    };
    expect(serviceAvoidPoints(withStop, 'next_street')).toEqual([]);
    expect(serviceAvoidPoints(shortcut(9, 11), 'next_street')).toHaveLength(2);
  });

  it('leaves ramps alone', () => {
    const ramp = { type: 'exit', beginShapeIndex: 9, endShapeIndex: 12 } as Maneuver;
    expect(serviceAvoidPoints({ ...shortcut(10, 11), maneuvers: [ramp] }, 'next_street')).toEqual(
      [],
    );
  });

  it('spreads at most 12 points over a very long service road', () => {
    const long = route('long', line(0, 0, 5000), 600, [[0, 50]]);
    expect(serviceAvoidPoints(long, 'next_street')).toHaveLength(12);
  });
});

describe('never makes a plan worse', () => {
  it('changes nothing for a provider without road classes', async () => {
    const plain = route('plain', viaAlley(5).shape, 300);
    const p = provider(() => [plain]);
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(p.calls).toHaveLength(1);
    expect(recommended(plan).id).toBe('plain');
  });

  it('keeps the first route when the second answer has no road classes (the backup router)', async () => {
    const p = provider((r) =>
      excluded(r).length > 0 ? [route('backup', line(100, 0, 2000), 290)] : [viaAlley(5)],
    );
    expect(recommended(await planRoutes(p, req, NO_CAMERAS, FASTEST)).id).toBe('alley5-100');
  });

  it.each([
    ['rate limiting', Object.assign(new Error('429'), { status: 429 })],
    ['a dropped connection', new TypeError('Network request failed')],
  ])('ignores %s, without a retry or a degraded plan', async (_name, err) => {
    const p = provider((_r, call) => {
      if (call > 0) throw err;
      return [viaAlley(5)];
    });
    const plan = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('alley5-100');
    expect(plan.degraded).toBeUndefined();
    expect(p.calls).toHaveLength(2);
  });

  it('gives up on a slow answer after 6 s', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const slow: RouteProvider = {
        route: (_r, signal) =>
          calls++ === 0
            ? Promise.resolve([viaAlley(5)])
            : new Promise((_, reject) =>
                signal!.addEventListener('abort', () => reject(new Error('aborted'))),
              ),
      };
      const planning = planRoutes(slow, req, NO_CAMERAS, FASTEST);
      await vi.advanceTimersByTimeAsync(6000);
      expect(recommended(await planning).id).toBe('alley5-100');
    } finally {
      vi.useRealTimers();
    }
  });

  it('still ends with the abort when the plan is aborted meanwhile', async () => {
    const abort = new AbortController();
    const p = provider((_r, call) => {
      if (call > 0) {
        abort.abort(new Error('left the screen'));
        throw new Error('whatever');
      }
      return [viaAlley(5)];
    });
    await expect(
      planRoutes(p, req, NO_CAMERAS, { ...FASTEST, signal: abort.signal }),
    ).rejects.toThrow('left the screen');
  });
});

describe('reroute in an alley', () => {
  const south = (): Route =>
    route('south', [O, at(0, -100), ...line(100, -100, 2000)], 320, [[0, 1]]);

  it('leaves at the next street, keeping the course and the road options', async () => {
    const p = provider((r) => [viaAlley(open(r, 5))]);
    const reroute: RouteRequest = { ...req, originHeading: 5, avoid: ['tolls'] };
    const plan = await planRoutes(p, reroute, NO_CAMERAS, FASTEST);
    expect(recommended(plan).id).toBe('alley1-100');
    expect(p.calls[1]).toMatchObject({ originHeading: 5, avoid: ['tolls'] });
  });

  it('does not turn a moving car around to get off the alley', async () => {
    const p = provider((r) => (excluded(r).length > 0 ? [south()] : [viaAlley(5)]));
    const moving = await planRoutes(p, { ...req, originHeading: 5 }, NO_CAMERAS, FASTEST);
    expect(recommended(moving).id).toBe('alley5-100');
    const parked = await planRoutes(p, req, NO_CAMERAS, FASTEST);
    expect(recommended(parked).id).toBe('south');
  });
});

describe('Privacy route', () => {
  /** A plate reader on Main; the next street over, 200 m further east, has none. */
  const onMain = camera('main', at(100, 1500));
  const dodge = (r: RouteRequest) => (near(r, onMain) ? { east: 300, seconds: 360 } : {});

  it('keeps every camera point and gets off the alley too', async () => {
    const p = provider((r) => [viaAlley(open(r, 5), dodge(r))]);
    const plan = await planRoutes(p, req, new CameraIndex([onMain]), PRIVACY);
    expect(recommended(plan)).toMatchObject({ id: 'alley1-300', cameraCount: 0 });
    expect(p.calls).toHaveLength(3); // the alley, then one Privacy round with both
    expect(near(p.calls[2]!, onMain)).toBe(true);
    expect(blocked(p.calls[2]!, 1)).toBe(true);
  });

  it('shares the alley request with the fastest plan of the same trip', async () => {
    const p = provider((r) => [viaAlley(open(r, 5), dodge(r))]);
    const memo = memoizeRouteProvider(p);
    const index = new CameraIndex([onMain]);
    await planRoutes(memo, req, index, FASTEST);
    await planRoutes(memo, req, index, PRIVACY);
    expect(p.calls).toHaveLength(3);
  });

  it('gives the alley points up when only the alley gets past the cameras', async () => {
    const p = provider((r) => {
      const k = open(r, 5);
      if (!near(r, onMain)) return [viaAlley(k)];
      if (k < 5) throw new ValhallaError(442, 'No path could be found for input');
      return [viaAlley(5, { east: 300, seconds: 360 })];
    });
    const plan = await planRoutes(p, req, new CameraIndex([onMain]), PRIVACY);
    expect(recommended(plan)).toMatchObject({ id: 'alley5-300', cameraCount: 0 });
    expect(plan.degraded).toBeUndefined();
  });

  it('looks for a camera-free way off when the alley route has no cameras', async () => {
    // Out of the alley: Main has a plate reader, then the next street over has one too.
    const second = camera('second', at(300, 1500));
    const p = provider((r) => {
      const k = open(r, 5);
      if (k === 5) return [viaAlley(5, { east: 500 })];
      const east = !near(r, onMain) ? 100 : !near(r, second) ? 300 : 500;
      return [viaAlley(k, { east, seconds: 320 })];
    });
    const plan = await planRoutes(p, req, new CameraIndex([onMain, second]), PRIVACY);
    expect(recommended(plan)).toMatchObject({ id: 'alley1-500', cameraCount: 0 });
    expect(p.calls).toHaveLength(4);
  });

  it('leaves the last round to the cameras alone', async () => {
    const p = provider((r) => [viaAlley(open(r, 5), dodge(r))]);
    await planRoutes(p, req, new CameraIndex([onMain]), { ...PRIVACY, maxRounds: 1 });
    expect(near(p.calls[2]!, onMain)).toBe(true);
    expect(excluded(p.calls[2]!)).toHaveLength(1);
  });

  it('does not trade an alley for a camera', async () => {
    const onStreet = camera('street', at(100, 1500));
    const quiet = viaAlley(5, { east: 300 });
    const p = provider((r) => (excluded(r).length > 0 ? [viaAlley(1)] : [quiet]));
    const plan = await planRoutes(p, req, new CameraIndex([onStreet]), PRIVACY);
    expect(recommended(plan)).toMatchObject({ id: 'alley5-300', cameraCount: 0 });
  });

  it("never drops an exclusion for an alley point when the request's list is full", async () => {
    const excludeLocations = Array.from({ length: MAX_EXCLUDE_LOCATIONS - 2 }, (_, i) =>
      at(5000 + i * 50, 0),
    );
    const p = provider(() => [viaAlley(5)]);
    await planRoutes(p, { ...req, excludeLocations }, NO_CAMERAS, FASTEST);
    for (const call of p.calls.slice(1)) {
      expect(excluded(call)).toHaveLength(MAX_EXCLUDE_LOCATIONS);
      expect(excluded(call).slice(0, -2)).toEqual(excludeLocations);
    }
  });
});

describe('the relay contract', () => {
  const leg = (from: number, to: number, service_roads?: unknown) => ({
    shape: encodePolyline(line(0, from, to), 6),
    maneuvers: [],
    ...(service_roads === undefined ? {} : { service_roads }),
  });
  const parse = (...legs: unknown[]): Route =>
    parseValhallaResponse({ trip: { legs, summary: { length: 1, time: 60 } } })[0]!;

  it('asks for road classes only when told to', () => {
    expect(buildValhallaRequest(req)).not.toHaveProperty('road_classes');
    expect(buildValhallaRequest({ ...req, roadClasses: true }).road_classes).toBe(true);
  });

  it('reads service roads across legs, dropping bad entries', () => {
    const r = parse(
      leg(0, 500, [[0, 2], [1, 3], [3, 99], ['a', 4], null, [4, 5]]),
      leg(500, 1000, [[0, 1]]),
    );
    expect(r.serviceRoads).toEqual([
      { beginShapeIndex: 0, endShapeIndex: 2 },
      { beginShapeIndex: 4, endShapeIndex: 5 },
      { beginShapeIndex: 5, endShapeIndex: 6 },
    ]);
  });

  it('tells none from unknown', () => {
    expect(parse(leg(0, 500, [])).serviceRoads).toEqual([]);
    expect(parse(leg(0, 500))).not.toHaveProperty('serviceRoads');
    expect(parse(leg(0, 500, []), leg(500, 1000))).not.toHaveProperty('serviceRoads');
  });
});
