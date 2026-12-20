import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, NoRouteError, type Fix, type PlannedRoutes } from '@sightroute/core';

import { TripTrackingError } from '../src/nav/locationTask';
import {
  createNavigationSession,
  type FixContext,
  type NavConfig,
  type NavDeps,
} from '../src/nav/navigationSession';
import type { SpeechLine } from '../src/nav/speechQueue';
import { navStrings } from '../src/i18n/nav';
import { eastRoute, eastRouteWithStops, fixAt, planOf, pointAt } from './navFixtures';

jest.mock('expo-location', () => ({}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function setup(overrides: { config?: Partial<NavConfig>; deps?: Partial<NavDeps> } = {}) {
  let now = 0;
  let onFix: ((fix: Fix) => void) | undefined;
  const stopTracking = jest.fn();
  const said: SpeechLine[] = [];
  const relay = { route: jest.fn(async () => []) };
  const deps: NavDeps = {
    startTracking: jest.fn(async (cb: (fix: Fix) => void) => {
      onFix = cb;
      return stopTracking;
    }),
    planRoutes: jest.fn(async (): Promise<PlannedRoutes> => {
      throw new Error('relay down');
    }),
    getRelayClient: () => relay,
    now: () => now,
    say: (line) => said.push(line),
    silence: jest.fn(),
    ...overrides.deps,
  };
  const config: NavConfig = {
    mode: 'route',
    route: eastRoute(),
    privacy: true,
    getIndex: () => new CameraIndex([]),
    getAvoidTypes: () => ['alpr'],
    getUnits: () => 'imperial',
    isMuted: () => false,
    onFix: jest.fn(),
    onReroute: jest.fn(),
    onArrive: jest.fn(),
    ...overrides.config,
  };
  const session = createNavigationSession(config, deps);
  return {
    session,
    deps,
    config,
    relay,
    stopTracking,
    said,
    setNow: (t: number) => {
      now = t;
    },
    fix: (f: Fix) => onFix?.(f),
    texts: () => said.map((l) => (typeof l.text === 'function' ? l.text() : l.text)),
  };
}

describe('navigation session', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('starts tracking and reports progress along the route', async () => {
    const t = setup();
    t.session.start();
    expect(t.session.getSnapshot().status).toBe('starting');
    await flush();
    expect(t.session.getSnapshot().status).toBe('active');
    expect(t.deps.startTracking).toHaveBeenCalledWith(expect.any(Function), { mode: 'navigate' });

    t.fix(fixAt(500));
    const snap = t.session.getSnapshot();
    expect(snap.progress?.remainingMeters).toBeCloseTo(1500, -1);
    expect(snap.progress?.maneuverIndex).toBe(1);
    expect(snap.heading).toBe(90);
    expect(t.config.onFix).toHaveBeenCalledTimes(1);
  });

  it('fails with no_route and never starts tracking when there is no route', async () => {
    const t = setup({ config: { route: undefined } });
    t.session.start();
    await flush();
    expect(t.session.getSnapshot()).toMatchObject({ status: 'error', error: 'no_route' });
    expect(t.deps.startTracking).not.toHaveBeenCalled();
  });

  it('reports a permission error', async () => {
    const t = setup({
      deps: {
        startTracking: jest.fn(async () => {
          throw new TripTrackingError('permission');
        }),
      },
    });
    t.session.start();
    await flush();
    expect(t.session.getSnapshot()).toMatchObject({ status: 'error', error: 'permission' });
  });

  it('does not reroute on one noisy fix', async () => {
    const t = setup();
    t.session.start();
    await flush();
    t.fix(fixAt(100));
    t.fix(fixAt(200, 300));
    t.fix(fixAt(300));
    t.fix(fixAt(400, 300));
    t.fix(fixAt(500));
    await flush();
    expect(t.deps.planRoutes).not.toHaveBeenCalled();
  });

  it('retries a reroute without the heading when no route starts that way', async () => {
    const next = eastRoute('rerouted', 1500, 0.003);
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async (_relay, req) => {
      if (req.originHeading !== undefined) throw new NoRouteError('no route with that heading');
      return planOf(next);
    });
    const t = setup({ deps: { planRoutes } });
    t.session.start();
    await flush();
    t.fix(fixAt(100));
    t.fix(fixAt(200, 300));
    t.fix(fixAt(300, 300));
    await flush();
    expect(planRoutes).toHaveBeenCalledTimes(2);
    expect(planRoutes.mock.calls[0]?.[1].originHeading).toBe(90);
    expect(planRoutes.mock.calls[1]?.[1].originHeading).toBeUndefined();
    expect(t.session.getSnapshot().route?.id).toBe('rerouted');
    expect(t.session.getSnapshot().rerouteUnavailable).toBe(false);
  });

  it('reroutes with the road features the trip avoids', async () => {
    const next = eastRoute('rerouted', 1500, 0.003);
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => planOf(next));
    const t = setup({ deps: { planRoutes }, config: { getRoadAvoids: () => ['tolls'] } });
    t.session.start();
    await flush();
    t.fix(fixAt(100));
    t.fix(fixAt(200, 300));
    t.fix(fixAt(300, 300));
    await flush();
    expect(planRoutes).toHaveBeenCalled();
    expect(planRoutes.mock.calls[0]?.[1].avoid).toEqual(['tolls']);
  });

  it('reroutes after 2 off-route fixes, with the trip’s privacy choice', async () => {
    const next = eastRoute('rerouted', 1500, 0.003);
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => planOf(next));
    const t = setup({
      deps: { planRoutes },
      config: { destination: { lat: 0.003, lon: 0.02 }, getAvoidTypes: () => ['alpr', 'speed'] },
    });
    t.session.start();
    await flush();
    t.fix(fixAt(100));
    t.fix(fixAt(200, 300));
    const off = fixAt(300, 300);
    t.fix(off);
    expect(t.session.getSnapshot().rerouting).toBe(true);
    await flush();

    expect(planRoutes).toHaveBeenCalledTimes(1);
    expect(planRoutes).toHaveBeenCalledWith(
      t.relay,
      {
        origin: { lat: off.lat, lon: off.lon },
        // Moving east: the new route starts that way, not with a U-turn.
        originHeading: 90,
        destination: { lat: 0.003, lon: 0.02 },
        units: 'imperial',
      },
      expect.any(CameraIndex),
      expect.objectContaining({ privacy: true, avoidTypes: ['alpr', 'speed'] }),
    );
    const snap = t.session.getSnapshot();
    expect(snap.route?.id).toBe('rerouted');
    expect(snap.rerouting).toBe(false);
    expect(snap.rerouteUnavailable).toBe(false);
    expect(t.config.onReroute).toHaveBeenCalledWith(planOf(next));
  });

  it.each([
    ['crawling', { speed: 0.5 }],
    ['speed unknown', { speed: undefined }],
    ['heading unknown', { heading: -1 }],
    ['heading not a number', { heading: Number.NaN }],
  ] as const)('reroutes with no origin heading when %s', async (_case, extra) => {
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => planOf(eastRoute('next')));
    const t = setup({ deps: { planRoutes } });
    t.session.start();
    await flush();
    t.fix(fixAt(100, 300, extra));
    t.fix(fixAt(110, 300, extra));
    await flush();
    expect(planRoutes).toHaveBeenCalledTimes(1);
    expect(planRoutes.mock.calls[0]?.[1]).not.toHaveProperty('originHeading');
  });

  it('reroutes at most once per 10 s while the driver stays off the route', async () => {
    const t = setup();
    t.session.start();
    await flush();
    for (let s = 0; s < 10; s++) {
      t.setNow(s * 1000);
      t.fix(fixAt(100 + s * 10, 300));
      await flush();
    }
    // Off route since the 2nd fix (t = 1 s): one attempt in the 9 s since.
    expect(t.deps.planRoutes).toHaveBeenCalledTimes(1);

    t.setNow(10_999);
    t.fix(fixAt(210, 300));
    await flush();
    expect(t.deps.planRoutes).toHaveBeenCalledTimes(1);

    t.setNow(11_000);
    t.fix(fixAt(220, 300));
    await flush();
    expect(t.deps.planRoutes).toHaveBeenCalledTimes(2);
  });

  it('does not start a second reroute while one is in flight', async () => {
    let resolve: ((p: PlannedRoutes) => void) | undefined;
    const planRoutes = jest.fn(
      () =>
        new Promise<PlannedRoutes>((r) => {
          resolve = r;
        }),
    );
    const t = setup({ deps: { planRoutes } });
    t.session.start();
    await flush();
    t.fix(fixAt(100, 300));
    t.fix(fixAt(110, 300));
    t.setNow(60_000);
    t.fix(fixAt(120, 300));
    t.fix(fixAt(130, 300));
    await flush();
    expect(planRoutes).toHaveBeenCalledTimes(1);
    resolve?.(planOf(eastRoute('late')));
    await flush();
    expect(t.session.getSnapshot().route?.id).toBe('late');
  });

  it('keeps the old route and shows the offline notice when the relay is unavailable', async () => {
    const t = setup({
      deps: {
        getRelayClient: () => {
          throw new Error('getRelayClient: not implemented yet (Task 10)');
        },
        planRoutes: jest.fn(async () => planOf(eastRoute('never'))),
      },
    });
    t.session.start();
    await flush();
    t.fix(fixAt(100, 300));
    t.fix(fixAt(110, 300));
    await flush();
    const snap = t.session.getSnapshot();
    expect(snap.route?.id).toBe('east');
    expect(snap.rerouting).toBe(false);
    expect(snap.rerouteUnavailable).toBe(true);

    // Back on the route: the notice goes away.
    t.fix(fixAt(120));
    expect(t.session.getSnapshot().rerouteUnavailable).toBe(false);
  });

  it('still reroutes without camera data, marked as not camera-aware', async () => {
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async () =>
      planOf(eastRoute('rerouted', 1500, 0.003)),
    );
    const t = setup({ deps: { planRoutes }, config: { getIndex: () => null } });
    t.session.start();
    await flush();
    t.fix(fixAt(100, 300));
    t.fix(fixAt(110, 300));
    await flush();
    expect(planRoutes).toHaveBeenCalledTimes(1);
    expect(planRoutes.mock.calls[0]?.[2]).toBeDefined();
    expect(t.session.getSnapshot().route?.id).toBe('rerouted');
    expect(t.session.getSnapshot().rerouteUnavailable).toBe(false);
    expect(t.session.getSnapshot().rerouteDegraded).toBe(true);
  });

  it('arrives within 30 m of the destination: stops tracking and reports it once', async () => {
    const t = setup();
    t.session.start();
    await flush();
    t.fix(fixAt(1900));
    expect(t.session.getSnapshot().status).toBe('active');
    t.fix(fixAt(1965));
    expect(t.session.getSnapshot().status).toBe('active');
    t.fix(fixAt(1975));
    expect(t.session.getSnapshot().status).toBe('arrived');
    expect(t.stopTracking).toHaveBeenCalledTimes(1);
    expect(t.config.onArrive).toHaveBeenCalledTimes(1);
    expect(t.texts()).toContain('You have arrived.');

    t.fix(fixAt(1990));
    expect(t.config.onArrive).toHaveBeenCalledTimes(1);
    expect(t.config.onFix).toHaveBeenCalledTimes(3);
  });

  describe('trips with stops', () => {
    const twoStops = () =>
      setup({
        config: {
          route: eastRouteWithStops([700, 1400]),
          stops: [pointAt(700), pointAt(1400)],
          onArriveAtStop: jest.fn(),
        },
      });

    it('arrives at each stop and carries on to the next leg, without ending the trip', async () => {
      const t = twoStops();
      t.session.start();
      await flush();
      t.fix(fixAt(600));
      expect(t.session.getSnapshot()).toMatchObject({ stopsReached: 0, stopsAhead: 2 });
      t.fix(fixAt(690));
      expect(t.session.getSnapshot()).toMatchObject({
        status: 'active',
        stopsReached: 1,
        stopsAhead: 1,
      });
      expect(t.config.onArriveAtStop).toHaveBeenCalledTimes(1);
      expect(t.config.onArriveAtStop).toHaveBeenLastCalledWith(0);
      expect(t.texts()).toContain(navStrings.stopReachedSpoken);
      expect(t.texts()).not.toContain(navStrings.arrivedSpoken);
      expect(t.stopTracking).not.toHaveBeenCalled();

      // Still parked at the stop: it is not reached twice.
      t.fix(fixAt(705));
      expect(t.config.onArriveAtStop).toHaveBeenCalledTimes(1);

      t.fix(fixAt(1395));
      expect(t.config.onArriveAtStop).toHaveBeenLastCalledWith(1);
      expect(t.session.getSnapshot()).toMatchObject({ stopsReached: 2, stopsAhead: 0 });
      expect(t.config.onArrive).not.toHaveBeenCalled();

      t.fix(fixAt(1980));
      expect(t.session.getSnapshot().status).toBe('arrived');
      expect(t.config.onArrive).toHaveBeenCalledTimes(1);
      expect(t.texts()).toContain(navStrings.arrivedSpoken);
    });

    it('counts a stop driven past (no fix near it) as reached, so the trip can still end', async () => {
      const t = twoStops();
      t.session.start();
      await flush();
      // A jump past both stops: a GPS gap, or a stop made without a fix close to it.
      t.fix(fixAt(1980));
      expect(t.session.getSnapshot()).toMatchObject({ status: 'active', stopsReached: 1 });
      t.fix(fixAt(1983));
      expect(t.session.getSnapshot()).toMatchObject({ status: 'active', stopsReached: 2 });
      expect(t.config.onArrive).not.toHaveBeenCalled();
      t.fix(fixAt(1986));
      expect(t.session.getSnapshot().status).toBe('arrived');
      expect(t.config.onArriveAtStop).toHaveBeenCalledTimes(2);
      // Driven past, not reached: nothing is said about it.
      expect(t.texts()).not.toContain(navStrings.stopReachedSpoken);
    });

    it('reaches a stop just before the destination, then arrives at the destination', async () => {
      const t = setup({
        config: {
          route: eastRouteWithStops([1900]),
          stops: [pointAt(1900)],
          onArriveAtStop: jest.fn(),
        },
      });
      t.session.start();
      await flush();
      t.fix(fixAt(1880));
      expect(t.session.getSnapshot()).toMatchObject({ status: 'active', stopsReached: 1 });
      expect(t.texts()).toContain(navStrings.stopReachedSpoken);
      t.fix(fixAt(1920));
      expect(t.session.getSnapshot().status).toBe('active');
      t.fix(fixAt(1975));
      expect(t.session.getSnapshot().status).toBe('arrived');
      expect(t.config.onArrive).toHaveBeenCalledTimes(1);
    });

    it('reroutes through every stop still ahead, and none already reached', async () => {
      const next = eastRouteWithStops([700], 'rerouted', 1400, 0.003);
      const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => planOf(next));
      const t = setup({
        deps: { planRoutes },
        config: {
          route: eastRouteWithStops([700, 1400]),
          stops: [pointAt(700), pointAt(1400)],
          destination: pointAt(2000),
          onArriveAtStop: jest.fn(),
        },
      });
      t.session.start();
      await flush();
      t.fix(fixAt(695));
      expect(t.session.getSnapshot().stopsReached).toBe(1);
      t.fix(fixAt(900, 300));
      t.fix(fixAt(1000, 300));
      await flush();
      expect(planRoutes).toHaveBeenCalledTimes(1);
      expect(planRoutes.mock.calls[0]![1]).toMatchObject({
        destination: pointAt(2000),
        stops: [pointAt(1400)],
      });
      expect(t.session.getSnapshot().route?.id).toBe('rerouted');
      expect(t.session.getSnapshot()).toMatchObject({ stopsReached: 1, stopsAhead: 1 });
    });

    it('drops a reroute still planning through a stop once that stop is reached', async () => {
      let resolve: (plan: PlannedRoutes) => void = () => {};
      const planRoutes = jest.fn<NavDeps['planRoutes']>(
        () => new Promise<PlannedRoutes>((r) => (resolve = r)),
      );
      const t = setup({
        deps: { planRoutes },
        config: { route: eastRouteWithStops([700]), stops: [pointAt(700)] },
      });
      t.session.start();
      await flush();
      t.fix(fixAt(600, 300));
      t.fix(fixAt(650, 300));
      expect(t.session.getSnapshot().rerouting).toBe(true);
      t.fix(fixAt(700, 10)); // back on the road, at the stop
      expect(t.session.getSnapshot()).toMatchObject({ rerouting: false, stopsReached: 1 });
      resolve(planOf(eastRouteWithStops([700], 'stale')));
      await flush();
      expect(t.session.getSnapshot().route?.id).toBe('east-stops');
    });

    it('reroutes with all the stops when none has been reached yet', async () => {
      const planRoutes = jest.fn<NavDeps['planRoutes']>(async () =>
        planOf(eastRouteWithStops([700, 1400], 'rerouted')),
      );
      const t = setup({
        deps: { planRoutes },
        config: { route: eastRouteWithStops([700, 1400]), stops: [pointAt(700), pointAt(1400)] },
      });
      t.session.start();
      await flush();
      t.fix(fixAt(100, 300));
      t.fix(fixAt(200, 300));
      await flush();
      expect(planRoutes.mock.calls[0]![1].stops).toEqual([pointAt(700), pointAt(1400)]);
    });

    it('a trip without stops sends no stops on a reroute', async () => {
      const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => planOf(eastRoute('next')));
      const t = setup({ deps: { planRoutes } });
      t.session.start();
      await flush();
      t.fix(fixAt(100, 300));
      t.fix(fixAt(200, 300));
      await flush();
      expect(planRoutes.mock.calls[0]![1]).not.toHaveProperty('stops');
      expect(t.session.getSnapshot()).toMatchObject({ stopsReached: 0, stopsAhead: 0 });
    });
  });

  it('does not arrive when passing near the destination early in the route', async () => {
    // Destination right next to the start of a 2 km route.
    const t = setup({ config: { destination: { lat: 0, lon: 0.0001 } } });
    t.session.start();
    await flush();
    t.fix(fixAt(10));
    expect(t.session.getSnapshot().status).toBe('active');
  });

  it('flags a weak signal and does not navigate on an inaccurate fix', async () => {
    const t = setup();
    t.session.start();
    await flush();
    t.fix(fixAt(100, 300, { accuracy: 250 }));
    t.fix(fixAt(110, 300, { accuracy: Number.POSITIVE_INFINITY }));
    await flush();
    const snap = t.session.getSnapshot();
    expect(snap.weakSignal).toBe(true);
    expect(snap.progress).toBeUndefined();
    expect(t.deps.planRoutes).not.toHaveBeenCalled();
    // Alerts still get to see every fix and apply their own filter.
    expect(t.config.onFix).toHaveBeenCalledTimes(2);
    t.fix(fixAt(120));
    expect(t.session.getSnapshot().weakSignal).toBe(false);
  });

  it('holds the last heading while stopped', async () => {
    const t = setup();
    t.session.start();
    await flush();
    t.fix(fixAt(100, 0, { heading: 90, speed: 10 }));
    t.fix(fixAt(101, 0, { heading: 200, speed: 0.2 }));
    t.fix(fixAt(101, 0, { heading: undefined, speed: 0 }));
    expect(t.session.getSnapshot().heading).toBe(90);
  });

  it('speaks guidance, and stays quiet when muted', async () => {
    const t = setup();
    t.session.start();
    await flush();
    t.fix(fixAt(5));
    expect(t.texts()).toEqual(['Drive east on First Street.']);
    expect(t.said[0]).toMatchObject({ priority: 'navigation' });

    const muted = setup({ config: { isMuted: () => true } });
    muted.session.start();
    await flush();
    muted.fix(fixAt(5));
    muted.fix(fixAt(1975));
    expect(muted.said).toEqual([]);
    expect(muted.session.getSnapshot().status).toBe('arrived');
  });

  it('stop ends tracking and speech, and later fixes do nothing', async () => {
    const t = setup();
    t.session.start();
    await flush();
    t.session.stop();
    t.session.stop();
    expect(t.stopTracking).toHaveBeenCalledTimes(1);
    expect(t.deps.silence).toHaveBeenCalledTimes(1);
    expect(t.session.getSnapshot().status).toBe('ended');
    t.fix(fixAt(100));
    expect(t.config.onFix).not.toHaveBeenCalled();
  });

  it('stops tracking even when stop is called before tracking has finished starting', async () => {
    let finishStart: ((stop: () => void) => void) | undefined;
    const stopTracking = jest.fn();
    const t = setup({
      deps: {
        startTracking: jest.fn(
          () =>
            new Promise<() => void>((r) => {
              finishStart = r;
            }),
        ),
      },
    });
    t.session.start();
    t.session.stop();
    expect(stopTracking).not.toHaveBeenCalled();
    finishStart?.(stopTracking);
    await flush();
    expect(stopTracking).toHaveBeenCalledTimes(1);
    expect(t.session.getSnapshot().status).toBe('ended');
  });

  it('ignores a reroute that finishes after the trip ended', async () => {
    let resolve: ((p: PlannedRoutes) => void) | undefined;
    const t = setup({
      deps: {
        planRoutes: jest.fn(
          () =>
            new Promise<PlannedRoutes>((r) => {
              resolve = r;
            }),
        ),
      },
    });
    t.session.start();
    await flush();
    t.fix(fixAt(100, 300));
    t.fix(fixAt(110, 300));
    t.session.stop();
    resolve?.(planOf(eastRoute('late')));
    await flush();
    expect(t.config.onReroute).not.toHaveBeenCalled();
    expect(t.session.getSnapshot().route?.id).toBe('east');
  });

  it('ignores a reroute that finishes after arrival, so the cleared trip stays clear', async () => {
    let resolve: ((p: PlannedRoutes) => void) | undefined;
    let signal: AbortSignal | undefined;
    const planRoutes = jest.fn<NavDeps['planRoutes']>(
      (_provider, _req, _index, opts) =>
        new Promise<PlannedRoutes>((r) => {
          resolve = r;
          signal = opts.signal;
        }),
    );
    const t = setup({ deps: { planRoutes } });
    t.session.start();
    await flush();
    // Off the route near the end: a reroute starts...
    t.fix(fixAt(1850, 300));
    t.fix(fixAt(1860, 300));
    expect(t.session.getSnapshot().rerouting).toBe(true);
    // ...and the driver reaches the destination another way before it comes back.
    t.fix(fixAt(1985));
    expect(t.session.getSnapshot().status).toBe('arrived');
    expect(signal?.aborted).toBe(true);
    resolve?.(planOf(eastRoute('late')));
    await flush();
    expect(t.config.onReroute).not.toHaveBeenCalled();
    expect(t.session.getSnapshot().route?.id).toBe('east');
    expect(t.session.getSnapshot().rerouting).toBe(false);
  });

  it('seeds the snap at the start of the route, so a round trip does not snap to its end', async () => {
    const out = eastRoute('loop', 1000);
    // Out and back along the same street: the last point is the first.
    const loop = { ...out, shape: [...out.shape, out.shape[0]!], distanceMeters: 2000 };
    loop.maneuvers[1]!.beginShapeIndex = 2;
    loop.maneuvers[1]!.endShapeIndex = 2;
    loop.maneuvers[0]!.endShapeIndex = 2;
    const t = setup({ config: { route: loop } });
    t.session.start();
    await flush();
    t.fix(fixAt(5));
    const snap = t.session.getSnapshot();
    expect(snap.status).toBe('active');
    expect(snap.progress?.shapeIndex).toBe(0);
    expect(snap.progress?.remainingMeters).toBeGreaterThan(1900);
  });

  it('exposes offRoute, and flags a reroute that could not finish planning around cameras', async () => {
    const planRoutes = jest.fn<NavDeps['planRoutes']>(async () => ({
      ...planOf(eastRoute('degraded', 1500, 300 / 111_195)),
      degraded: true,
    }));
    const t = setup({ deps: { planRoutes } });
    t.session.start();
    await flush();
    t.fix(fixAt(100));
    expect(t.session.getSnapshot().offRoute).toBe(false);
    t.fix(fixAt(110, 300));
    expect(t.session.getSnapshot().offRoute).toBe(false);
    t.fix(fixAt(120, 300));
    expect(t.session.getSnapshot().offRoute).toBe(true);
    await flush();
    const snap = t.session.getSnapshot();
    expect(snap.route?.id).toBe('degraded');
    expect(snap.offRoute).toBe(false);
    expect(snap.rerouteDegraded).toBe(true);
    expect(snap.rerouteUnavailable).toBe(false);
  });

  describe('onFix (camera alerts) gets the trip state of the same fix', () => {
    const contexts = (t: ReturnType<typeof setup>) =>
      (t.config.onFix as jest.Mock).mock.calls.map((call) => call[1] as FixContext);

    it('hands over the route with the very first fix', async () => {
      const route = eastRoute();
      const t = setup({ config: { route } });
      t.session.start();
      await flush();
      const first = fixAt(0);
      t.fix(first);
      expect(t.config.onFix).toHaveBeenCalledTimes(1);
      expect(t.config.onFix).toHaveBeenCalledWith(first, { route, offRoute: false });
    });

    it('reports off route on the fix that crosses the threshold, not a fix later', async () => {
      const t = setup();
      t.session.start();
      await flush();
      t.fix(fixAt(100));
      t.fix(fixAt(110, 300));
      t.fix(fixAt(120, 300));
      t.fix(fixAt(130, 300));
      expect(contexts(t).map((c) => c.offRoute)).toEqual([false, false, true, true]);
      // Back on the route: the filter goes back on with that same fix.
      t.fix(fixAt(140));
      expect(contexts(t).at(-1)).toMatchObject({ offRoute: false });
    });

    it('alerts see the fix before the screen does, with the snapshot not yet updated', async () => {
      const seen: Array<{ context: FixContext; snapshotOffRoute: boolean }> = [];
      const t: ReturnType<typeof setup> = setup({
        config: {
          onFix: (_fix, context) =>
            seen.push({ context, snapshotOffRoute: t.session.getSnapshot().offRoute }),
        },
      });
      t.session.start();
      await flush();
      t.fix(fixAt(100));
      t.fix(fixAt(110, 300));
      t.fix(fixAt(120, 300));
      expect(seen[2]).toMatchObject({ context: { offRoute: true }, snapshotOffRoute: false });
      expect(t.session.getSnapshot().offRoute).toBe(true);
    });

    it('after a reroute, the next fix carries the new route and is on it', async () => {
      const next = eastRoute('rerouted', 1500, 300 / 111_195);
      const t = setup({ deps: { planRoutes: jest.fn(async () => planOf(next)) } });
      t.session.start();
      await flush();
      t.fix(fixAt(100));
      t.fix(fixAt(110, 300));
      t.fix(fixAt(120, 300));
      await flush();
      t.fix(fixAt(130, 300));
      expect(contexts(t).at(-1)).toEqual({ route: next, offRoute: false });
    });

    it('an unusable fix carries the last known state, and the arrival fix is delivered once', async () => {
      const route = eastRoute();
      const t = setup({ config: { route } });
      t.session.start();
      await flush();
      t.fix(fixAt(100));
      t.fix(fixAt(110, 300));
      t.fix(fixAt(120, 300));
      t.fix(fixAt(130, 300, { accuracy: 250 }));
      expect(contexts(t).at(-1)).toEqual({ route, offRoute: true });
      t.fix(fixAt(1975));
      expect(t.session.getSnapshot().status).toBe('arrived');
      expect(t.config.onFix).toHaveBeenCalledTimes(5);
      expect(contexts(t).at(-1)).toEqual({ route, offRoute: false });
    });

    it('Drive mode has no route, so nothing to filter by', async () => {
      const t = setup({ config: { mode: 'drive', route: undefined } });
      t.session.start();
      await flush();
      t.fix(fixAt(100));
      expect(contexts(t)).toEqual([{ route: undefined, offRoute: false }]);
    });
  });

  it('Drive mode tracks position and speed without a route', async () => {
    const t = setup({ config: { mode: 'drive', route: undefined } });
    t.session.start();
    await flush();
    expect(t.deps.startTracking).toHaveBeenCalledWith(expect.any(Function), { mode: 'drive' });
    t.fix(fixAt(100, 0, { speed: 13 }));
    const snap = t.session.getSnapshot();
    expect(snap).toMatchObject({ status: 'active', mode: 'drive' });
    expect(snap.fix?.speed).toBe(13);
    expect(snap.progress).toBeUndefined();
    expect(t.said).toEqual([]);
  });
});
