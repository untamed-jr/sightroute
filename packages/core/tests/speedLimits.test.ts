import { describe, expect, it } from 'vitest';
import { destinationPoint } from '../src/geo';
import { planRoutes } from '../src/planner';
import { encodePolyline } from '../src/polyline';
import { CameraIndex } from '../src/spatial';
import {
  createSpeedingWatcher,
  displaySpeed,
  displaySpeedLimit,
  isOverSpeedLimit,
  isValidSpeed,
  speedLimitAt,
  speedingThresholdIn,
} from '../src/speed';
import type { Route, SpeedLimitSpan } from '../src/types';
import { buildValhallaRequest, parseValhallaResponse } from '../src/valhalla';

const leg1 = [
  { lat: 40, lon: -75 },
  { lat: 40.001, lon: -75 },
  { lat: 40.002, lon: -75 },
];
const leg2 = [
  { lat: 40.002, lon: -75 },
  { lat: 40.002, lon: -74.999 },
  { lat: 40.003, lon: -74.999 },
];
const man = (type: number, b: number, e: number) => ({
  type,
  instruction: `t${type}`,
  time: 10,
  length: 0.1,
  begin_shape_index: b,
  end_shape_index: e,
});

function trip(legLimits: [unknown, unknown]) {
  return {
    trip: {
      units: 'miles',
      summary: { length: 0.4, time: 40 },
      legs: [
        {
          shape: encodePolyline(leg1),
          maneuvers: [man(1, 0, 2), man(4, 2, 2)],
          speed_limits: legLimits[0],
        },
        {
          shape: encodePolyline(leg2),
          maneuvers: [man(1, 0, 2), man(4, 2, 2)],
          speed_limits: legLimits[1],
        },
      ],
    },
  };
}

describe('speed limits in the route contract', () => {
  it('asks for speed limits only when the request says so', () => {
    const base = { origin: { lat: 40, lon: -75 }, destination: { lat: 41, lon: -75 } };
    expect(buildValhallaRequest(base)).not.toHaveProperty('speed_limits');
    expect(buildValhallaRequest({ ...base, speedLimits: true }).speed_limits).toBe(true);
  });

  it('parses per-leg spans and offsets them into the route shape', () => {
    const [route] = parseValhallaResponse(
      trip([
        [{ begin_shape_index: 0, end_shape_index: 2, speed_limit: 35, unit: 'mph' }],
        [{ begin_shape_index: 1, end_shape_index: 2, speed_limit: 50, unit: 'km/h' }],
      ]),
    );
    expect(route!.speedLimits).toEqual([
      { beginShapeIndex: 0, endShapeIndex: 2, value: 35, unit: 'mph' },
      { beginShapeIndex: 3, endShapeIndex: 4, value: 50, unit: 'kmh' },
    ]);
  });

  it('leaves speedLimits out when there are none, as before', () => {
    const [route] = parseValhallaResponse(trip([undefined, []]));
    expect(route).not.toHaveProperty('speedLimits');
  });

  it('drops malformed, implausible and out-of-leg entries without failing the route', () => {
    const [route] = parseValhallaResponse(
      trip([
        [
          'nonsense',
          { begin_shape_index: 0, end_shape_index: 1, speed_limit: 0, unit: 'mph' },
          { begin_shape_index: 0, end_shape_index: 1, speed_limit: 999, unit: 'mph' },
          { begin_shape_index: 0, end_shape_index: 1, speed_limit: 25, unit: 'furlongs' },
          { begin_shape_index: 0, end_shape_index: 9, speed_limit: 25, unit: 'mph' },
          { begin_shape_index: 1, end_shape_index: 1, speed_limit: 25, unit: 'mph' },
          { begin_shape_index: 0.5, end_shape_index: 1, speed_limit: 25, unit: 'mph' },
          { begin_shape_index: 0, end_shape_index: 1, speed_limit: Number.NaN, unit: 'mph' },
          { begin_shape_index: 1, end_shape_index: 2, speed_limit: 30, unit: 'mph' },
          { begin_shape_index: 0, end_shape_index: 2, speed_limit: 40, unit: 'mph' },
        ],
        { not: 'an array' },
      ]),
    );
    expect(route!.speedLimits).toEqual([
      { beginShapeIndex: 1, endShapeIndex: 2, value: 30, unit: 'mph' },
    ]);
    expect(route!.maneuvers).toHaveLength(4);
  });
});

const route = {
  speedLimits: [
    { beginShapeIndex: 0, endShapeIndex: 3, value: 25, unit: 'mph' },
    { beginShapeIndex: 5, endShapeIndex: 8, value: 45, unit: 'mph' },
  ],
} as unknown as Route;

describe('speedLimitAt', () => {
  it('finds the span holding the segment the driver is on', () => {
    expect(speedLimitAt(route, 0)?.value).toBe(25);
    expect(speedLimitAt(route, 2)?.value).toBe(25);
    expect(speedLimitAt(route, 5)?.value).toBe(45);
    expect(speedLimitAt(route, 7)?.value).toBe(45);
  });

  it('is undefined in a gap, past the end, or without data: never a guess', () => {
    expect(speedLimitAt(route, 3)).toBeUndefined();
    expect(speedLimitAt(route, 4)).toBeUndefined();
    expect(speedLimitAt(route, 8)).toBeUndefined();
    expect(speedLimitAt(route, -1)).toBeUndefined();
    expect(speedLimitAt(undefined, 1)).toBeUndefined();
    expect(speedLimitAt({} as Route, 1)).toBeUndefined();
  });
});

describe('speed display', () => {
  it('only shows a speed the platform actually reported', () => {
    expect(isValidSpeed(undefined)).toBe(false);
    expect(isValidSpeed(-1)).toBe(false);
    expect(isValidSpeed(Number.NaN)).toBe(false);
    expect(isValidSpeed(0)).toBe(true);
    expect(isValidSpeed(13.4)).toBe(true);
  });

  it('converts to mph and km/h, rounded as displayed', () => {
    expect(displaySpeed(13.4112, 'imperial')).toBe(30);
    expect(displaySpeed(13.8889, 'metric')).toBe(50);
  });

  it('shows a limit as posted, converting only from the other unit', () => {
    const mph: SpeedLimitSpan = { beginShapeIndex: 0, endShapeIndex: 1, value: 35, unit: 'mph' };
    const kmh: SpeedLimitSpan = { beginShapeIndex: 0, endShapeIndex: 1, value: 50, unit: 'kmh' };
    expect(displaySpeedLimit(mph, 'imperial')).toBe(35);
    expect(displaySpeedLimit(mph, 'metric')).toBe(56);
    expect(displaySpeedLimit(kmh, 'metric')).toBe(50);
    expect(displaySpeedLimit(kmh, 'imperial')).toBe(31);
  });

  it('maps the stored threshold to the user units', () => {
    expect([0, 5, 10].map((t) => speedingThresholdIn(t as 0 | 5 | 10, 'imperial'))).toEqual([
      0, 5, 10,
    ]);
    expect([0, 5, 10].map((t) => speedingThresholdIn(t as 0 | 5 | 10, 'metric'))).toEqual([
      0, 8, 16,
    ]);
  });
});

describe('isOverSpeedLimit', () => {
  it('warns at the threshold over the limit, not before', () => {
    expect(isOverSpeedLimit(39, 35, 5)).toBe(false);
    expect(isOverSpeedLimit(40, 35, 5)).toBe(true);
    expect(isOverSpeedLimit(44, 35, 10)).toBe(false);
    expect(isOverSpeedLimit(45, 35, 10)).toBe(true);
  });

  it('with threshold 0, warns for anything above the limit', () => {
    expect(isOverSpeedLimit(35, 35, 0)).toBe(false);
    expect(isOverSpeedLimit(36, 35, 0)).toBe(true);
  });
});

describe('createSpeedingWatcher', () => {
  it('chimes once when going over, and again only after dropping clearly back under', () => {
    const w = createSpeedingWatcher();
    expect(w.update(34, 35, 5)).toBe(false);
    expect(w.update(40, 35, 5)).toBe(true);
    expect(w.update(42, 35, 5)).toBe(false);
    expect(w.update(39, 35, 5)).toBe(false); // hovering at the line
    expect(w.update(40, 35, 5)).toBe(false);
    expect(w.update(37, 35, 5)).toBe(false); // re-armed
    expect(w.update(41, 35, 5)).toBe(true);
  });

  it('re-arms when the limit or speed becomes unknown, and on reset', () => {
    const w = createSpeedingWatcher();
    expect(w.update(50, 35, 0)).toBe(true);
    expect(w.update(50, undefined, 0)).toBe(false);
    expect(w.update(50, 35, 0)).toBe(true);
    w.reset();
    expect(w.update(50, 35, 0)).toBe(true);
    expect(w.update(undefined, 35, 0)).toBe(false);
    expect(w.update(50, 35, 0)).toBe(true);
  });
});

describe('speed limits through the planner', () => {
  it('asks on every round and keeps the limits on the recommended Privacy route', async () => {
    const O = { lat: 40, lon: -75 };
    const lane = (id: string, east: number, duration: number): Route => {
      const base = destinationPoint(O, 90, east);
      return {
        id,
        shape: Array.from({ length: 21 }, (_, i) => destinationPoint(base, 0, i * 100)),
        distanceMeters: 2000,
        durationSeconds: duration,
        maneuvers: [],
        summary: id,
        speedLimits: [
          { beginShapeIndex: 0, endShapeIndex: 20, value: east ? 30 : 45, unit: 'mph' },
        ],
      };
    };
    const cam = destinationPoint(O, 0, 1000);
    const index = new CameraIndex([{ id: 'c1', type: 'alpr', lat: cam.lat, lon: cam.lon }]);
    const calls: boolean[] = [];
    const provider = {
      async route(r: { speedLimits?: boolean; excludeLocations?: unknown[] }) {
        calls.push(r.speedLimits === true);
        return r.excludeLocations?.length ? [lane('around', 500, 700)] : [lane('fast', 0, 600)];
      },
    };
    const plan = await planRoutes(
      provider,
      { origin: O, destination: destinationPoint(O, 0, 2000), speedLimits: true },
      index,
      { privacy: true, avoidTypes: ['alpr'] },
    );
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every(Boolean)).toBe(true);
    const recommended = plan.routes.find((r) => r.id === plan.recommendedId)!;
    expect(recommended.summary).toBe('around');
    expect(recommended.speedLimits?.[0]?.value).toBe(30);
  });
});
