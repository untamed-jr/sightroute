import { describe, expect, it } from 'vitest';
import { cumulativeDistances, destinationPoint } from '../src/geo';
import { displayDistance, upcomingManeuvers } from '../src/guidance';
import { formatDistance } from '../src/format';
import { snapToRoute } from '../src/progress';
import type { LatLng, Maneuver, Route } from '../src/index';

const start = { lat: 39.7392, lon: -104.9903 };
const shape: LatLng[] = Array.from({ length: 31 }, (_, i) => destinationPoint(start, 0, i * 100));

function man(type: Maneuver['type'], b: number, e: number, timeSeconds: number): Maneuver {
  return {
    type,
    instruction: type,
    streetNames: [],
    beginShapeIndex: b,
    endShapeIndex: e,
    lengthMeters: (e - b) * 100,
    timeSeconds,
  };
}

const route: Route = {
  id: 'r',
  shape,
  distanceMeters: cumulativeDistances(shape).at(-1)!,
  durationSeconds: 300,
  maneuvers: [
    man('depart', 0, 10, 100),
    man('right', 10, 20, 80),
    man('left', 20, 30, 120),
    man('arrive', 30, 30, 0),
  ],
  summary: '',
};

function at(along: number): LatLng {
  return destinationPoint(start, 0, along);
}

describe('upcomingManeuvers', () => {
  it('lists the next maneuvers with the distance and time to each', () => {
    const next = upcomingManeuvers(route, snapToRoute(route, at(750)), 3);
    expect(next.map((n) => n.maneuver.type)).toEqual(['right', 'left', 'arrive']);
    expect(next.map((n) => n.index)).toEqual([1, 2, 3]);
    expect(next[0]!.distanceMeters).toBeCloseTo(250, 0);
    // A quarter of the first stretch (100 s) is left.
    expect(next[0]!.timeSeconds).toBeCloseTo(25, 0);
    expect(next[1]!.distanceMeters).toBeCloseTo(1250, 0);
    expect(next[1]!.timeSeconds).toBeCloseTo(105, 0);
    expect(next[2]!.distanceMeters).toBeCloseTo(2250, 0);
    expect(next[2]!.timeSeconds).toBeCloseTo(225, 0);
  });

  it('defaults to two and stops at the end of the route', () => {
    expect(upcomingManeuvers(route, snapToRoute(route, at(100)))).toHaveLength(2);
    const last = upcomingManeuvers(route, snapToRoute(route, at(2500)), 5);
    expect(last.map((n) => n.maneuver.type)).toEqual(['arrive']);
    expect(last[0]!.distanceMeters).toBeCloseTo(500, 0);
    expect(last[0]!.timeSeconds).toBeCloseTo(60, 0);
  });

  it('never reports a negative distance or time at the destination', () => {
    const [arrive] = upcomingManeuvers(route, snapToRoute(route, at(3000)));
    expect(arrive!.distanceMeters).toBe(0);
    expect(arrive!.timeSeconds).toBe(0);
  });

  it('is empty for a route without maneuvers or a zero limit', () => {
    const bare: Route = { ...route, maneuvers: [] };
    expect(upcomingManeuvers(bare, snapToRoute(bare, at(100)))).toEqual([]);
    expect(upcomingManeuvers(route, snapToRoute(route, at(100)), 0)).toEqual([]);
  });
});

describe('displayDistance', () => {
  it('uses feet in steps of 50, then miles', () => {
    expect(displayDistance(100, 'imperial')).toEqual({ value: 350, unit: 'feet' });
    expect(displayDistance(500, 'imperial')).toEqual({ value: 0.3, unit: 'miles' });
    expect(displayDistance(40_000, 'imperial')).toEqual({ value: 25, unit: 'miles' });
  });

  it('uses meters in steps of 10, then kilometers', () => {
    expect(displayDistance(304, 'metric')).toEqual({ value: 300, unit: 'meters' });
    expect(displayDistance(1234, 'metric')).toEqual({ value: 1.2, unit: 'kilometers' });
    expect(displayDistance(25_400, 'metric')).toEqual({ value: 25, unit: 'kilometers' });
  });

  it('treats bad input as zero', () => {
    expect(displayDistance(Number.NaN, 'imperial')).toEqual({ value: 0, unit: 'feet' });
    expect(displayDistance(-5, 'metric')).toEqual({ value: 0, unit: 'meters' });
  });

  it('agrees with formatDistance', () => {
    const short: Record<string, string> = {
      feet: 'ft',
      miles: 'mi',
      meters: 'm',
      kilometers: 'km',
    };
    for (const meters of [0, 30, 152, 161, 800, 1609, 9999, 16_000, 123_456]) {
      for (const units of ['imperial', 'metric'] as const) {
        const d = displayDistance(meters, units);
        const digits = (d.unit === 'miles' || d.unit === 'kilometers') && d.value < 10 ? 1 : 0;
        expect(`${d.value.toFixed(digits)} ${short[d.unit]}`).toBe(formatDistance(meters, units));
      }
    }
  });
});
