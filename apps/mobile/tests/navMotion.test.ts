import { describe, expect, it } from '@jest/globals';
import {
  angleDiffDegrees,
  destinationPoint,
  haversineMeters,
  type Fix,
  type LatLng,
} from '@sightroute/core';

import {
  createMotion,
  PREDICT_MAX_SECONDS,
  predict,
  stepMotion,
  withInput,
  type MotionInput,
  type MotionState,
} from '../src/nav/motion';
import { headingAlong, pointAlong, trackOf } from '../src/nav/routeTrack';

const START: LatLng = { lat: 40, lon: -100 };
const FRAME = 1000 / 60;
const T0 = 1_000_000;

/** A line through the given legs: [bearing, meters]. */
function line(...legs: [number, number][]) {
  const shape = [START];
  for (const [bearing, meters] of legs) {
    shape.push(destinationPoint(shape[shape.length - 1]!, bearing, meters));
  }
  return trackOf(shape)!;
}

interface Drive {
  frames: { t: number; state: MotionState }[];
  last: MotionState;
}

/**
 * Drives for `seconds`: a fix each second as the car really was (`truth`), delivered
 * `latencyMs` later, and a frame 60 times a second.
 */
function drive(
  seconds: number,
  truth: (second: number) => MotionInput | null,
  { latencyMs = 150, from = createMotion(T0), startSecond = 0, reduceMotion = false } = {},
): Drive {
  let state = from;
  const frames: Drive['frames'] = [];
  let next = startSecond;
  const end = T0 + (startSecond + seconds) * 1000;
  for (let t = T0 + startSecond * 1000; t < end; t += FRAME) {
    while (T0 + next * 1000 + latencyMs <= t) {
      const input = truth(next);
      if (input) state = withInput(state, input, t);
      next++;
    }
    state = stepMotion(state, t, { reduceMotion });
    if (state.position) frames.push({ t: (t - T0) / 1000, state });
  }
  return { frames, last: state };
}

function fix(point: LatLng, second: number, extra: Partial<Fix> = {}): Fix {
  return { ...point, accuracy: 5, timestamp: T0 + second * 1000, ...extra };
}

/** On a straight 5 km road heading north, `along` meters in at `speed`. */
const road = line([0, 5000]);
function onRoad(along: number, speed: number, second: number, extra: Partial<Fix> = {}) {
  const point = pointAlong(road, along);
  return {
    fix: fix(point, second, { speed, heading: 0, ...extra }),
    track: road,
    along,
    heading: 0,
  };
}

/** The biggest change of place between two frames, in m/s. */
function topSpeed(frames: Drive['frames']): number {
  let top = 0;
  for (let i = 1; i < frames.length; i++) {
    const d = haversineMeters(frames[i - 1]!.state.position!, frames[i]!.state.position!);
    top = Math.max(top, d / (FRAME / 1000));
  }
  return top;
}

function neverBackward(frames: Drive['frames']): boolean {
  return frames.every((f, i) => i === 0 || f.state.along! >= frames[i - 1]!.state.along! - 1e-6);
}

describe('predict', () => {
  it('runs at speed for about a second, then slows to a stop', () => {
    expect(predict(20, 0, 0.5).meters).toBeCloseTo(10);
    expect(predict(20, 0, 1).meters).toBeCloseTo(20);
    expect(predict(20, 0, 60)).toEqual({ meters: 24, speed: 0 });
    expect(predict(20, 0, 60, 1.3).meters).toBeCloseTo(20 * PREDICT_MAX_SECONDS);
    expect(PREDICT_MAX_SECONDS).toBeLessThanOrEqual(1.5);
  });

  it('brakes to a stop and stays there', () => {
    expect(predict(3, -6, 10)).toEqual({ meters: 0.75, speed: 0 });
  });
});

describe('the marker between fixes', () => {
  it('moves on every frame at a steady speed, close to the car', () => {
    const { frames } = drive(20, (s) => onRoad(15 * s, 15, s));
    const steady = frames.filter((f) => f.t > 3);
    for (let i = 1; i < steady.length; i++) {
      const moved = steady[i]!.state.along! - steady[i - 1]!.state.along!;
      expect(moved / (FRAME / 1000)).toBeGreaterThan(14);
      expect(moved / (FRAME / 1000)).toBeLessThan(16);
    }
    for (const f of steady) expect(Math.abs(f.state.along! - 15 * f.t)).toBeLessThan(1);
  });

  it('pulls away smoothly', () => {
    // 3 m/s² from a standstill to 15 m/s.
    const along = (t: number) => (t < 5 ? 1.5 * t * t : 37.5 + 15 * (t - 5));
    const { frames } = drive(10, (s) => onRoad(along(s), Math.min(15, 3 * s), s));
    expect(neverBackward(frames)).toBe(true);
    expect(topSpeed(frames)).toBeLessThan(22);
    // Never ahead of the car, and not far behind.
    for (const f of frames) {
      const ahead = f.state.along! - along(f.t);
      expect(ahead).toBeLessThan(1);
      expect(ahead).toBeGreaterThan(-6);
    }
  });

  it.each([2, 4, 6])(
    'stops at a light braking at %d m/s²: no overshoot worth seeing',
    (braking) => {
      const v = 15;
      const stop = v / braking;
      const along = (t: number) => {
        const b = Math.min(stop, Math.max(0, t - 5));
        return v * Math.min(t, 5) + v * b - (braking * b * b) / 2;
      };
      const speed = (t: number) => Math.max(0, v - braking * Math.max(0, t - 5));
      const { frames, last } = drive(25, (s) => onRoad(along(s), speed(s), s));
      expect(neverBackward(frames)).toBe(true);
      // The first second of braking can't be known yet, so allow for it.
      for (const f of frames) expect(f.state.along! - along(f.t)).toBeLessThan(braking * 0.8);
      expect(Math.abs(last.along! - along(100))).toBeLessThan(braking * 0.8);
      expect(last.settled).toBe(true);
    },
  );

  it('stands still while GPS wanders around a parked car', () => {
    const noise = [0, 3, -4, 5, -2, 4, -5, 1, -3, 2];
    const { frames } = drive(30, (s) => onRoad(500 + noise[s % 10]!, s % 3 === 0 ? 0.3 : 0, s));
    const parked = frames.filter((f) => f.t > 2);
    const places = parked.map((f) => f.state.along!);
    expect(Math.max(...places) - Math.min(...places)).toBeLessThan(0.01);
    expect(parked[parked.length - 1]!.state.settled).toBe(true);
  });

  it('starts moving again from where it stood, without a jump', () => {
    const parked = drive(60, (s) => onRoad(500, 0, s));
    const { frames } = drive(3, (s) => onRoad(500 + 4 * (s - 60), 4, s), {
      from: parked.last,
      startSecond: 60,
    });
    expect(topSpeed(frames)).toBeLessThan(15);
  });

  it('waits rather than sliding back when a fix lands a little behind', () => {
    const { frames } = drive(12, (s) => onRoad(10 * s + (s === 6 ? -6 : 0), 10, s));
    expect(neverBackward(frames)).toBe(true);
  });

  it('is taken back after running well ahead of the car', () => {
    // The fixes said 20 m/s until the car was found standing 25 m back.
    const { last } = drive(12, (s) => (s < 6 ? onRoad(20 * s, 20, s) : onRoad(75, 0, s)));
    expect(Math.abs(last.along! - 75)).toBeLessThan(1.5);
    expect(last.settled).toBe(true);
  });

  it('stops soon after the last fix in a tunnel, then catches up quickly', () => {
    const { frames } = drive(25, (s) => (s > 5 && s < 15 ? null : onRoad(20 * s, 20, s)));
    const inTunnel = frames.filter((f) => f.t > 7 && f.t < 15);
    for (const f of inTunnel) {
      // Fix 5 was at 100 m.
      expect(f.state.along!).toBeLessThanOrEqual(100 + 20 * PREDICT_MAX_SECONDS + 0.01);
    }
    expect(inTunnel[inTunnel.length - 1]!.state.settled).toBe(true);
    const after = frames.filter((f) => f.t > 18);
    for (const f of after) expect(Math.abs(f.state.along! - 20 * f.t)).toBeLessThan(3);
  });

  it('goes straight to a far away fix instead of racing there', () => {
    const before = drive(5, (s) => onRoad(10 * s, 10, s));
    const input = onRoad(3000, 10, 60);
    let state = withInput(before.last, input, T0 + 60_000);
    state = stepMotion(state, T0 + 60_016);
    expect(state.along).toBeCloseTo(3000, 0);
  });

  it('keeps its pace when fixes arrive late', () => {
    const { frames } = drive(20, (s) => onRoad(15 * s, 15, s), { latencyMs: 300 });
    const steady = frames.filter((f) => f.t > 3);
    for (let i = 1; i < steady.length; i++) {
      const moved = steady[i]!.state.along! - steady[i - 1]!.state.along!;
      expect(moved / (FRAME / 1000)).toBeGreaterThan(14);
    }
  });

  it("isn't thrown by a fix whose clock can't be right", () => {
    for (const timestamp of [1, T0 + 9_000_000]) {
      const input = onRoad(100, 20, 0, { timestamp });
      const state = stepMotion(withInput(createMotion(T0), input, T0), T0);
      expect(state.along).toBeCloseTo(100);
    }
  });

  it('works out the speed when GPS gives none', () => {
    const { last } = drive(8, (s) => onRoad(12 * s, 12, s, { speed: undefined }));
    expect(Math.abs(last.along! - 12 * 8)).toBeLessThan(3);
  });

  it('makes corrections at once with Reduce Motion', () => {
    const before = drive(9, (s) => (s < 5 ? onRoad(10 * s, 10, s) : null));
    expect(before.last.settled).toBe(true);
    const state = withInput(before.last, onRoad(200, 0, 20), T0 + 20_000);
    expect(stepMotion(state, T0 + 20_016, { reduceMotion: true }).along).toBeCloseTo(200);
    expect(stepMotion(state, T0 + 20_016).along).toBeLessThan(80);
  });
});

describe('turns', () => {
  const corner = line([0, 200], [90, 300]);
  const at = (s: number): MotionInput => {
    const along = 8 * s;
    const point = pointAlong(corner, along);
    // GPS course trails the turn by a second.
    const heading = along - 8 > 200 ? 90 : 0;
    return { fix: fix(point, s, { speed: 8, heading }), track: corner, along, heading };
  };

  it('stays on the road through a corner and swings round without a snap', () => {
    const { frames } = drive(40, at);
    for (let i = 1; i < frames.length; i++) {
      const { state } = frames[i]!;
      expect(haversineMeters(state.position!, pointAlong(corner, state.along!))).toBeLessThan(0.05);
      expect(angleDiffDegrees(state.heading!, frames[i - 1]!.state.heading!)).toBeLessThan(4);
    }
    expect(angleDiffDegrees(frames[0]!.state.heading!, 0)).toBeLessThan(1);
    expect(angleDiffDegrees(frames[frames.length - 1]!.state.heading!, 90)).toBeLessThan(1);
    expect(headingAlong(corner, 200)).toBeGreaterThan(20);
  });

  it('turns the short way past north', () => {
    const point = (s: number) => destinationPoint(START, 0, 10 * s);
    const { frames } = drive(8, (s) => {
      const heading = s < 4 ? 350 : 10;
      return { fix: fix(point(s), s, { speed: 10, heading }), heading };
    });
    for (const f of frames)
      expect(angleDiffDegrees(f.state.heading!, 0)).toBeLessThanOrEqual(10.01);
  });

  it('has no direction until the car has moved', () => {
    const parked = { ...onRoad(10, 0, 0, { heading: undefined }), heading: undefined };
    const state = stepMotion(withInput(createMotion(T0), parked, T0), T0 + 16);
    expect(state.position).toBeDefined();
    expect(state.heading).toBeUndefined();
  });
});

describe('leaving and joining the route', () => {
  it('follows the car off the route, and leaves the line as it was', () => {
    // North along the road, then right at 100 m where the route goes straight on.
    const place = (s: number) =>
      10 * s <= 100
        ? pointAlong(road, 10 * s)
        : destinationPoint(pointAlong(road, 100), 90, 10 * s - 100);
    const { frames, last } = drive(25, (s) => ({
      fix: fix(place(s), s, { speed: 10, heading: 10 * s <= 100 ? 0 : 90 }),
      track: road,
      along: Math.min(100, 10 * s) + (s > 16 ? 900 : 0), // snapping can jump ahead off route
      offRoute: s > 15,
      heading: 10 * s <= 100 ? 0 : 90,
    }));
    expect(haversineMeters(last.position!, place(25))).toBeLessThan(4);
    expect(last.lineFrom).toBeLessThan(115);
    expect(last.lineFrom).toBeGreaterThan(95);
    // No jump when it lets go of the line: 50 m is glided over in about half a second.
    expect(topSpeed(frames)).toBeLessThan(150);
  });

  it('carries on from the same place onto a new route', () => {
    const before = drive(10, (s) => onRoad(10 * s, 10, s));
    const here = before.last.position!;
    // The new route starts a little to the side.
    const start = destinationPoint(here, 90, 12);
    const next = trackOf([start, destinationPoint(start, 0, 1000)])!;
    const now = T0 + 10_000;
    const input: MotionInput = {
      fix: fix(here, 9, { speed: 10, heading: 0 }),
      track: next,
      along: 0,
      heading: 0,
    };
    let state = withInput(before.last, input, now);
    expect(state.lineFrom).toBe(0);
    state = stepMotion(state, now + FRAME);
    expect(haversineMeters(state.position!, here)).toBeLessThan(2);
    for (let t = now; t < now + 1500; t += FRAME) state = stepMotion(state, t);
    expect(haversineMeters(state.position!, pointAlong(next, state.along!))).toBeLessThan(0.2);
    expect(state.lineFrom).toBe(state.along);
  });

  it('goes by the course when driving the wrong way along the line', () => {
    const { last } = drive(10, (s) => ({
      ...onRoad(1000 - 10 * s, 10, s, { heading: 180 }),
      heading: 180,
    }));
    expect(angleDiffDegrees(last.heading!, 180)).toBeLessThan(1);
    expect(haversineMeters(last.position!, pointAlong(road, 900))).toBeLessThan(3);
  });

  it('moves along the course in Drive mode', () => {
    const { frames, last } = drive(10, (s) => ({
      fix: fix(destinationPoint(START, 45, 20 * s), s, { speed: 20, heading: 45 }),
      heading: 45,
    }));
    expect(haversineMeters(last.position!, destinationPoint(START, 45, 200))).toBeLessThan(2);
    expect(topSpeed(frames.filter((f) => f.t > 2))).toBeLessThan(22);
  });
});
