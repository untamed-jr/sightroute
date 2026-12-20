import { describe, expect, it, jest } from '@jest/globals';
import { CameraIndex, snapToRoute, type Camera, type Route } from '@sightroute/core';

import { createTripTracker, tripSummaryText, type TripSummary } from '../src/nav/tripSummary';
import { DEG_PER_METER, eastRoute, fixAt } from './navFixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

function camera(
  id: string,
  eastMeters: number,
  type: Camera['type'] = 'alpr',
  north = 0,
  directions?: number[],
): Camera {
  const c: Camera = { id, type, lat: north * DEG_PER_METER, lon: eastMeters * DEG_PER_METER };
  return directions ? { ...c, directions } : c;
}

const index = new CameraIndex([
  camera('a1', 300),
  camera('a2', 900),
  camera('s1', 1200, 'speed'),
  camera('far', 1500, 'alpr', 200), // a parallel street: never counted
  camera('side', 1550, 'alpr', 30), // 30 m off the line: not on the route, as in planning
  camera('across', 600, 'alpr', 0, [0]), // faces across the road: can't see this traffic
  camera('a3', 1800),
]);

function drive(
  tracker: ReturnType<typeof createTripTracker>,
  route: Route,
  upTo: number,
  from = 0,
) {
  for (let m = from; m <= upTo; m += 50) {
    const fix = fixAt(m);
    tracker.update({ route, progress: snapToRoute(route, fix), fix, offRoute: false }, index);
  }
}

describe('createTripTracker', () => {
  it('counts each camera on the route once the driver is past it, whatever the alert settings', () => {
    const route = eastRoute('east', 2000);
    const tracker = createTripTracker({ mode: 'route', destinationName: 'Library' }, 0);
    drive(tracker, route, 1000);
    expect(tracker.finish('ended', 60_000).passed).toEqual({ alpr: 2, speed: 0, red_light: 0 });
    drive(tracker, route, 2000, 1000);
    const summary = tracker.finish('arrived', 240_000);
    expect(summary).toMatchObject({
      outcome: 'arrived',
      mode: 'route',
      destinationName: 'Library',
      durationSeconds: 240,
      passed: { alpr: 3, speed: 1, red_light: 0 },
    });
    expect(summary.distanceMeters).toBeGreaterThan(1990);
    expect(summary.distanceMeters).toBeLessThan(2010);
  });

  it('counts nothing while off the route, and the same fix only once', () => {
    const route = eastRoute('east', 2000);
    const tracker = createTripTracker({ mode: 'route' }, 0);
    const fix = fixAt(1000, 300);
    for (let i = 0; i < 3; i++) {
      tracker.update({ route, progress: snapToRoute(route, fix), fix, offRoute: true }, index);
    }
    expect(tracker.finish('ended', 0)).toMatchObject({ distanceMeters: 0, passed: { alpr: 0 } });
  });

  it('after a reroute, does not count cameras behind where the driver joined the new route', () => {
    const first = eastRoute('first', 2000);
    const tracker = createTripTracker({ mode: 'route' }, 0);
    drive(tracker, first, 500); // passes a1
    // A new route object covering the same road, joined at 1000 m (a2 at 900 m is behind).
    const second = { ...eastRoute('second', 2000) };
    drive(tracker, second, 2000, 1000);
    expect(tracker.finish('arrived', 0).passed).toEqual({ alpr: 2, speed: 1, red_light: 0 });
  });

  it('ignores GPS jumps in the distance and counts nothing without camera data', () => {
    const route = eastRoute('east', 5000);
    const tracker = createTripTracker({ mode: 'route' }, 0);
    const a = fixAt(0);
    const b = fixAt(3000);
    tracker.update({ route, progress: snapToRoute(route, a), fix: a, offRoute: false }, null);
    tracker.update({ route, progress: snapToRoute(route, b), fix: b, offRoute: false }, null);
    expect(tracker.finish('ended', 0)).toMatchObject({ distanceMeters: 0, passed: { alpr: 0 } });
  });
});

const base: TripSummary = {
  outcome: 'arrived',
  mode: 'route',
  destinationName: 'Library',
  durationSeconds: 25 * 60,
  distanceMeters: 16_093,
  passed: { alpr: 0, speed: 2, red_light: 0 },
};

describe('tripSummaryText', () => {
  it('compares a Privacy trip with the fastest route', () => {
    const text = tripSummaryText(
      { ...base, privacy: { baselineCameraCount: 9, avoidTypes: ['alpr'] } },
      'imperial',
    );
    expect(text).toEqual({
      title: 'You’ve arrived',
      destination: 'Library',
      stats: '25 min · 10 mi',
      cameras: '9 plate readers were near the fastest route; you passed 0.',
    });
  });

  it('says "cameras" and counts every avoided type when enforcement cameras were avoided too', () => {
    const text = tripSummaryText(
      { ...base, privacy: { baselineCameraCount: 1, avoidTypes: ['alpr', 'speed', 'red_light'] } },
      'imperial',
    );
    expect(text.cameras).toBe('1 camera was near the fastest route; you passed 2.');
  });

  it('counts plate readers passed on other trips', () => {
    expect(
      tripSummaryText({ ...base, passed: { ...base.passed, alpr: 3 } }, 'metric'),
    ).toMatchObject({
      cameras: 'You passed 3 plate readers.',
      stats: '25 min · 16 km',
    });
    expect(
      tripSummaryText({ ...base, passed: { ...base.passed, alpr: 1 } }, 'metric').cameras,
    ).toBe('You passed 1 plate reader.');
  });

  it('titles an ended trip and a Drive session, with no camera line for Drive', () => {
    expect(tripSummaryText({ ...base, outcome: 'ended' }, 'imperial').title).toBe('Trip ended');
    const drive = tripSummaryText(
      { ...base, mode: 'drive', outcome: 'ended', destinationName: undefined },
      'imperial',
    );
    expect(drive.title).toBe('Drive ended');
    expect(drive.cameras).toBeUndefined();
  });
});
